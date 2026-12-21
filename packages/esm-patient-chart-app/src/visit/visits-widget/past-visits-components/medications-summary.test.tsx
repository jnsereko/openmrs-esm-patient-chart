import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { getLocale, useConfig } from '@openmrs/esm-framework';
import { type ChartConfig } from '../../../config-schema';
import { type OrderItem } from '../visit.resource';
import MedicationSummary from './medications-summary.component';

const mockGetLocale = vi.mocked(getLocale);
const mockUseConfig = vi.mocked(useConfig<ChartConfig>);
const drugOrderTypeUUID = 'drug-order-type-uuid';

const medication = {
  order: {
    uuid: 'order-uuid',
    orderType: { uuid: drugOrderTypeUUID },
    drug: { display: 'Paracetamol syrup 120mg/5ml', strength: '120mg/5ml' },
    dose: 3.75,
    doseUnits: { display: 'Milliliter' },
    route: { display: 'Oral' },
    frequency: { display: 'Three times daily' },
    duration: 2.5,
    durationUnits: { display: 'Days' },
    quantity: 37.5,
    dateActivated: '2026-11-18T08:00:00.000+0000',
    orderer: { display: 'doctor' },
  },
} as unknown as OrderItem;

describe('MedicationSummary', () => {
  afterEach(() => {
    mockGetLocale.mockReturnValue('en');
  });

  it("writes the dose, duration and quantity with the decimal separator of the user's locale", () => {
    mockGetLocale.mockReturnValue('fr');
    mockUseConfig.mockReturnValue({ drugOrderTypeUUID } as ChartConfig);

    render(<MedicationSummary medications={[medication]} />);

    expect(screen.getByText(/3,75 milliliter/)).toBeInTheDocument();
    expect(screen.getByText(/for 2,5 days/)).toBeInTheDocument();
    expect(screen.getByText(/37,5/)).toBeInTheDocument();
    expect(screen.queryByText(/3\.75/)).not.toBeInTheDocument();
  });

  it('writes them with a dot in English', () => {
    mockUseConfig.mockReturnValue({ drugOrderTypeUUID } as ChartConfig);

    render(<MedicationSummary medications={[medication]} />);

    expect(screen.getByText(/3\.75 milliliter/)).toBeInTheDocument();
    expect(screen.getByText(/37\.5/)).toBeInTheDocument();
  });
});
