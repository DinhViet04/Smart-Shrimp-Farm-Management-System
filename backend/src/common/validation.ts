import { Transform } from 'class-transformer';
import { buildMessage, ValidateBy, ValidationOptions } from 'class-validator';

const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

/**
 * Converts a plain decimal number written as text ("12.5") to a number and leaves
 * every other value untouched, so @IsNumber / @IsInt can still reject it.
 * Unlike @Type(() => Number) it never turns true/false into 1/0, [] into 0,
 * "0x10" into 16 or "" into 0.
 *
 * emptyAsUndefined: for query strings, where "?page=" means "not given".
 */
export function ToNumber(
  options: { emptyAsUndefined?: boolean } = {},
): PropertyDecorator {
  return Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const text = value.trim();
    if (text === '') return options.emptyAsUndefined ? undefined : value;
    return DECIMAL.test(text) ? Number(text) : value;
  });
}

/** Query-string boolean: only "true" / "false" are converted; anything else is left for @IsBoolean to reject. */
export function ToBoolean(): PropertyDecorator {
  return Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  });
}

/** Rejects text made only of spaces, tabs or new lines. Non-text values are left to the other rules. */
export function NotBlank(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'notBlank',
      validator: {
        validate: (value: unknown) =>
          typeof value !== 'string' || value.trim().length > 0,
        defaultMessage: buildMessage(
          (each) => `${each}$property must not be blank`,
          validationOptions,
        ),
      },
    },
    validationOptions,
  );
}

/** Largest value of a PostgreSQL INTEGER column. */
export const INT32_MAX = 2_147_483_647;

/** Time of day "HH:mm" (or "H:mm", optional ":ss"). */
export const TIME_OF_DAY = /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
