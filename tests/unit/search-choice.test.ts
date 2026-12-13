import { describe, expect, it } from 'vitest';

import {
  resolveSearchChoice,
  searchBrands,
  searchOutcome,
  type SearchListRow,
  type SearchTally,
} from '@/server/catalogue/search-choice';

// S17.8 (ACs 14, 21, 42, 44, D-11, D-30): what the rows of the list statement mean. A row is one stored brand value
// with the tally of its matches and of the ones a chosen shop sells. No database.

const tally = (over: Partial<SearchTally> = {}): SearchTally => ({
  listed: 0, fitsCount: 0, unknownCount: 0, leftOutCount: 0, exactNoFitCount: 0, ...over,
});
const row = (brandNormalised: string | null, whole: Partial<SearchTally>, picked: Partial<SearchTally> = whole): SearchListRow => ({
  brandNormalised, whole: tally(whole), picked: tally(picked),
});
const SHOP = { id: 9, slug: 'autodoc', name: 'Autodoc' };

describe('resolveSearchChoice (S17.8)', () => {
  it('sums every row, the brandless one included, when nothing is chosen', () => {
    const choice = resolveSearchChoice({ rows: [row('BOSCH', { listed: 3 }), row(null, { listed: 2 })], shops: [] }, null);
    expect(choice).toMatchObject({ brand: null, shops: [], term: { listed: 5 }, filtered: { listed: 5 } });
  });

  it('takes every stored value behind a brand slug, one with only left-out matches included', () => {
    const rows = [
      row('MANN FILTER', { listed: 2, fitsCount: 2 }),
      row('MANN-FILTER', { leftOutCount: 4 }),
      row('BOSCH', { listed: 7, unknownCount: 7 }),
    ];
    const choice = resolveSearchChoice({ rows, shops: [] }, 'mann-filter');
    expect(choice.brand).toEqual({ slug: 'mann-filter', values: ['MANN FILTER', 'MANN-FILTER'] });
    expect(choice.filtered).toEqual(tally({ listed: 2, fitsCount: 2, leftOutCount: 4 }));
    expect(choice.term).toEqual(tally({ listed: 9, fitsCount: 2, unknownCount: 7, leftOutCount: 4 }));
  });

  it.each([
    ['names nothing', 'valeo'],
    ['is held only by left-out products (D-30)', 'mahle'],
  ])('reads a brand that %s as no brand: the same choice as without it', (_why, brand) => {
    const read = { rows: [row('BOSCH', { listed: 3 }), row('MAHLE', { leftOutCount: 2 })], shops: [SHOP] };
    expect(resolveSearchChoice(read, brand)).toEqual(resolveSearchChoice(read, null));
  });

  it('counts the picked products under a shop, and the whole when no shop is valid', () => {
    const rows = [row('BOSCH', { listed: 3 }, { listed: 1 }), row(null, { listed: 2 }, { listed: 2 })];
    expect(resolveSearchChoice({ rows, shops: [SHOP] }, null)).toMatchObject({ shops: [SHOP], filtered: { listed: 3 }, term: { listed: 5 } });
    expect(resolveSearchChoice({ rows, shops: [SHOP] }, 'bosch').filtered.listed).toBe(1);
    expect(resolveSearchChoice({ rows, shops: [] }, null).filtered.listed).toBe(5);
  });
});

describe('searchOutcome (S17.8)', () => {
  const outcome = (rows: SearchListRow[], page: number, brand: string | null = null, shops = [SHOP]) =>
    searchOutcome(resolveSearchChoice({ rows, shops }, brand), page);

  it.each([
    ['no match', [], 1, { state: 'no-results' }],
    ['no match, page 2', [], 2, null],
    ['only left out', [row('BOSCH', { leftOutCount: 4 })], 1, { state: 'all-left-out', leftOutCount: 4 }],
    ['only left out, page 2', [row('BOSCH', { leftOutCount: 4 })], 2, null],
    ['one page exactly', [row('BOSCH', { listed: 24 })], 1, { state: 'results', pageCount: 1 }],
    ['the last page', [row('BOSCH', { listed: 25 })], 2, { state: 'results', pageCount: 2 }],
    ['past the last page', [row('BOSCH', { listed: 24 })], 2, null],
    ['past the last page of the filtered list', [row('BOSCH', { listed: 60 }, { listed: 24 })], 2, null],
  ] as [string, SearchListRow[], number, unknown][])('%s', (_name, rows, page, expected) => {
    expect(outcome(rows, page)).toEqual(expected);
  });

  it('is filter-empty on page 1 and missing after when a valid brand and a valid shop share no product', () => {
    const rows = [row('BOSCH', { listed: 3 }, {}), row('MAHLE', { listed: 2 }, { listed: 2 })];
    expect(outcome(rows, 1, 'bosch')).toEqual({ state: 'filter-empty' });
    expect(outcome(rows, 2, 'bosch')).toBeNull();
  });

  it('is filter-empty, never all-left-out, when the choice leaves only products that do not fit', () => {
    expect(outcome([row('BOSCH', { listed: 3, leftOutCount: 1 }, { leftOutCount: 1 })], 1, 'bosch')).toEqual({ state: 'filter-empty' });
  });
});

describe('searchBrands (S17.8 AC 14)', () => {
  it('merges values of one slug, takes the label of the larger, and orders by count, label, slug', () => {
    expect(
      searchBrands([
        { normalised: 'MANN-FILTER', label: 'MANN-FILTER', productCount: 1 },
        { normalised: 'MANN FILTER', label: ' Mann Filter ', productCount: 3 },
        { normalised: 'ZETA', label: 'Zeta', productCount: 9 },
        { normalised: 'AGIP', label: null, productCount: 2 },
        { normalised: 'ABA', label: 'aba', productCount: 2 },
        { normalised: '***', label: '***', productCount: 50 },
      ]),
    ).toEqual([
      { slug: 'zeta', label: 'Zeta', productCount: 9 },
      { slug: 'mann-filter', label: 'Mann Filter', productCount: 4 },
      { slug: 'aba', label: 'aba', productCount: 2 },
      { slug: 'agip', label: 'AGIP', productCount: 2 },
    ]);
  });

  it('gives a tie of two labels to the smaller one, whatever the row order', () => {
    const rows = [
      { normalised: 'K N', label: 'K N', productCount: 2 },
      { normalised: 'K&N', label: 'K&N', productCount: 2 },
    ];
    const [first] = searchBrands(rows);
    expect(first).toEqual(searchBrands([...rows].reverse())[0]);
    expect(first.productCount).toBe(4);
  });
});
