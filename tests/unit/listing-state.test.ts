import { describe, expect, it } from 'vitest';

import { decideListing, type ListCounts, type ListingFacts } from '@/server/catalogue/listing-state';

// S17.7 test target 4 (AC 49 to 53): which card an empty list draws, decided once by the server. The lists are the
// design's: `base` (brand, attributes, car), `unshopped` (base inside the range), `shown` (the chosen shops' list).

const none = (count: number): ListCounts => ({ productCount: count, fit: null });
/** A list under a car: what fits, what is unknown, what was left out. */
const car = (fitsCount: number, unknownCount: number, leftOutCount: number): ListCounts => ({
  productCount: fitsCount + unknownCount,
  fit: { fitsCount, unknownCount, leftOutCount },
});

describe('decideListing with a range', () => {
  const ranged = (facts: Omit<ListingFacts, 'ranged'>) => decideListing({ ranged: true, ...facts });

  it('is results with the counts of the list: the shown one with a shop, else the unshopped one', () => {
    expect(ranged({ base: none(9), unshopped: none(4), shown: null, narrowed: false })).toEqual({ state: 'results', ...none(4) });
    expect(ranged({ base: none(9), unshopped: none(0), shown: none(2), narrowed: true })).toEqual({ state: 'results', ...none(2) });
    expect(ranged({ base: car(5, 2, 1), unshopped: car(2, 1, 1), shown: null, narrowed: true })).toEqual({ state: 'results', ...car(2, 1, 1) });
  });

  it('is price-no-match only when the range alone narrows, with no fit counts (AC 49)', () => {
    expect(ranged({ base: none(9), unshopped: none(0), shown: null, narrowed: false })).toEqual({ state: 'price-no-match', ...none(0) });
  });

  it('is no-match when a brand, a selection or a car narrows too (AC 51)', () => {
    expect(ranged({ base: none(9), unshopped: none(0), shown: null, narrowed: true })).toEqual({ state: 'no-match', ...none(0) });
    expect(ranged({ base: car(3, 0, 2), unshopped: car(0, 0, 0), shown: null, narrowed: true })).toEqual({ state: 'no-match', ...car(0, 0, 0) });
  });

  it('is all-left-out when the range holds only products that do not fit the car (AC 53)', () => {
    expect(ranged({ base: car(3, 0, 2), unshopped: car(0, 0, 2), shown: null, narrowed: true })).toEqual({ state: 'all-left-out', ...car(0, 0, 2) });
  });

  it('is shop-no-match with a shop while brand, attributes and car alone list something (AC 52)', () => {
    expect(ranged({ base: none(9), unshopped: none(4), shown: none(0), narrowed: false })).toEqual({ state: 'shop-no-match', ...none(0) });
    // The shop card wins over the car's, even with every product of the shown list a non-fit.
    expect(ranged({ base: car(1, 0, 3), unshopped: car(0, 0, 3), shown: car(0, 0, 3), narrowed: true })).toEqual({
      state: 'shop-no-match',
      ...car(0, 0, 3),
    });
  });

  it('with a shop and nothing listed before the shop and the range, is the card of those filters, with their counts', () => {
    expect(ranged({ base: none(0), unshopped: none(0), shown: none(0), narrowed: true })).toEqual({ state: 'no-match', ...none(0) });
    expect(ranged({ base: car(0, 0, 4), unshopped: car(0, 0, 1), shown: car(0, 0, 0), narrowed: true })).toEqual({ state: 'all-left-out', ...car(0, 0, 4) });
  });
});

describe('decideListing with no range keeps the order of before (S19.12)', () => {
  const plain = (base: ListCounts, shown: ListCounts | null) => decideListing({ ranged: false, base, unshopped: base, shown, narrowed: true });

  it.each([
    ['a list', none(3), null, 'results', none(3)],
    ['a chosen shop with products', none(3), none(1), 'results', none(1)],
    ['a chosen shop with none', none(3), none(0), 'shop-no-match', none(0)],
    ['an empty list', none(0), null, 'no-match', none(0)],
    ['an empty list with a shop', none(0), none(0), 'no-match', none(0)],
    ['every product left out', car(0, 0, 2), car(0, 0, 1), 'all-left-out', car(0, 0, 2)],
    ['an empty list under a car', car(0, 0, 0), null, 'no-match', car(0, 0, 0)],
    ['a chosen shop whose products do not fit', car(1, 0, 2), car(0, 0, 2), 'shop-no-match', car(0, 0, 2)],
  ] as const)('%s', (_name, base, shown, state, counts) => {
    expect(plain(base, shown)).toEqual({ state, ...counts });
  });
});
