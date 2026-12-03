import { describe, expect, it } from 'vitest';

import { PER_LITRE_ORDER_SCALE, VOLUME_MAX_ML, VOLUME_MIN_ML } from '@/server/category-attributes';
import { formatEuroCents, parseDecimalToCents, pricePerLitreCents } from '@/server/money';

import { normaliseSpaces } from '../support/messages';

// S17.2 (US-17.2) ACs 13, 29 to 31 and 51, at the level D-33 gives them: the arithmetic of the per-litre figure and
// the bound of the sort key's scale. Pure: no database. The order of the rows themselves is proved on the real
// loader in tests/integration/category-per-litre.test.ts. Every price is the demo's own (cents) or a boundary.

/** Cents of an euro text as the importer reads it, so a row below is written the way a feed writes it. */
const cents = (text: string): number => {
  const parsed = parseDecimalToCents(text);
  if (parsed === null) throw new Error(`not a price: ${text}`);
  return parsed;
};

/** The figure the visitor reads, before the "/L" of the message: "7,37 €". */
const shown = (perLitre: number): string => normaliseSpaces(formatEuroCents(perLitre));

describe('pricePerLitreCents: nearest cent, half up, in integers (AC 13, D-13)', () => {
  // The seven rows of AC 13: price in cents, volume in millilitres, the figure in cents per litre, and what is shown.
  it.each<[string, number, number, number, string]>([
    ['Mobil 5W-30, exact 737,25: below the half, down', 2949, 4000, 737, '7,37 €'],
    ['Repsol 10W-40, exact 797,5: a tie goes up', 1595, 2000, 798, '7,98 €'],
    ['Motul 5W-40, exact 572,5: a tie goes up', 2290, 4000, 573, '5,73 €'],
    ['Castrol 5W-30, exact 648,75: above the half, up', 2595, 4000, 649, '6,49 €'],
    ['Shell 5W-30, exact 709,8: up', 3549, 5000, 710, '7,10 €'],
    ['Repsol 5W-30 at 4,5 l, exact 710: no rounding', 3195, 4500, 710, '7,10 €'],
    ['Liqui Moly 0W-30 at 1 l: the pack price itself', 1090, 1000, 1090, '10,90 €'],
  ])('%s', (_name, price, volume, perLitre, text) => {
    expect(pricePerLitreCents(price, volume)).toBe(perLitre);
    expect(shown(perLitre)).toBe(text);
  });

  // The five other rows of 03-ux.md § D1, so the eleven are all pinned.
  it.each<[string, number, number, number]>([
    ['Mobil 0W-20, exact 822,5: a tie goes up', 3290, 4000, 823],
    ['Castrol 0W-40, exact 923,75', 3695, 4000, 924],
    ['Shell 10W-40, exact 989,8', 4949, 5000, 990],
    ['Total 5W-30, exact 558', 2790, 5000, 558],
    ['Castrol 5W-40, exact 798', 3990, 5000, 798],
  ])('D1 row: %s', (_name, price, volume, perLitre) => {
    expect(pricePerLitreCents(price, volume)).toBe(perLitre);
  });

  it('rounds up where the exact figure is a tie, the one place half up and "round half to even" part (Motul 572,5)', () => {
    // 572 is even: banker's rounding would give 572. The decision is half up (D-13).
    expect(pricePerLitreCents(2290, 4000)).toBe(573);
    // 797,5 and 822,5 sit on either side of an even and an odd neighbour and both go up.
    expect(pricePerLitreCents(1595, 2000)).toBe(798);
    expect(pricePerLitreCents(3290, 4000)).toBe(823);
  });

  it('is the exact quotient rounded half up for every price and volume of a grid, by an independent oracle', () => {
    // Quotient and remainder of p · 1000 / v, then half up on the remainder: no formula shared with the code.
    const oracle = (price: number, volume: number): number => {
      const numerator = BigInt(price) * 1000n;
      const divisor = BigInt(volume);
      const quotient = numerator / divisor;
      return Number(2n * (numerator % divisor) >= divisor ? quotient + 1n : quotient);
    };
    const volumes = [VOLUME_MIN_ML, 250, 500, 750, 1000, 1005, 1500, 2000, 3000, 4000, 4500, 5000, 5200, 20000, VOLUME_MAX_ML];
    const prices = [0, 1, 5, 29, 99, 110, 435, 999, 1090, 1595, 1999, 2290, 2949, 3195, 4949, 99999, 999999999];
    for (const volume of volumes) {
      for (const price of prices) {
        expect(pricePerLitreCents(price, volume), `${price} cents over ${volume} ml`).toBe(oracle(price, volume));
      }
    }
  });

  it('is a safe integer at the smallest and the largest volume and the largest price the importer accepts, with no overflow', () => {
    const largestPrice = cents('9999999.99');
    expect(largestPrice).toBe(999_999_999);
    // 999 999 999 cents in a 100 ml pack: 9 999 999 990 cents a litre, past int32 and still exact.
    expect(pricePerLitreCents(largestPrice, VOLUME_MIN_ML)).toBe(9_999_999_990);
    // The same price in 220 000 ml: 999 999 999 000 / 220 000 = 4 545 454,5409..., so 4 545 455.
    expect(pricePerLitreCents(largestPrice, VOLUME_MAX_ML)).toBe(4_545_455);
    for (const volume of [VOLUME_MIN_ML, VOLUME_MAX_ML]) {
      expect(Number.isSafeInteger(pricePerLitreCents(largestPrice, volume))).toBe(true);
    }
  });

  it('is zero for a price below half a cent a litre and one cent for the first that reaches it', () => {
    expect(pricePerLitreCents(0, 1000)).toBe(0);
    // 1 cent over 220 000 ml is 0,0045 cent a litre.
    expect(pricePerLitreCents(1, VOLUME_MAX_ML)).toBe(0);
    // 1 cent over 2 000 ml is exactly 0,5 cent a litre: a tie, up.
    expect(pricePerLitreCents(1, 2000)).toBe(1);
    expect(pricePerLitreCents(1, 2001)).toBe(0);
  });

  it('gives the same answer for the same pair, and a dearer shop of the same product its own figure (the volume is one per product)', () => {
    // A product holds one volume, so two shops differ by their price alone: the figure follows the price.
    expect(pricePerLitreCents(2949, 4000)).toBe(pricePerLitreCents(2949, 4000));
    expect(pricePerLitreCents(3599, 4000)).toBe(900);
    expect(pricePerLitreCents(3339, 4000)).toBe(835);
    expect(pricePerLitreCents(2949, 4000)).toBeLessThan(pricePerLitreCents(3339, 4000));
  });

  it('is never lower for a higher price at one volume, and never lower for a smaller volume at one price', () => {
    for (let price = 0; price <= 6000; price += 7) {
      expect(pricePerLitreCents(price + 1, 4000)).toBeGreaterThanOrEqual(pricePerLitreCents(price, 4000));
    }
    for (let volume = VOLUME_MIN_ML; volume < 8000; volume += 37) {
      expect(pricePerLitreCents(3000, volume)).toBeGreaterThanOrEqual(pricePerLitreCents(3000, volume + 1));
    }
  });

  it('is the exact integer at the prices a float parse gets wrong (0,29 and 4,35 euros, guardrail 4)', () => {
    // 0.29 · 100 and 4.35 · 100 drift in a float; the importer's integer cents divide to the exact figure.
    expect(pricePerLitreCents(cents('0.29'), 100)).toBe(290);
    expect(pricePerLitreCents(cents('4.35'), 1000)).toBe(435);
    // 5 cents over 3 000 ml is 1,67 cents a litre: up to 2.
    expect(pricePerLitreCents(5, 3000)).toBe(2);
  });

  it.each<[string, number, number]>([
    ['a negative price', -1, 4000],
    ['a fractional price', 10.5, 4000],
    ['a price that is not a number', Number.NaN, 4000],
    ['an infinite price', Number.POSITIVE_INFINITY, 4000],
    ['a zero volume', 2949, 0],
    ['a negative volume', 2949, -1000],
    ['a fractional volume', 2949, 1000.5],
    ['a volume that is not a number', 2949, Number.NaN],
    ['an infinite volume', 2949, Number.POSITIVE_INFINITY],
  ])('throws a RangeError for %s, never a figure', (_name, price, volume) => {
    expect(() => pricePerLitreCents(price, volume)).toThrow(RangeError);
  });
});

describe('the displayed figure never contradicts the exact-ratio order (AC 29, 31)', () => {
  /** p(a) · v(b) < p(b) · v(a): a precedes b by the exact ratio, in integers (AC 29). */
  const before = (a: [number, number], b: [number, number]): boolean => BigInt(a[0]) * BigInt(b[1]) < BigInt(b[0]) * BigInt(a[1]);

  it.each<[string, [number, number], [number, number]]>([
    ['Repsol 10W-40 (1595, 2000) before Castrol 5W-40 (3990, 5000)', [1595, 2000], [3990, 5000]],
    ['Shell 5W-30 (3549, 5000) before Repsol 5W-30 (3195, 4500)', [3549, 5000], [3195, 4500]],
  ])('%s: the same shown figure, ordered by the ratio', (_name, a, b) => {
    expect(pricePerLitreCents(...a)).toBe(pricePerLitreCents(...b));
    expect(before(a, b)).toBe(true);
    expect(before(b, a)).toBe(false);
  });

  it('shows a figure that does not decrease along the exact ratio, over a grid of packs', () => {
    const packs: [number, number][] = [];
    for (const volume of [500, 1000, 1500, 2000, 4000, 4500, 5000, 20000]) {
      for (let price = 100; price <= 9999; price += 331) packs.push([price, volume]);
    }
    // Sorted by the exact ratio with the cross product, never by a float.
    packs.sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
    for (let index = 1; index < packs.length; index += 1) {
      expect(pricePerLitreCents(...packs[index]), `${packs[index - 1]} then ${packs[index]}`).toBeGreaterThanOrEqual(
        pricePerLitreCents(...packs[index - 1]),
      );
    }
  });
});

describe('PER_LITRE_ORDER_SCALE: the key div(p · K, v) orders exactly as the ratio does (AC 29, 30; D-33)', () => {
  /** What Postgres computes: the integer quotient of p · K over v, both positive, so the floor. */
  const key = (price: number, volume: number): bigint => (BigInt(price) * BigInt(PER_LITRE_ORDER_SCALE)) / BigInt(volume);
  const ratioBefore = (a: [number, number], b: [number, number]): boolean => BigInt(a[0]) * BigInt(b[1]) < BigInt(b[0]) * BigInt(a[1]);

  it('is above the square of the largest volume, the bound that keeps two different ratios on two different keys', () => {
    expect(PER_LITRE_ORDER_SCALE).toBeGreaterThan(VOLUME_MAX_ML ** 2);
  });

  it('is a safe integer, so the constant the query binds is exact', () => {
    expect(Number.isSafeInteger(PER_LITRE_ORDER_SCALE)).toBe(true);
  });

  it('needs numeric in the query: the largest p · K does not fit a bigint', () => {
    expect(BigInt(999_999_999) * BigInt(PER_LITRE_ORDER_SCALE)).toBeGreaterThan(2n ** 63n - 1n);
  });

  it('gives two different ratios two different keys in the order of the ratio, at the closest the volumes allow', () => {
    // Ratios that differ by as little as the range lets them: neighbouring volumes at the top, one cent apart.
    const pairs: [[number, number], [number, number]][] = [
      [[1, 219_999], [1, VOLUME_MAX_ML]],
      [[999_999_999, VOLUME_MAX_ML], [999_999_998, 219_999]],
      [[1595, 2000], [3990, 5000]],
      [[3549, 5000], [3195, 4500]],
      [[1, 100], [1, 101]],
      [[219_999, 219_998], [220_000, 219_999]],
    ];
    for (const [a, b] of pairs) {
      const [first, second] = ratioBefore(a, b) ? [a, b] : [b, a];
      expect(key(...first), `${first} then ${second}`).toBeLessThan(key(...second));
    }
  });

  it('gives equal ratios one key, so an exact tie falls to the product id (AC 30)', () => {
    expect(key(1595, 2000)).toBe(key(3190, 4000));
    expect(key(1595, 2000)).toBe(key(7975, 10_000));
    expect(key(2949, 4000)).toBe(key(5898, 8000));
  });

  it('orders a grid of packs by the key exactly as by the cross product', () => {
    const packs: [number, number][] = [];
    for (const volume of [VOLUME_MIN_ML, 999, 1000, 1001, 4000, 4500, 4999, 5000, 219_999, VOLUME_MAX_ML]) {
      for (const price of [1, 2, 99, 1000, 1001, 2949, 3195, 3549, 999_999_998, 999_999_999]) packs.push([price, volume]);
    }
    for (const a of packs) {
      for (const b of packs) {
        const byKey = key(...a) < key(...b);
        expect(byKey, `${a} against ${b}`).toBe(ratioBefore(a, b));
      }
    }
  });
});
