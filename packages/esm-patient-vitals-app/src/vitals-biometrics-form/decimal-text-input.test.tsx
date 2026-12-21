import React, { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { getLocale } from '@openmrs/esm-framework';
import { type VitalsBiometricsFormData } from './schema';
import { parseDecimalText } from './decimal-text-input.component';
import VitalsAndBiometricsInput from './vitals-biometrics-input.component';

const mockGetLocale = vi.mocked(getLocale);

function TemperatureField({ onValue, defaultValue }: { onValue: (value: unknown) => void; defaultValue?: number }) {
  const { control, watch } = useForm<VitalsBiometricsFormData>({
    defaultValues: { temperature: defaultValue },
  });
  const temperature = watch('temperature');

  useEffect(() => {
    onValue(temperature);
  }, [onValue, temperature]);

  return (
    <VitalsAndBiometricsInput
      control={control}
      fieldProperties={[{ id: 'temperature', name: 'Temperature', type: 'number' }]}
      label="Temperature"
      unitSymbol="DEG C"
    />
  );
}

describe('VitalsAndBiometricsInput decimal entry', () => {
  afterEach(() => {
    mockGetLocale.mockReturnValue('en');
  });

  it.each([
    ['36.4', 36.4],
    ['36,4', 36.4],
    ['36.', 36],
    ['36,', 36],
  ])('keeps "%s" as typed and passes %s to the form', async (typed, expected) => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<TemperatureField onValue={onValue} />);

    const input = screen.getByRole('textbox', { name: /temperature/i });
    expect(input).toHaveAttribute('inputmode', 'decimal');

    await user.type(input, typed);

    expect(input).toHaveValue(typed);
    expect(onValue).toHaveBeenLastCalledWith(expected);
  });

  it('passes no value to the form when the field is cleared', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<TemperatureField onValue={onValue} />);

    const input = screen.getByRole('textbox', { name: /temperature/i });
    await user.type(input, '36,4');
    await user.clear(input);

    expect(input).toHaveValue('');
    expect(onValue).toHaveBeenLastCalledWith(undefined);
  });

  it('ignores letters, a second decimal separator and a minus sign', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<TemperatureField onValue={onValue} />);

    const input = screen.getByRole('textbox', { name: /temperature/i });
    await user.type(input, '3a6,4.5-');

    expect(input).toHaveValue('36,45');
    expect(onValue).toHaveBeenLastCalledWith(36.45);
  });

  it('shows an existing value with a dot in an English session', () => {
    render(<TemperatureField onValue={vi.fn()} defaultValue={36.5} />);

    expect(screen.getByRole('textbox', { name: /temperature/i })).toHaveValue('36.5');
  });

  it('shows an existing value with a comma in a French session', () => {
    mockGetLocale.mockReturnValue('fr');
    render(<TemperatureField onValue={vi.fn()} defaultValue={36.5} />);

    expect(screen.getByRole('textbox', { name: /temperature/i })).toHaveValue('36,5');
  });

  it('accepts a dot in a French session', async () => {
    mockGetLocale.mockReturnValue('fr');
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<TemperatureField onValue={onValue} />);

    const input = screen.getByRole('textbox', { name: /temperature/i });
    await user.type(input, '36.4');

    expect(input).toHaveValue('36.4');
    expect(onValue).toHaveBeenLastCalledWith(36.4);
  });
});

describe('parseDecimalText', () => {
  it.each([
    ['36.4', 36.4],
    ['36,4', 36.4],
    ['36.', 36],
    ['36,', 36],
    [',5', 0.5],
    [' 70,5 ', 70.5],
    ['', undefined],
    [',', undefined],
    ['.', undefined],
  ])('reads "%s" as %s', (text, expected) => {
    expect(parseDecimalText(text)).toBe(expected);
  });
});
