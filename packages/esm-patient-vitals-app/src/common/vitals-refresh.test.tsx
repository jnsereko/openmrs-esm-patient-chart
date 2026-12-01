import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig, useSWRConfig } from 'swr';
import { getDefaultsFromConfigSchema, openmrsFetch, useConfig } from '@openmrs/esm-framework';
import { invalidateVisitAndEncounterData } from '@openmrs/esm-patient-common-lib';
import { configSchema, type ConfigObject } from '../config-schema';
import { getEncounterChangeKey, partographSavedEvent, useVitalsAndBiometrics } from './data.resource';

// UVL-EMR #994: the vitals header did not refresh after a form was saved through the form engine,
// whose invalidation only reaches plain-string SWR keys and skips the vitals' `useSWRInfinite` keys.

const mockOpenmrsFetch = vi.mocked(openmrsFetch);
const mockUseConfig = vi.mocked(useConfig<ConfigObject>);

const patientUuid = 'patient-uuid';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  // The default deduping interval, as in the app, and an empty cache for each test
  <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
);

/** The header ('both'), the vitals widget ('vitals'), the weight tile and the biometrics widget ('biometrics') */
function useChartConsumers(uuid: string) {
  const header = useVitalsAndBiometrics(uuid, 'both');
  const vitals = useVitalsAndBiometrics(uuid, 'vitals');
  const weightTile = useVitalsAndBiometrics(uuid, 'biometrics');
  const biometrics = useVitalsAndBiometrics(uuid, 'biometrics');
  const { mutate } = useSWRConfig();
  return { header, vitals, weightTile, biometrics, mutate };
}

function requestsTo(fragment: string) {
  return mockOpenmrsFetch.mock.calls.filter(([url]) => String(url).includes(fragment));
}

/** The paged vitals and biometrics requests (the separate notes request has no `_count`) */
function observationRequests() {
  return requestsTo('/Observation?').filter(([url]) => String(url).includes('_count='));
}

describe('useVitalsAndBiometrics refresh after a save (UVL-EMR #994)', () => {
  beforeEach(() => {
    mockUseConfig.mockReturnValue(getDefaultsFromConfigSchema(configSchema) as ConfigObject);
    mockOpenmrsFetch.mockImplementation(((url: string) => {
      if (url.includes('/Observation?')) {
        return Promise.resolve({ data: { resourceType: 'Bundle', total: 0, entry: [], link: [] } });
      }
      return Promise.resolve({ data: { results: [], setMembers: [] } });
    }) as unknown as typeof openmrsFetch);
  });

  afterEach(() => {
    mockOpenmrsFetch.mockReset();
  });

  it('loads the encounter key once for all the consumers, without refreshing the vitals', async () => {
    renderHook(() => useChartConsumers(patientUuid), { wrapper });

    await waitFor(() => expect(observationRequests()).toHaveLength(3));
    expect(requestsTo(getEncounterChangeKey(patientUuid))).toHaveLength(1);
    // one request per distinct key: 'both', 'vitals' and 'biometrics' (shared by two consumers)
    expect(observationRequests()).toHaveLength(3);
  });

  it('refreshes every vitals key once when a form save invalidates the patient encounters', async () => {
    const { result } = renderHook(() => useChartConsumers(patientUuid), { wrapper });
    await waitFor(() => expect(observationRequests()).toHaveLength(3));
    await waitFor(() => expect(requestsTo(getEncounterChangeKey(patientUuid))).toHaveLength(1));

    await act(async () => {
      invalidateVisitAndEncounterData(result.current.mutate, patientUuid);
    });

    await waitFor(() => expect(observationRequests()).toHaveLength(6));
    expect(requestsTo(getEncounterChangeKey(patientUuid))).toHaveLength(2);

    // and nothing more follows: the refresh does not revalidate the encounter key again
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(observationRequests()).toHaveLength(6);
    expect(requestsTo(getEncounterChangeKey(patientUuid))).toHaveLength(2);
  });

  it("does not refresh another patient's vitals", async () => {
    const { result } = renderHook(() => useChartConsumers(patientUuid), { wrapper });
    await waitFor(() => expect(observationRequests()).toHaveLength(3));
    await waitFor(() => expect(requestsTo(getEncounterChangeKey(patientUuid))).toHaveLength(1));

    await act(async () => {
      invalidateVisitAndEncounterData(result.current.mutate, 'another-patient-uuid');
      window.dispatchEvent(new CustomEvent(partographSavedEvent, { detail: { patientUuid: 'another-patient-uuid' } }));
    });

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(observationRequests()).toHaveLength(3);
  });

  it('refreshes every vitals key once when the partograph saves a reading, and stops listening on unmount', async () => {
    const { unmount } = renderHook(() => useChartConsumers(patientUuid), { wrapper });
    await waitFor(() => expect(observationRequests()).toHaveLength(3));

    await act(async () => {
      window.dispatchEvent(new CustomEvent(partographSavedEvent, { detail: { patientUuid } }));
    });
    await waitFor(() => expect(observationRequests()).toHaveLength(6));

    unmount();
    window.dispatchEvent(new CustomEvent(partographSavedEvent, { detail: { patientUuid } }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(observationRequests()).toHaveLength(6);
  });
});
