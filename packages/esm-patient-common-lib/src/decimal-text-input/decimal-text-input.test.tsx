import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getLocale } from '@openmrs/esm-framework';
import { DecimalTextInput, parseDecimalText } from './decimal-text-input.component';

const mockGetLocale = vi.mocked(getLocale);

describe('parseDecimalText', () => {
  it.each([
    ['2.5', 2.5],
    ['2,5', 2.5],
    [' 12 ', 12],
    ['-0,75', -0.75],
    ['3.', 3],
  ])('reads "%s" as %s', (text, expected) => {
    expect(parseDecimalText(text)).toBe(expected);
  });

  it.each(['', ' ', '-', ',', '.'])('reads "%s" as no number', (text) => {
    expect(parseDecimalText(text)).toBeUndefined();
  });
});

describe('DecimalTextInput', () => {
  afterEach(() => {
    mockGetLocale.mockReturnValue('en');
  });

  it.each([
    ['2.5', 2.5],
    ['2,5', 2.5],
    ['12', 12],
  ])('keeps "%s" as typed and reports %s', async (typed, expected) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DecimalTextInput id="dose" labelText="Dose" onChange={onChange} value={undefined} />);
    const input = screen.getByRole('textbox', { name: 'Dose' });

    await user.type(input, typed);

    expect(input).toHaveAttribute('inputmode', 'decimal');
    expect(input).toHaveValue(typed);
    expect(onChange).toHaveBeenLastCalledWith(expected);
  });

  it('ignores letters, a minus sign and a second decimal separator', async () => {
    const user = userEvent.setup();
    render(<DecimalTextInput id="dose" labelText="Dose" onChange={vi.fn()} value={undefined} />);
    const input = screen.getByRole('textbox', { name: 'Dose' });

    await user.type(input, '-4a5,6.7');

    expect(input).toHaveValue('45,67');
  });

  it('accepts a leading minus sign when negative numbers are allowed', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DecimalTextInput allowNegative id="result" labelText="Result" onChange={onChange} value={undefined} />);

    await user.type(screen.getByRole('textbox', { name: 'Result' }), '-1,5');

    expect(onChange).toHaveBeenLastCalledWith(-1.5);
  });

  it('reports undefined when the field is cleared', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DecimalTextInput id="dose" labelText="Dose" onChange={onChange} value={2} />);

    await user.clear(screen.getByRole('textbox', { name: 'Dose' }));

    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it("shows a value set from outside with the decimal separator of the user's locale", () => {
    mockGetLocale.mockReturnValue('fr');
    const { rerender } = render(<DecimalTextInput id="dose" labelText="Dose" onChange={vi.fn()} value={2.5} />);
    const input = screen.getByRole('textbox', { name: 'Dose' });
    expect(input).toHaveValue('2,5');

    rerender(<DecimalTextInput id="dose" labelText="Dose" onChange={vi.fn()} value={3.75} />);
    expect(input).toHaveValue('3,75');
  });

  it('does not rewrite the typed text when the value it reported comes back', async () => {
    mockGetLocale.mockReturnValue('fr');
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<DecimalTextInput id="dose" labelText="Dose" onChange={onChange} value={undefined} />);
    const input = screen.getByRole('textbox', { name: 'Dose' });

    await user.type(input, '3.75');
    rerender(<DecimalTextInput id="dose" labelText="Dose" onChange={onChange} value={3.75} />);

    expect(input).toHaveValue('3.75');
  });
});
