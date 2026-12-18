import React, { forwardRef, useEffect, useState, type ComponentProps } from 'react';
import { TextInput } from '@carbon/react';
import { getLocale } from '@openmrs/esm-framework';

/**
 * Parses the text of a number field, reading either a dot or a comma as the decimal separator.
 * Returns undefined when the text holds no number.
 */
export function parseDecimalText(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.');
  if (!/\d/.test(normalized)) {
    return undefined;
  }
  const number = Number(normalized);
  return isNaN(number) ? undefined : number;
}

function toNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const number = Number(value);
  return isNaN(number) ? undefined : number;
}

function getDecimalSeparator(): string {
  try {
    return new Intl.NumberFormat(getLocale()).formatToParts(1.5).find((part) => part.type === 'decimal')?.value ?? '.';
  } catch {
    return '.';
  }
}

/** The text shown for a value that was not typed, e.g. a saved value loaded for editing. */
function toText(value: unknown): string {
  const number = toNumber(value);
  return number === undefined ? '' : String(number).replace('.', getDecimalSeparator());
}

const decimalPattern = /^\d*([.,]\d*)?$/;
const signedDecimalPattern = /^-?\d*([.,]\d*)?$/;

export interface DecimalTextInputProps extends Omit<ComponentProps<typeof TextInput>, 'onChange' | 'type' | 'value'> {
  /** Whether a leading minus sign can be typed. Defaults to false. */
  allowNegative?: boolean;
  /** Called with the number the text stands for, or undefined when the field holds no number. */
  onChange: (value: number | undefined) => void;
  value: unknown;
}

/**
 * A number field rendered as a text input, so that both "2.5" and "2,5" can be typed whatever the browser's
 * locale. An `<input type="number">` only accepts the decimal separator of the browser's locale, and some
 * browsers drop the digits typed before a separator they do not expect.
 *
 * The field keeps the text as typed and reports the number it stands for through `onChange`. Characters that
 * cannot be part of a number are ignored.
 */
export const DecimalTextInput = forwardRef<HTMLInputElement, DecimalTextInputProps>(function DecimalTextInput(
  { allowNegative = false, onChange, value, ...textInputProps },
  ref,
) {
  const [text, setText] = useState(() => toText(value));
  const pattern = allowNegative ? signedDecimalPattern : decimalPattern;

  // Follow a value set from outside (a saved value, a calculated quantity), unless the text already stands for it.
  useEffect(() => {
    setText((currentText) => (parseDecimalText(currentText) === toNumber(value) ? currentText : toText(value)));
  }, [value]);

  return (
    <TextInput
      autoComplete="off"
      {...textInputProps}
      inputMode="decimal"
      onChange={(event) => {
        const nextText = event.target.value;
        if (!pattern.test(nextText.trim())) {
          return;
        }
        setText(nextText);
        onChange(parseDecimalText(nextText));
      }}
      ref={ref}
      type="text"
      value={text}
    />
  );
});
