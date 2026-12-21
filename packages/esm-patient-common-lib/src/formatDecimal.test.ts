import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLocale } from '@openmrs/esm-framework';
import { formatDecimal } from './formatDecimal';

const mockGetLocale = vi.mocked(getLocale);

describe('formatDecimal', () => {
  afterEach(() => {
    mockGetLocale.mockReturnValue('en');
  });

  it("writes a decimal with the decimal separator of the user's locale", () => {
    mockGetLocale.mockReturnValue('fr');
    expect(formatDecimal(2.5)).toBe('2,5');
    expect(formatDecimal('95.4')).toBe('95,4');
    expect(formatDecimal(-0.75)).toBe('-0,75');

    mockGetLocale.mockReturnValue('en');
    expect(formatDecimal(2.5)).toBe('2.5');
  });

  it('takes the locale as an argument', () => {
    expect(formatDecimal(2.5, 'de')).toBe('2,5');
    expect(formatDecimal(2.5, 'en-GB')).toBe('2.5');
  });

  it('does not group digits or change them', () => {
    expect(formatDecimal(12345.678, 'fr')).toBe('12345,678');
  });

  it('returns whole numbers and anything that is not a plain decimal unchanged', () => {
    expect(formatDecimal(140, 'fr')).toBe(140);
    expect(formatDecimal('1.5 x 10^9', 'fr')).toBe('1.5 x 10^9');
    expect(formatDecimal('Positive', 'fr')).toBe('Positive');
    expect(formatDecimal(null, 'fr')).toBeNull();
    expect(formatDecimal(undefined, 'fr')).toBeUndefined();
  });

  it('falls back to a dot for a locale Intl does not know', () => {
    expect(formatDecimal(2.5, 'not a locale')).toBe('2.5');
  });
});
