import { useCallback, useEffect, useMemo } from 'react';
import {
  type FHIRResource,
  type FetchResponse,
  fhirBaseUrl,
  restBaseUrl,
  openmrsFetch,
  parseDate,
  useConfig,
  type OpenmrsResource,
  type Visit,
} from '@openmrs/esm-framework';
import useSWR, { useSWRConfig } from 'swr';
import useSWRImmutable from 'swr/immutable';
import useSWRInfinite from 'swr/infinite';
import { type TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { type ConfigObject } from '../config-schema';
import {
  assessValue,
  calculateBodyMassIndex,
  interpretBloodPressure,
  mapFhirInterpretationToObservationInterpretation,
} from './helpers';
import type {
  FHIRObservationResource,
  FHIRSearchBundleResponse,
  MappedVitals,
  PatientVitalsAndBiometrics,
  VitalsResponse,
} from './types';

const pageSize = 100;

/** We use this as the first value to the SWR key to be able to invalidate all relevant cached entries */
const swrKeyNeedle = Symbol('vitalsAndBiometrics');
const encounterRepresentation =
  'custom:(uuid,encounterDatetime,encounterType:(uuid,display),obs:(uuid,concept:(uuid,display),value,interpretation))';

type ConceptRange = {
  display: string;
  hiAbsolute: number | null;
  hiCritical: number | null;
  hiNormal: number | null;
  lowAbsolute: number | null;
  lowCritical: number | null;
  lowNormal: number | null;
  units: string | null;
  uuid: string;
};

type VitalsAndBiometricsMode = 'vitals' | 'biometrics' | 'both';

type VitalsAndBiometricsSwrKey = {
  swrKeyNeedle: typeof swrKeyNeedle;
  mode: VitalsAndBiometricsMode;
  patientUuid: string;
  conceptUuids: string;
  page: number;
  prevPageData: FHIRSearchBundleResponse;
};

type VitalsFetchResponse = FetchResponse<VitalsResponse>;

export interface ConceptMetadata {
  uuid: string;
  display: string;
  hiNormal: number | null;
  hiAbsolute: number | null;
  hiCritical: number | null;
  lowNormal: number | null;
  lowAbsolute: number | null;
  lowCritical: number | null;
  units: string | null;
  /** False for a numeric concept that takes whole numbers only; OpenMRS then refuses a decimal value. */
  allowDecimal?: boolean | null;
}

interface VitalsConceptMetadataResponse {
  setMembers: Array<ConceptMetadata>;
}

export type VitalsAndBiometricsFieldValuesMap = Map<string, { value: number | string; obs: OpenmrsResource }>;

interface PartialEncounter extends OpenmrsResource {
  encounterType: OpenmrsResource;
  encounterDatetime: string;
  obs: Array<OpenmrsResource>;
}

function getInterpretationKey(header: string) {
  // Reason for `Render` string is to match the column header in the table
  return `${header}RenderInterpretation`;
}

export function useVitalsConceptMetadata(patientUuid: string) {
  const {
    concepts: {
      diastolicBloodPressureUuid,
      oxygenSaturationUuid,
      pulseUuid,
      respiratoryRateUuid,
      systolicBloodPressureUuid,
      temperatureUuid,
    },
  } = useConfig<ConfigObject>();

  const apiUrl = `${restBaseUrl}/conceptreferencerange/?patient=${patientUuid}&concept=${systolicBloodPressureUuid},${diastolicBloodPressureUuid},${pulseUuid},${temperatureUuid},${oxygenSaturationUuid},${respiratoryRateUuid}&v=full`;

  const { data, error, isLoading } = useSWRImmutable<{ data: any }, Error>(patientUuid ? apiUrl : null, openmrsFetch);

  const conceptMetadata = data?.data?.results;

  const conceptUnits = conceptMetadata?.length
    ? new Map<string, string>(conceptMetadata.map((concept) => [concept.uuid, concept.units]))
    : new Map<string, string>([]);

  const conceptRanges = useMemo(
    () =>
      conceptMetadata?.length
        ? conceptMetadata.map((concept) => ({
            uuid: concept.concept,
            display: concept.display,
            hiNormal: concept.hiNormal ?? null,
            hiAbsolute: concept.hiAbsolute ?? null,
            hiCritical: concept.hiCritical ?? null,
            lowNormal: concept.lowNormal ?? null,
            lowAbsolute: concept.lowAbsolute ?? null,
            lowCritical: concept.lowCritical ?? null,
            units: concept.units ?? null,
          }))
        : [],
    [conceptMetadata],
  );

  const conceptRangeMap = useMemo(
    () => new Map<string, ConceptRange>(conceptRanges.map((range) => [range.uuid, range])),
    [conceptRanges],
  );

  return {
    data: conceptUnits,
    error,
    isLoading,
    conceptMetadata,
    conceptRanges,
    conceptRangeMap,
  };
}

/**
 * A unit as the session's language writes it. Concept units are stored in English ("beats/min"); the ones that
 * are words get a translation key, so a French session reads « batt/min » (UVL-EMR #726). A temperature unit
 * stored as the bare letter ("C", or CIEL's "DEG C") is written « °C » in every language (UVL-EMR #752). Other
 * symbols such as "mmHg", "kg" or "%" are shown as stored.
 */
export function translateUnit(unit: string | null | undefined, t: TFunction): string | null | undefined {
  switch (unit?.trim()) {
    case 'beats/min':
      return t('unitBeatsPerMinute', 'beats/min');
    case 'breaths/min':
      return t('unitBreathsPerMinute', 'breaths/min');
    case 'C':
    case 'DEG C':
      return '°C';
    default:
      return unit;
  }
}

export function useConceptUnits() {
  const { t } = useTranslation();
  const { concepts } = useConfig<ConfigObject>();
  const vitalSignsConceptSetUuid = concepts.vitalSignsConceptSetUuid;

  const customRepresentation = 'custom:(setMembers:(uuid,display,units,allowDecimal))';

  const apiUrl = `${restBaseUrl}/concept/${vitalSignsConceptSetUuid}?v=${customRepresentation}`;

  const { data, error, isLoading } = useSWRImmutable<{ data: VitalsConceptMetadataResponse }, Error>(
    apiUrl,
    openmrsFetch,
  );

  const conceptMetadata = data?.data?.setMembers;

  const conceptUnits = conceptMetadata?.length
    ? new Map<string, string>(conceptMetadata.map((concept) => [concept.uuid, translateUnit(concept.units, t)]))
    : new Map<string, string>([]);

  // Whether each numeric vital takes decimals, as the concept says (`allowDecimal`); non-numeric members have none.
  const conceptAllowDecimal = useMemo(
    () =>
      new Map<string, boolean>(
        (conceptMetadata ?? [])
          .filter((concept) => typeof concept.allowDecimal === 'boolean')
          .map((concept) => [concept.uuid, concept.allowDecimal]),
      ),
    [conceptMetadata],
  );

  return {
    conceptUnits,
    conceptAllowDecimal,
    error,
    isLoading,
  };
}

export const withUnit = (label: string, unit: string | null | undefined) => {
  return `${label} ${unit ? `(${unit})` : ''}`;
};

// We need to track a bound mutator for basically every hook, because there does not appear to be
// a way to invalidate an SWRInfinite key that works other than using the bound mutator
// Each mutator is stored in the vitalsHooksMutates map and removed (via a useEffect hook) when the
// hook is unmounted.
let vitalsHooksCounter = 0;
const vitalsHooksMutates = new Map<number, ReturnType<typeof useSWRInfinite<VitalsFetchResponse>>['mutate']>();

// A form saved through the form engine (or the partograph) refreshes the chart by revalidating the
// plain-string SWR keys that name the patient's encounters. SWR's key filters skip `useSWRInfinite`
// keys, so the vitals hooks would keep their old readings until the page was reloaded. Each hook
// therefore also watches a small encounter key (see `useRefreshOnEncounterChange`); when it is
// revalidated, the hooks of that patient are refreshed here, once per distinct infinite key, so that
// several widgets showing the same vitals do not each fetch them again.
const vitalsHooksRefreshers = new Map<
  number,
  { patientUuid: string; key: string; mutate: ReturnType<typeof useSWRInfinite<VitalsFetchResponse>>['mutate'] }
>();

/**
 * Sent by esm-uvl-partograph-app when its form saves a reading; `detail.patientUuid` names the patient.
 */
export const partographSavedEvent = 'uvl-partograph-reading-saved';

/**
 * Refreshes the mounted vitals and biometrics hooks of a patient.
 * @internal
 */
export function refreshVitalsAndBiometrics(patientUuid: string) {
  const refreshed = new Set<string>();
  vitalsHooksRefreshers.forEach(({ patientUuid: hookPatientUuid, key, mutate }) => {
    if (hookPatientUuid === patientUuid && !refreshed.has(key)) {
      refreshed.add(key);
      mutate();
    }
  });
}

function handlePartographSaved(event: Event) {
  const patientUuid = (event as CustomEvent<{ patientUuid?: string }>).detail?.patientUuid;
  if (patientUuid) {
    refreshVitalsAndBiometrics(patientUuid);
  }
}

/**
 * The key a hook watches to learn that a form has saved an encounter for the patient. It matches the
 * filter of `invalidatePatientEncounters` (esm-patient-common-lib), which the form engine runs after
 * a save. `limit=1` and `v=custom:(uuid)` keep its request as small as possible.
 * @internal
 */
export function getEncounterChangeKey(patientUuid: string) {
  return `${restBaseUrl}/encounter?patient=${patientUuid}&v=custom:(uuid)&limit=1`;
}

/**
 * Registers a vitals hook's mutator so that a form save, or a partograph reading, refreshes it.
 * The encounter key is fetched once when it is first needed and again only when something revalidates
 * it: no focus, reconnect or error-retry revalidation, and a hook mounted on a cached key does not
 * fetch it again. The first load of the key does not refresh the vitals, which are loading anyway.
 */
function useRefreshOnEncounterChange(
  patientUuid: string,
  key: string,
  mutate: ReturnType<typeof useSWRInfinite<VitalsFetchResponse>>['mutate'],
) {
  const { cache } = useSWRConfig();
  const encounterChangeKey = patientUuid ? getEncounterChangeKey(patientUuid) : null;

  const fetchEncounterChange = useCallback(
    (url: string) => {
      // A key already loaded (or already failed) is being revalidated: something saved an encounter
      const state = cache.get(url);
      if (state?.data !== undefined || state?.error !== undefined) {
        refreshVitalsAndBiometrics(patientUuid);
      }
      return openmrsFetch<unknown>(url);
    },
    [cache, patientUuid],
  );

  useSWR(encounterChangeKey, fetchEncounterChange, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    shouldRetryOnError: false,
  });

  useEffect(() => {
    if (!patientUuid) {
      return;
    }
    const index = ++vitalsHooksCounter;
    if (vitalsHooksRefreshers.size === 0) {
      window.addEventListener(partographSavedEvent, handlePartographSaved);
    }
    vitalsHooksRefreshers.set(index, { patientUuid, key, mutate });
    return () => {
      vitalsHooksRefreshers.delete(index);
      if (vitalsHooksRefreshers.size === 0) {
        window.removeEventListener(partographSavedEvent, handlePartographSaved);
      }
    };
  }, [patientUuid, key, mutate]);
}

/**
 * Hook to get concepts for vitals, biometrics or both
 */
export function useVitalsOrBiometricsConcepts(mode: VitalsAndBiometricsMode) {
  const { concepts } = useConfig<ConfigObject>();

  const conceptUuids = useMemo(() => {
    const biometricsKeys = ['bodyMassIndexUuid', 'heightUuid', 'midUpperArmCircumferenceUuid', 'weightUuid'];
    // These keys are not individual observation concepts for the FHIR query:
    // generalPatientNoteUuid is fetched separately to avoid note-only encounters
    // polluting the vitals list; vitalSignsConceptSetUuid is a concept set, not an obs concept.
    const excludedFromQuery = new Set(['generalPatientNoteUuid', 'vitalSignsConceptSetUuid']);

    if (!concepts) {
      return [];
    }

    return Object.entries(concepts)
      .filter(([key, conceptUuid]) => {
        if (!conceptUuid) {
          console.warn(`Missing UUID for concept ${key}`);
          return false;
        }
        if (excludedFromQuery.has(key)) {
          return false;
        }
        if (mode === 'both') {
          return true;
        }
        return mode === 'vitals' ? !biometricsKeys.includes(key) : biometricsKeys.includes(key);
      })
      .map(([_, conceptUuid]) => conceptUuid);
  }, [concepts, mode]);

  return conceptUuids;
}

/**
 * Hook to get the vitals and / or biometrics for a patient
 *
 * @param patientUuid The uuid of the patient to get the vitals for
 * @param mode Either 'vitals', to load only vitals, 'biometrics', to load only biometrics or 'both' to load both
 * @returns An SWR-like structure that includes the cleaned-up vitals
 */
export function useVitalsAndBiometrics(patientUuid: string, mode: VitalsAndBiometricsMode = 'vitals') {
  const conceptUuids = useVitalsOrBiometricsConcepts(mode);
  const { concepts } = useConfig<ConfigObject>();
  const { conceptRanges } = useVitalsConceptMetadata(patientUuid);

  const getPage = useCallback(
    (page: number, prevPageData: FHIRSearchBundleResponse): VitalsAndBiometricsSwrKey => ({
      swrKeyNeedle,
      mode,
      patientUuid,
      conceptUuids: conceptUuids.join(','),
      page,
      prevPageData,
    }),
    [mode, conceptUuids, patientUuid],
  );

  const { data, isLoading, isValidating, setSize, error, size, mutate } = useSWRInfinite<VitalsFetchResponse, Error>(
    getPage,
    handleFetch,
  );

  // Fetch note observations separately so that note-only encounters are never included
  // as standalone vitals entries. Notes are merged into existing vitals encounters below.
  // We omit _count so that every note for this patient is returned; notes are lightweight
  // and typically few, so unbounded fetching is acceptable here.
  const { data: notesData } = useSWR<VitalsFetchResponse, Error>(
    concepts.generalPatientNoteUuid && patientUuid
      ? `${fhirBaseUrl}/Observation?subject:Patient=${patientUuid}&code=${concepts.generalPatientNoteUuid}&_sort=-date`
      : null,
    openmrsFetch,
  );

  // see the comments above for why this is here
  useEffect(() => {
    const index = ++vitalsHooksCounter;
    vitalsHooksMutates.set(index, mutate);
    return () => {
      vitalsHooksMutates.delete(index);
    };
  }, [mutate]);

  useRefreshOnEncounterChange(patientUuid, `${mode}|${patientUuid}|${conceptUuids.join(',')}`, mutate);

  const getVitalsMapKey = useCallback(
    (conceptUuid: string): string => {
      switch (conceptUuid) {
        case concepts.systolicBloodPressureUuid:
          return 'systolic';
        case concepts.diastolicBloodPressureUuid:
          return 'diastolic';
        case concepts.pulseUuid:
          return 'pulse';
        case concepts.temperatureUuid:
          return 'temperature';
        case concepts.oxygenSaturationUuid:
          return 'spo2';
        case concepts.respiratoryRateUuid:
          return 'respiratoryRate';
        case concepts.heightUuid:
          return 'height';
        case concepts.weightUuid:
          return 'weight';
        case concepts.midUpperArmCircumferenceUuid:
          return 'muac';
        case concepts.bodyMassIndexUuid:
          return 'bmi';
        default:
          return ''; // or throw an error for unknown conceptUuid
      }
    },
    [
      concepts.bodyMassIndexUuid,
      concepts.heightUuid,
      concepts.midUpperArmCircumferenceUuid,
      concepts.systolicBloodPressureUuid,
      concepts.oxygenSaturationUuid,
      concepts.diastolicBloodPressureUuid,
      concepts.pulseUuid,
      concepts.respiratoryRateUuid,
      concepts.temperatureUuid,
      concepts.weightUuid,
    ],
  );

  const formattedObs: Array<PatientVitalsAndBiometrics> = useMemo(() => {
    const vitalsHashTable: Map<string, Partial<PatientVitalsAndBiometrics>> = data?.[0]?.data?.entry
      ?.map((entry) => entry.resource)
      .filter(Boolean)
      .map(mapVitalsAndBiometrics)
      ?.reduce((vitalsHashTable, vitalSign) => {
        const encounterId = vitalSign.encounterId;
        if (vitalsHashTable.has(encounterId) && vitalsHashTable.get(encounterId)) {
          vitalsHashTable.set(encounterId, {
            ...vitalsHashTable.get(encounterId),
            [getVitalsMapKey(vitalSign.code)]: vitalSign.value,
            [getInterpretationKey(getVitalsMapKey(vitalSign.code))]: vitalSign.interpretation,
          });
        } else {
          if (vitalSign.value != null) {
            vitalsHashTable.set(encounterId, {
              date:
                typeof vitalSign.recordedDate === 'string'
                  ? vitalSign.recordedDate
                  : vitalSign.recordedDate.toDateString(),
              [getVitalsMapKey(vitalSign.code)]: vitalSign.value,
              [getInterpretationKey(getVitalsMapKey(vitalSign.code))]: vitalSign.interpretation,
            });
          }
        }
        return vitalsHashTable;
      }, new Map<string, Partial<PatientVitalsAndBiometrics>>()) ??
    new Map<string, Partial<PatientVitalsAndBiometrics>>();

    // Attach notes to their existing vitals encounters. Encounters that contain only
    // a note observation (no numeric vitals) are intentionally skipped so they never
    // surface as standalone entries in the vitals list.
    notesData?.data?.entry
      ?.map((entry) => entry.resource)
      .filter(Boolean)
      .forEach((resource) => {
        const encounterId = extractEncounterUuid(resource.encounter);
        if (encounterId && vitalsHashTable.has(encounterId)) {
          vitalsHashTable.set(encounterId, {
            ...vitalsHashTable.get(encounterId),
            note: resource.valueString,
          });
        }
      });

    return Array.from(vitalsHashTable).map(([encounterId, vitalSigns]) => {
      const result = {
        id: encounterId,
        date: vitalSigns.date,
        ...vitalSigns,
      };

      if (mode === 'both' || mode === 'biometrics') {
        // Prefer the persisted BMI obs (value + interpretation from the backend) when present.
        // Fall back to client-side calculation for historical encounters that don't have one.
        if (vitalSigns.bmi == null) {
          result.bmi = calculateBodyMassIndex(Number(vitalSigns.weight), Number(vitalSigns.height));
        }
      }

      if (mode === 'both' || mode === 'vitals') {
        result.bloodPressureRenderInterpretation = interpretBloodPressure(
          vitalSigns.systolic,
          vitalSigns.diastolic,
          concepts,
          conceptRanges,
          vitalSigns.systolicRenderInterpretation,
          vitalSigns.diastolicRenderInterpretation,
        );
        result.pulseRenderInterpretation = vitalSigns.pulseRenderInterpretation;
        result.temperatureRenderInterpretation = vitalSigns.temperatureRenderInterpretation;
        result.spo2RenderInterpretation = vitalSigns.spo2RenderInterpretation;
        result.respiratoryRateRenderInterpretation = vitalSigns.respiratoryRateRenderInterpretation;
      }

      return result;
    });
  }, [conceptRanges, concepts, data, getVitalsMapKey, mode, notesData]);

  return {
    data: data ? formattedObs : undefined,
    isLoading,
    error,
    hasMore: data?.length
      ? !!data[data.length - 1].data?.link?.some((link: { relation?: string }) => link.relation === 'next')
      : false,
    isValidating,
    loadingNewData: isValidating,
    setPage: setSize,
    currentPage: size,
    totalResults: data?.[0]?.data?.total ?? undefined,
    mutate,
  };
}

/**
 * Hook to get the vitals and biometrics for a patient associated with a specific encounter
 */
export function useEncounterVitalsAndBiometrics(encounterUuid: string) {
  const { concepts } = useConfig<ConfigObject>();
  const fieldNameSuffix = 'Uuid';
  const url = encounterUuid ? `${restBaseUrl}/encounter/${encounterUuid}?v=${encounterRepresentation}` : null;

  const { data, isLoading, error, mutate } = useSWRImmutable<FetchResponse<PartialEncounter>, Error>(url, openmrsFetch);

  const vitalsAndBiometrics: VitalsAndBiometricsFieldValuesMap = useMemo(() => {
    if (!isLoading && data && concepts) {
      return data.data.obs.reduce((vitalsAndBiometrics, obs) => {
        let fieldName = Object.entries(concepts).find(([, value]) => value === obs.concept.uuid)?.[0];

        if (fieldName) {
          fieldName = fieldName.endsWith(fieldNameSuffix) ? fieldName.replace(fieldNameSuffix, '') : fieldName;
          vitalsAndBiometrics.set(fieldName, {
            value: obs.value,
            obs,
          });
        }
        return vitalsAndBiometrics;
      }, new Map<string, { value: string; obs: OpenmrsResource }>());
    }
    return null;
  }, [isLoading, data, concepts]);

  const getRefinedInitialValues = useCallback(() => {
    const initialValues: Record<string, string | number> = {};
    if (vitalsAndBiometrics) {
      vitalsAndBiometrics.forEach((value, key) => {
        initialValues[key] = value.value;
      });
    }
    return initialValues;
  }, [vitalsAndBiometrics]);

  return {
    isLoading,
    vitalsAndBiometrics,
    encounter: data?.data,
    error,
    mutate,
    getRefinedInitialValues,
  };
}

/**
 * Fetcher for the useVitalsAndBiometricsHook
 * @internal
 */
function handleFetch({ patientUuid, conceptUuids, page, prevPageData }: VitalsAndBiometricsSwrKey) {
  if (prevPageData && !prevPageData?.data?.link.some((link) => link.relation === 'next')) {
    return null;
  }

  let url = `${fhirBaseUrl}/Observation?subject:Patient=${patientUuid}&`;
  let urlSearchParams = new URLSearchParams();

  urlSearchParams.append('code', conceptUuids);
  urlSearchParams.append('_summary', 'data');
  urlSearchParams.append('_sort', '-date');
  urlSearchParams.append('_count', pageSize.toString());

  if (page) {
    urlSearchParams.append('_getpagesoffset', (page * pageSize).toString());
  }

  return openmrsFetch<VitalsResponse>(url + urlSearchParams.toString());
}

/**
 * Mapper that converts a FHIR Observation resource into a MappedVitals object.
 * @internal
 */
function mapVitalsAndBiometrics(resource: FHIRObservationResource): MappedVitals {
  const referenceRanges = {
    uuid: resource?.code?.coding?.[0]?.code,
    display: resource?.code?.text,
    hiNormal: null,
    hiAbsolute: null,
    hiCritical: null,
    lowNormal: null,
    lowAbsolute: null,
    lowCritical: null,
    units: resource.valueQuantity?.unit ?? null,
  };

  resource?.referenceRange?.forEach((range) => {
    const rangeType = range.type?.coding?.[0]?.code;
    const rangeSystem = range.type?.coding?.[0]?.system;

    if (rangeSystem === 'http://terminology.hl7.org/CodeSystem/referencerange-meaning') {
      if (rangeType === 'normal') {
        referenceRanges.hiNormal = range.high?.value ?? null;
        referenceRanges.lowNormal = range.low?.value ?? null;
      } else if (rangeType === 'treatment') {
        referenceRanges.hiCritical = range.high?.value ?? null;
        referenceRanges.lowCritical = range.low?.value ?? null;
      }
    } else if (rangeSystem === 'http://fhir.openmrs.org/ext/obs/reference-range' && rangeType === 'absolute') {
      referenceRanges.hiAbsolute = range.high?.value ?? null;
      referenceRanges.lowAbsolute = range.low?.value ?? null;
    }
  });

  return {
    code: resource?.code?.coding?.[0]?.code,
    encounterId: extractEncounterUuid(resource.encounter),
    // Use Observation.interpretation from FHIR when available (preferred).
    // Fallback to calculation for backward compatibility: existing observations may not have
    // interpretation set if they were created before interpretation was added, or if reference
    // ranges weren't available at creation time (OpenMRS core only sets interpretation when
    // ObsReferenceRange is present).
    interpretation: resource.interpretation?.[0]?.coding?.[0]?.display
      ? mapFhirInterpretationToObservationInterpretation(resource.interpretation?.[0]?.coding?.[0]?.display)
      : assessValue(resource?.valueQuantity?.value, referenceRanges),
    recordedDate: resource?.effectiveDateTime,
    value: resource?.valueQuantity?.value,
  };
}

/**
 * What a new vitals encounter is attached to: the visit it belongs to and who recorded it.
 */
export interface NewVitalsEncounterContext {
  visit?: (Pick<Visit, 'uuid' | 'startDatetime' | 'stopDatetime'> & { location?: { uuid?: string } | null }) | null;
  providerUuid?: string | null;
  encounterRoleUuid?: string | null;
}

/**
 * The encounterDatetime to send for a new vitals encounter in `visit`: now, clamped into the visit's
 * date range. Returns undefined when now already falls inside an open visit, so that the server stamps
 * the encounter with its own clock (a client clock running ahead would otherwise be rejected as a
 * future date). A closed visit, or one starting after now, gets an explicit datetime inside it.
 */
export function getVitalsEncounterDatetime(
  visit: NewVitalsEncounterContext['visit'],
  now: Date = new Date(),
): Date | undefined {
  if (!visit) {
    return undefined;
  }
  const visitStart = visit.startDatetime ? parseDate(visit.startDatetime) : null;
  const visitStop = visit.stopDatetime ? parseDate(visit.stopDatetime) : null;

  if (visitStop && !Number.isNaN(visitStop.getTime()) && now > visitStop) {
    return visitStop;
  }
  if (visitStart && !Number.isNaN(visitStart.getTime()) && now < visitStart) {
    return visitStart;
  }
  return visitStop ? now : undefined;
}

export function createOrUpdateVitalsAndBiometrics(
  patientUuid: string,
  encounterTypeUuid: string,
  encounterUuid: string | null,
  location: string,
  vitalsAndBiometricsObs: Array<OpenmrsResource>,
  abortController: AbortController,
  newEncounterContext?: NewVitalsEncounterContext,
) {
  const url = encounterUuid ? `${restBaseUrl}/encounter/${encounterUuid}` : `${restBaseUrl}/encounter`;

  const encounter = {
    patient: patientUuid,
    obs: vitalsAndBiometricsObs,
  };
  if (!encounterUuid) {
    const { visit, providerUuid, encounterRoleUuid } = newEncounterContext ?? {};

    // A new encounter is filed at its visit's location (the service the patient is seen in), so that
    // a visit's vitals count under that service whatever location the user signed in at. Without a
    // visit, or a visit without a location, it falls back to `location` (the session location).
    encounter['location'] = visit?.location?.uuid || location;
    encounter['encounterType'] = encounterTypeUuid;

    // Attach the new encounter to the visit it was recorded in, rather than leaving the server to guess
    // one from the session location and the current time (which misses visits started at another
    // location and past visits). An edit leaves the encounter's visit, datetime and providers alone.
    if (visit?.uuid) {
      encounter['visit'] = visit.uuid;
      const encounterDatetime = getVitalsEncounterDatetime(visit);
      if (encounterDatetime) {
        encounter['encounterDatetime'] = encounterDatetime;
      }
    }
    if (providerUuid && encounterRoleUuid) {
      encounter['encounterProviders'] = [{ provider: providerUuid, encounterRole: encounterRoleUuid }];
    }
  }
  return openmrsFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    signal: abortController.signal,
    body: encounter,
  });
}

export function deleteEncounter(encounterUuid: string) {
  return openmrsFetch(`${restBaseUrl}/encounter/${encounterUuid}`, {
    method: 'DELETE',
  });
}

function extractEncounterUuid(encounter: FHIRResource['resource']['encounter']): string {
  if (!encounter || !encounter.reference) {
    return '';
  }
  return encounter.reference.split('/')[1];
}

/**
 * Invalidate all useVitalsAndBiometrics hooks data, to force them to reload
 */
export async function invalidateCachedVitalsAndBiometrics() {
  vitalsHooksMutates.forEach((mutate) => mutate());
}
