import { describe, expect, it } from 'vitest';

import { bestPriceFlags, type BestPriceOffer } from '@/server/catalogue/best-price';

// The "Más barata" rule (D-1, D-4): flag every offer at the lowest price, but only when the prices hold at
// least two distinct values and the offers come from at least two distinct shops. By value, not position.

/** Offers written "A500": shop letter, then price in cents. */
function offers(...specs: string[]): BestPriceOffer[] {
  return specs.map((spec) => ({ shopId: spec.charCodeAt(0), priceCents: Number(spec.slice(1)) }));
}

/** Each price in its own shop, so the pre-D-4 cases keep their meaning. */
function ownShops(...prices: number[]): BestPriceOffer[] {
  return prices.map((priceCents, i) => ({ shopId: i + 1, priceCents }));
}

describe('bestPriceFlags (D-1)', () => {
  it('flags nothing for a single offer', () => {
    expect(bestPriceFlags(ownShops(1049))).toEqual([false]);
  });

  it('flags nothing when every offer has the same price', () => {
    expect(bestPriceFlags(ownShops(1049, 1049, 1049))).toEqual([false, false, false]);
  });

  it('flags nothing for two equal prices', () => {
    expect(bestPriceFlags(ownShops(500, 500))).toEqual([false, false]);
  });

  it('flags every offer tied at the lowest price when a dearer one exists', () => {
    expect(bestPriceFlags(ownShops(1049, 1049, 1130))).toEqual([true, true, false]);
  });

  it('flags only the first of four distinct prices given cheapest first', () => {
    expect(bestPriceFlags(ownShops(1195, 1295, 1395, 1530))).toEqual([true, false, false, false]);
  });

  it('flags by value, not by position, when the cheaper price comes later', () => {
    expect(bestPriceFlags(ownShops(1299, 1149))).toEqual([false, true]);
  });

  it('does not flag a second-lowest price tied among itself', () => {
    expect(bestPriceFlags(ownShops(900, 1000, 1000))).toEqual([true, false, false]);
  });

  it('keeps the input length and order, and an empty input gives an empty result', () => {
    expect(bestPriceFlags([])).toEqual([]);
    expect(bestPriceFlags(ownShops(3, 1, 2, 1))).toHaveLength(4);
    expect(bestPriceFlags(ownShops(3, 1, 2, 1))).toEqual([false, true, false, true]);
  });

  it('compares integer cents exactly, one cent apart', () => {
    expect(bestPriceFlags(ownShops(1999, 2000))).toEqual([true, false]);
  });
});

describe('bestPriceFlags needs two shops (D-4)', () => {
  it.each([
    [['A500'], [false]],
    [['A500', 'A600'], [false, false]],
    [['A500', 'A500'], [false, false]],
    [['A500', 'A600', 'B700'], [true, false, false]],
    [['A500', 'B500', 'C900'], [true, true, false]],
    [['A500', 'B500'], [false, false]],
    [['A500', 'A500', 'B900'], [true, true, false]],
    [['A500', 'A900', 'B500'], [true, false, true]],
    [['A600', 'B500', 'A900'], [false, true, false]],
    [[], []],
  ])('%j flags %j', (specs, flags) => {
    expect(bestPriceFlags(offers(...specs))).toEqual(flags);
  });
});
