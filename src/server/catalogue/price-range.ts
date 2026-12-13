// The price range of a category address (S17.7): `precio_desde` and `precio_hasta`.
// Pure: no server-only, no database, no environment, so the parser, the page and the
// reader all import it. Amounts are integer cents (guardrail 4), read and written by
// money.ts alone. A typed amount lives in the address only: nothing here logs it
// (guardrail 5). The SQL of the range is category-price.ts's.

import { formatAmountField, parseAmountToCents } from '../money';

/**
 * An applied range. At least one end is set, the lowest first; integers 0 to
 * 99999999, both inclusive. No range is `null`, never two null ends.
 */
export type PriceRange = { fromCents: number | null; toCents: number | null };

/** One end as the address holds it. */
export type PriceEnd = {
  /** `invalid` is ignored for this end only (AC 5); `empty` is no limit (AC 7). */
  state: 'empty' | 'ok' | 'invalid';
  /** What the field shows: '' when empty, the echo form when ok, the typed text cut to 12 characters when invalid. */
  text: string;
};

export type CategoryPriceQuery = { from: PriceEnd; to: PriceEnd; range: PriceRange | null };

/** The most characters of a bad value a field shows (AC 35). */
const INVALID_TEXT_MAX = 12;

type ReadEnd = { end: PriceEnd; cents: number | null };

function invalidEnd(text: string): ReadEnd {
  // By code point, so the cut never leaves half a character.
  return { end: { state: 'invalid', text: Array.from(text.trim()).slice(0, INVALID_TEXT_MAX).join('') }, cents: null };
}

function readEnd(value: string | string[] | undefined): ReadEnd {
  // A repeated key is a bad value (AC 5); the field shows the first one that holds something.
  if (Array.isArray(value)) return invalidEnd(value.find((entry) => entry.trim() !== '') ?? '');
  if (value === undefined || value.trim() === '') return { end: { state: 'empty', text: '' }, cents: null };
  const cents = parseAmountToCents(value);
  return cents === null ? invalidEnd(value) : { end: { state: 'ok', text: formatAmountField(cents) }, cents };
}

/**
 * The raw `precio_desde` and `precio_hasta` to the range and its fields. A pair the
 * wrong way round is swapped, fields included, so the two agree (AC 8). Never throws.
 */
export function parsePriceQuery(
  desde: string | string[] | undefined,
  hasta: string | string[] | undefined,
): CategoryPriceQuery {
  let from = readEnd(desde);
  let to = readEnd(hasta);
  if (from.cents !== null && to.cents !== null && from.cents > to.cents) [from, to] = [to, from];
  return { from: from.end, to: to.end, range: priceRangeOf(from.cents, to.cents) };
}

/** The range of two ends, or null with neither: the reader's one way from its arguments to a range. */
export function priceRangeOf(fromCents: number | null, toCents: number | null): PriceRange | null {
  return fromCents === null && toCents === null ? null : { fromCents, toCents };
}

/** The shape of a range, which picks its wording: both ends, one of them, or two equal ones. */
export function priceRangeKind(range: PriceRange): 'both' | 'from' | 'to' | 'equal' {
  if (range.toCents === null) return 'from';
  if (range.fromCents === null) return 'to';
  return range.fromCents === range.toCents ? 'equal' : 'both';
}

/** Which ends hold a bad value (AC 36); null for none. */
export function invalidEnds(query: CategoryPriceQuery): 'from' | 'to' | 'both' | null {
  const from = query.from.state === 'invalid';
  const to = query.to.state === 'invalid';
  if (from && to) return 'both';
  return from ? 'from' : to ? 'to' : null;
}

/** A price key of the address holds a value, good or bad (AC 32). */
export function priceKeyHeld(query: CategoryPriceQuery): boolean {
  return query.from.state !== 'empty' || query.to.state !== 'empty';
}
