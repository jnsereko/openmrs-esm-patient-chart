import { getLocale } from '@openmrs/esm-framework';

function getDecimalSeparator(locale: string): string {
  try {
    return new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === 'decimal')?.value ?? '.';
  } catch {
    // Not a locale Intl knows
    return '.';
  }
}

/**
 * Writes a decimal number with the decimal separator of the user's locale, e.g. "2,5" in French and "2.5" in
 * English. Only the separator changes: the digits are left as they are and no grouping is added, so the result
 * reads like the plain number shown elsewhere. Whole numbers and values that are not plain decimal numbers
 * (text results, null, undefined) are returned unchanged.
 *
 * @param value The number, or a string holding one, to format.
 * @param locale The locale to format for. Defaults to the user's locale.
 */
export function formatDecimal<T>(value: T, locale: string = getLocale()): T | string {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return value;
  }
  const text = typeof value === 'number' ? String(value) : value.trim();
  if (!/^-?\d+\.\d+$/.test(text)) {
    return value;
  }
  return text.replace('.', getDecimalSeparator(locale));
}
