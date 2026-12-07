import { describe, expect, it, vi } from 'vitest';

import { toHomeFigures } from '@/server/catalogue/home-catalogue';

// The tree read behind the home reaches the database; this file tests only the pure function, so the
// module that would open a pool is mocked (what the read returns is tests/integration/home-catalogue.test.ts).
vi.mock('@/server/catalogue/category-tree', () => ({ getPublicCategoryTree: vi.fn() }));

// The contract of `toHomeFigures` (S19.3 04-design § Contract C1): the two numbers of the home's subline,
// the public products and the groups with a public product (S19.3 ACs 7, 8, 10). The figures sentence and
// its shops figure are gone (AC 41), so the figures carry no shop count.

/** Groups as the tree reader gives them, reduced to what the figures read. */
const groups = (...counts: number[]) => counts.map((productCount) => ({ productCount }));

describe('toHomeFigures (S19.3 04-design § Contract C1)', () => {
  it('is null without a group', () => {
    expect(toHomeFigures([])).toBeNull();
  });

  it('with one group gives its count and one group, one product included (AC 8)', () => {
    expect(toHomeFigures(groups(12))).toEqual({ products: 12, groups: 1 });
    expect(toHomeFigures(groups(1))).toEqual({ products: 1, groups: 1 });
  });

  it('with two groups sums both counts, not the first one only (S18.3 AC 19, 20; S19.3 AC 10)', () => {
    expect(toHomeFigures(groups(12, 3))).toEqual({ products: 15, groups: 2 });
  });

  it('with three groups sums every count and counts every group (AC 7, 10)', () => {
    expect(toHomeFigures(groups(1, 1, 1))).toEqual({ products: 3, groups: 3 });
    expect(toHomeFigures(groups(2, 40, 7))).toEqual({ products: 49, groups: 3 });
  });

  it('counts groups, not products: many products in one group is still one group', () => {
    expect(toHomeFigures(groups(12345))).toEqual({ products: 12345, groups: 1 });
  });

  it('carries no shop figure (S19.3 AC 41)', () => {
    expect(Object.keys(toHomeFigures(groups(4, 6)) ?? {}).sort()).toEqual(['groups', 'products']);
  });
});
