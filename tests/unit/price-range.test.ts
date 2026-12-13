import { describe, expect, it } from 'vitest';

import { categoryPageArgs, parseCategoryListingQuery } from '@/server/catalogue/category-query';
import { invalidEnds, priceKeyHeld, priceRangeKind, priceRangeOf } from '@/server/catalogue/price-range';

// S17.7 test target 1 (AC 2 to 9): the range in the address. Each end is read alone, a bad one is ignored for
// that end only and kept as typed for the field, a pair the wrong way round is swapped. Malformed is never an error.

type Raw = string | string[] | undefined;
const read = (precio_desde: Raw, precio_hasta?: Raw) => parseCategoryListingQuery({ precio_desde, precio_hasta }).price;
const EMPTY = { state: 'empty', text: '' };
const ok = (text: string) => ({ state: 'ok', text });
const bad = (text: string) => ({ state: 'invalid', text });

describe('the price range of a category address', () => {
  it('is empty with no key, and with keys left empty or holding spaces (AC 7)', () => {
    for (const [from, to] of [[undefined, undefined], ['', ''], ['  ', undefined]] as const) {
      const price = read(from, to);
      expect(price).toEqual({ from: EMPTY, to: EMPTY, range: null });
      expect(priceKeyHeld(price)).toBe(false);
      expect(invalidEnds(price)).toBeNull();
    }
  });

  it.each([
    ['50', undefined, { fromCents: 5000, toCents: null }, '50', ''],
    [undefined, '90', { fromCents: null, toCents: 9000 }, '', '90'],
    ['', '40', { fromCents: null, toCents: 4000 }, '', '40'],
    ['50', '90', { fromCents: 5000, toCents: 9000 }, '50', '90'],
    ['19.5', ' 1234,5 ', { fromCents: 1950, toCents: 123450 }, '19,50', '1234,50'],
    ['0', '20', { fromCents: 0, toCents: 2000 }, '0', '20'],
    [undefined, '0,00', { fromCents: null, toCents: 0 }, '', '0'],
    // Equal ends are valid (AC 9), however they are written.
    ['40', '040,00', { fromCents: 4000, toCents: 4000 }, '40', '40'],
    // The wrong way round: range and fields both carry the corrected pair (AC 8).
    ['90', '19,5', { fromCents: 1950, toCents: 9000 }, '19,50', '90'],
  ])('reads %j and %j as %j', (from, to, range, fromText, toText) => {
    const price = read(from, to);
    expect(price.range).toEqual(range);
    expect([price.from.text, price.to.text]).toEqual([fromText, toText]);
    expect(invalidEnds(price)).toBeNull();
    expect(priceKeyHeld(price)).toBe(true);
  });

  it('ignores a bad end for that end only and keeps its text (AC 5, 6)', () => {
    expect(read('abc', '40')).toEqual({ from: bad('abc'), to: ok('40'), range: { fromCents: null, toCents: 4000 } });
    expect(read('40', '-5')).toEqual({ from: ok('40'), to: bad('-5'), range: { fromCents: 4000, toCents: null } });
    expect(read('25 €', '1.200')).toEqual({ from: bad('25 €'), to: bad('1.200'), range: null });
    expect([invalidEnds(read('abc', '40')), invalidEnds(read('40', '-5')), invalidEnds(read('x', 'y'))]).toEqual(['from', 'to', 'both']);
    expect(priceKeyHeld(read('abc'))).toBe(true);
  });

  it('reads a repeated key as a bad end, with its first value that holds something (AC 5)', () => {
    expect(read(['1', '2'], '40')).toEqual({ from: bad('1'), to: ok('40'), range: { fromCents: null, toCents: 4000 } });
    expect(read(['', '7']).from).toEqual(bad('7'));
    expect(read(['', ' ']).from).toEqual(bad(''));
  });

  it('cuts a bad text to 12 characters, never through one', () => {
    expect(read('1234567890123456').from).toEqual(bad('123456789012'));
    expect(read('12345678901😀x').from).toEqual(bad('12345678901😀'));
  });

  it('gives the loader the valid ends as its last two arguments, a bad end the same as none', () => {
    const tail = (from: Raw, to: Raw) => categoryPageArgs('filtros', parseCategoryListingQuery({ precio_desde: from, precio_hasta: to }), null).slice(9);
    expect(tail('90', '50')).toEqual([5000, 9000]);
    expect(tail('0', 'x')).toEqual([0, null]);
    expect(tail('x', '')).toEqual([null, null]);
  });
});

describe('a range from its two ends', () => {
  it('is null without an end, and names its shape', () => {
    expect(priceRangeOf(null, null)).toBeNull();
    const kindOf = (from: number | null, to: number | null) => {
      const range = priceRangeOf(from, to);
      return range === null ? null : priceRangeKind(range);
    };
    expect([kindOf(0, null), kindOf(null, 0), kindOf(1, 2), kindOf(5, 5)]).toEqual(['from', 'to', 'both', 'equal']);
  });
});
