import React, { useEffect, useState } from 'react';
import { TextInput } from '@carbon/react';
import { formatDecimal } from '../common/helpers';

/** What the field accepts while typing: digits with at most one decimal separator, a dot or a comma. */
const partialDecimalPattern = /^\d*([.,]\d*)?$/;

/**
 * Parses the text of a decimal field, reading either a dot or a comma as the decimal separator.
 * Returns undefined when the text holds no digit.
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

interface DecimalTextInputProps {
  className?: string;
  id: string;
  inputRef: React.Ref<HTMLInputElement>;
  max?: number;
  min?: number;
  name: string;
  onBlur: () => void;
  onChange: (value: number | undefined) => void;
  onFocus: () => void;
  placeholder: string;
  readOnly?: boolean;
  style?: React.CSSProperties;
  value: unknown;
}

/**
 * A numeric field rendered as a text input. `<input type="number">` only accepts the decimal separator
 * of the browser's locale: depending on the browser, typing the other one clears the field or drops the
 * separator. This input accepts both, keeps the text as typed, and reports the parsed number.
 */
function DecimalTextInput({ inputRef, onChange, value, ...inputProps }: DecimalTextInputProps) {
  const [text, setText] = useState(() => formatDecimal(toNumber(value)) ?? '');

  // Follow a value set from outside (an encounter loaded for editing, the computed BMI) unless the
  // text already stands for that number.
  useEffect(() => {
    setText((current) => {
      const number = toNumber(value);
      return parseDecimalText(current) === number ? current : formatDecimal(number) ?? '';
    });
  }, [value]);

  return (
    <TextInput
      {...inputProps}
      autoComplete="off"
      inputMode="decimal"
      labelText=""
      onChange={(event) => {
        const nextText = event.target.value;
        if (!partialDecimalPattern.test(nextText.trim())) {
          return;
        }
        setText(nextText);
        onChange(parseDecimalText(nextText));
      }}
      ref={inputRef}
      aria-label={inputProps.name}
      title={inputProps.name}
      value={text}
    />
  );
}

export default DecimalTextInput;
