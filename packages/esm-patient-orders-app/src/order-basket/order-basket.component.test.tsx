import React from 'react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type LayoutType, useSession, useConfig, useLayoutType } from '@openmrs/esm-framework';
import { postOrdersOnNewEncounter, useOrderBasket, useMutatePatientOrders } from '@openmrs/esm-patient-common-lib';
import { mockSessionDataResponse } from '__mocks__';
import { useOrderEncounterForSystemWithVisitDisabled, useProviders } from '../api/api';
import OrderBasket from './order-basket.component';

const mockUseSession = vi.mocked(useSession);
const mockUseConfig = vi.mocked(useConfig);
const mockUseLayoutType = vi.mocked(useLayoutType);
const mockUseOrderBasket = vi.mocked(useOrderBasket);
const mockUseMutatePatientOrders = vi.mocked(useMutatePatientOrders);
const mockUseOrderEncounterForSystemWithVisitDisabled = vi.mocked(useOrderEncounterForSystemWithVisitDisabled);
const mockUseProviders = vi.mocked(useProviders);
const mockPostOrdersOnNewEncounter = vi.mocked(postOrdersOnNewEncounter);

vi.mock('@openmrs/esm-patient-common-lib', async () => ({
  ...((await vi.importActual('@openmrs/esm-patient-common-lib')) as object),
  useOrderBasket: vi.fn(),
  useMutatePatientOrders: vi.fn(),
  postOrdersOnNewEncounter: vi.fn(),
}));

vi.mock('../api/api', () => ({
  useOrderEncounterForSystemWithVisitDisabled: vi.fn(),
  useProviders: vi.fn(),
}));

const mockPatientUuid = 'patient-uuid-123';
const mockPatient = {
  id: mockPatientUuid,
  resourceType: 'Patient',
} as fhir.Patient;

const mockVisitContext = {
  uuid: 'visit-uuid-123',
  visitType: { display: 'Facility Visit' },
} as any;

const mockCloseWorkspace = vi.fn(() => Promise.resolve(true));

const mockOrderBasketExtensionProps = {
  patient: mockPatient,
  launchDrugOrderForm: vi.fn(),
  launchLabOrderForm: vi.fn(),
  launchGeneralOrderForm: vi.fn(),
};

const defaultMockConfig = {
  orderTypes: [],
  orderEncounterType: 'order-encounter-type',
  ordererProviderRoles: [],
  orderLocationTagName: null,
  useVisitLocationForNewEncounters: false,
};

describe('OrderBasket', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockUseLayoutType.mockReturnValue('desktop' as LayoutType);
    mockUseConfig.mockReturnValue(defaultMockConfig);
    mockUseOrderBasket.mockReturnValue({
      orders: [],
      clearOrders: vi.fn(),
      setOrders: vi.fn(),
    } as any);
    mockUseMutatePatientOrders.mockReturnValue({
      mutate: vi.fn(),
    } as any);
    mockUseOrderEncounterForSystemWithVisitDisabled.mockReturnValue({
      visitRequired: false,
      isLoading: false,
      encounterUuid: null,
      error: null,
      mutate: vi.fn(),
    } as any);
    mockUseProviders.mockReturnValue({
      providers: [],
      isLoading: false,
      error: null,
    } as any);
  });

  it('should render without crashing when currentProvider is null', () => {
    mockUseSession.mockReturnValue({ ...mockSessionDataResponse.data, currentProvider: null } as any);

    render(
      <OrderBasket
        patientUuid={mockPatientUuid}
        patient={mockPatient}
        visitContext={mockVisitContext}
        closeWorkspace={mockCloseWorkspace}
        orderBasketExtensionProps={mockOrderBasketExtensionProps}
      />,
    );

    expect(screen.getByText('Order Basket')).toBeInTheDocument();
  });

  it('should render normally when currentProvider exists', () => {
    mockUseSession.mockReturnValue(mockSessionDataResponse.data as any);

    render(
      <OrderBasket
        patientUuid={mockPatientUuid}
        patient={mockPatient}
        visitContext={mockVisitContext}
        closeWorkspace={mockCloseWorkspace}
        orderBasketExtensionProps={mockOrderBasketExtensionProps}
      />,
    );

    expect(screen.getByText('Order Basket')).toBeInTheDocument();
  });

  describe('order encounter location', () => {
    const visitWithLocation = { ...mockVisitContext, location: { uuid: 'visit-location-uuid' } };
    const sessionLocationUuid = mockSessionDataResponse.data.sessionLocation.uuid;

    beforeEach(() => {
      mockUseSession.mockReturnValue(mockSessionDataResponse.data as any);
      mockUseOrderBasket.mockReturnValue({
        orders: [{ action: 'NEW', display: 'Aspirin' }],
        clearOrders: vi.fn(),
        setOrders: vi.fn(),
      } as any);
      mockPostOrdersOnNewEncounter.mockResolvedValue({ uuid: 'encounter-uuid', orders: [] } as any);
    });

    async function signAndGetOrderLocation(visitContext: typeof mockVisitContext) {
      const user = userEvent.setup();
      render(
        <OrderBasket
          patientUuid={mockPatientUuid}
          patient={mockPatient}
          visitContext={visitContext}
          closeWorkspace={mockCloseWorkspace}
          orderBasketExtensionProps={mockOrderBasketExtensionProps}
        />,
      );
      await user.click(screen.getByRole('button', { name: /sign and close/i }));
      return mockPostOrdersOnNewEncounter.mock.calls[0][3];
    }

    it('uses the login location by default', async () => {
      expect(await signAndGetOrderLocation(visitWithLocation)).toBe(sessionLocationUuid);
    });

    it("uses the visit's location when configured to", async () => {
      mockUseConfig.mockReturnValue({ ...defaultMockConfig, useVisitLocationForNewEncounters: true });

      expect(await signAndGetOrderLocation(visitWithLocation)).toBe('visit-location-uuid');
    });

    it('falls back to the login location when the visit has no location', async () => {
      mockUseConfig.mockReturnValue({ ...defaultMockConfig, useVisitLocationForNewEncounters: true });

      expect(await signAndGetOrderLocation({ ...mockVisitContext, location: null })).toBe(sessionLocationUuid);
    });

    it('uses the picked order location when the order location picker is shown', async () => {
      mockUseConfig.mockReturnValue({
        ...defaultMockConfig,
        orderLocationTagName: 'Order Location',
        useVisitLocationForNewEncounters: true,
      });

      expect(await signAndGetOrderLocation(visitWithLocation)).toBe(sessionLocationUuid);
    });
  });
});
