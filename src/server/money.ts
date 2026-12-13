// The one money helper (guardrail 4). Pure: no `server-only`, so the importer
// (parse) and a server component (format) both import it. Money is integer
// cents, EUR, IVA included; no float is stored, summed or returned.

const DECIMAL_PRICE = /^(\d{1,7})(?:[.,](\d{1,2}))?$/;
const TYPED_AMOUNT = /^(\d{1,6})(?:[.,](\d{1,2}))?$/;

/** The digits of `text` under `form` (whole part, then decimals) as integer cents, or null. Never a float. */
function centsOf(form: RegExp, text: string): number | null {
  const match = form.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/**
 * Parses decimal text such as `19.99`, `19,99` or `12` straight to integer
 * cents by digit handling, never through a float. Returns `null` for anything
 * else: more than two decimals (never rounded), thousands separators, signs,
 * exponents, blanks, and zero. At most 9 999 999,99, so it fits `integer`.
 */
export function parseDecimalToCents(text: string): number | null {
  const total = centsOf(DECIMAL_PRICE, text);
  return total !== null && total > 0 ? total : null;
}

/**
 * Reads an amount a visitor typed (S17.7 AC 2 to 4): one to six digits, then
 * optionally one comma or dot and one or two digits, straight to integer cents.
 * Zero is an amount here; anything else is `null`, as in parseDecimalToCents.
 * At most 999 999,99.
 */
export function parseAmountToCents(text: string): number | null {
  return centsOf(TYPED_AMOUNT, text);
}

const euroFormat = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  // CLDR drops the separator on four digits; the design wants 1.234,50 €.
  useGrouping: 'always',
});

/**
 * Formats integer cents for display, for example `1999` gives `19,99 €` (the
 * space before the euro sign is U+00A0). Throws `RangeError` for a non-integer
 * or negative argument. The only division by 100 in the code base lives here.
 */
export function formatEuroCents(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new RangeError('cents must be a non-negative integer');
  }
  return euroFormat.format(cents / 100);
}

/**
 * Cents per litre of a pack, nearest cent, half up (S17.2 D-13):
 * floor((2·p·1000 + v) / (2·v)), for example 2949 cents over 4000 ml gives 737
 * and 1595 over 2000 gives 798. BigInt throughout, so no step makes a fraction
 * or a float. A display figure only: never stored, summed, logged or sent as a
 * price. Throws `RangeError` unless `priceCents` is an integer >= 0 and
 * `volumeMl` an integer >= 1.
 */
export function pricePerLitreCents(priceCents: number, volumeMl: number): number {
  if (!Number.isInteger(priceCents) || priceCents < 0) {
    throw new RangeError('priceCents must be a non-negative integer');
  }
  if (!Number.isInteger(volumeMl) || volumeMl < 1) {
    throw new RangeError('volumeMl must be a positive integer');
  }
  const p = BigInt(priceCents);
  const v = BigInt(volumeMl);
  return Number((2n * p * 1000n + v) / (2n * v));
}

/**
 * Formats integer cents as the machine decimal text schema.org takes, for
 * example `1999` gives `19.99` and `5` gives `0.05`: always a dot, always two
 * decimals, no thousands separator. By digit slicing, with no division and no
 * float. `formatEuroCents` stays the display format. Throws `RangeError` for a
 * non-integer or negative argument.
 */
export function centsToDecimalString(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new RangeError('cents must be a non-negative integer');
  }
  const digits = String(cents).padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * An amount with no symbol for a chip or a heading: `50`, `19,50`, `1.234,50`
 * (S17.7). The decimals show only when the cents are not zero. From
 * formatEuroCents by slicing. Throws as it does.
 */
export function formatAmountShort(cents: number): string {
  return formatEuroCents(cents).replace(/\s€$/, '').replace(/,00$/, '');
}

/** An amount as a field echoes it: `50`, `19,50`, `1234,50`, never a thousands dot (S17.7 AC 35). */
export function formatAmountField(cents: number): string {
  return amountParamValue(cents).replace('.', ',');
}

/** An amount as a link writes it: `50`, `19.50`, `1234.50`; a dot, because a comma would be encoded (S17.7). */
export function amountParamValue(cents: number): string {
  return centsToDecimalString(cents).replace(/\.00$/, '');
}
