import { describe, expect, it, vi } from 'vitest';

import { toHomeFigures } from '@/server/catalogue/home-catalogue';
import { toOilChangeBlock, type OilChangePick } from '@/server/catalogue/oil-change-block';
import type { OilChangePartKey } from '@/server/catalogue/oil-change-parts';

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

// S19.8 (ACs 12 to 16, D-5, guardrail 4): the oil-change block's sum and missing rule, over hand-made picks.
describe('toOilChangeBlock (S19.8 06-design § Contract)', () => {
  const pick = (n: number, priceCents: number, shopId: number, shopName = `Tienda ${shopId}`): OilChangePick => ({
    slug: `producto-${n}`,
    title: `Producto ${n}`,
    volumeMl: null,
    offerId: 100 + n,
    priceCents,
    shopId,
    shopName,
  });
  const ALL_PAGES = new Set(['aceite-de-motor', 'filtros-de-aceite', 'filtros-de-aire', 'filtros-de-combustible', 'filtros-de-habitaculo']);
  const KEYS: OilChangePartKey[] = ['oil', 'oil-filter', 'air-filter', 'fuel-filter', 'cabin-filter'];

  it('with five picks sums the five prices as integers and counts shops by id (hand sum 2595+549+690+1680+745 = 6259)', () => {
    const picks = new Map<OilChangePartKey, OilChangePick>([
      ['oil', pick(1, 2595, 4)],
      ['oil-filter', pick(2, 549, 3)],
      ['air-filter', pick(3, 690, 3)],
      ['fuel-filter', pick(4, 1680, 1)],
      ['cabin-filter', pick(5, 745, 2)],
    ]);
    const block = toOilChangeBlock(picks, ALL_PAGES);
    expect(block?.sum).toEqual({ state: 'sum', sumCents: 6259, shopCount: 4 });
    expect(block?.parts[0]).toEqual({
      key: 'oil',
      categorySlug: 'aceite-de-motor',
      hasPublicPage: true,
      product: { slug: 'producto-1', title: 'Producto 1', volumeMl: null, offer: { offerId: 101, priceCents: 2595, shopName: 'Tienda 4' } },
    });
    // No shop id leaves the server step.
    expect(JSON.stringify(block)).not.toContain('shopId');
  });

  it('counts two shops that share a name as two, and one shop for all five as one', () => {
    const twoNamed = new Map(KEYS.map((key, i): [OilChangePartKey, OilChangePick] => [key, pick(i, 100, i < 2 ? i + 1 : 1, 'Igual')]));
    expect(toOilChangeBlock(twoNamed, ALL_PAGES)?.sum).toEqual({ state: 'sum', sumCents: 500, shopCount: 2 });
    const oneShop = new Map(KEYS.map((key, i): [OilChangePartKey, OilChangePick] => [key, pick(i, 101, 7)]));
    expect(toOilChangeBlock(oneShop, ALL_PAGES)?.sum).toEqual({ state: 'sum', sumCents: 505, shopCount: 1 });
  });

  it('with four picks gives missing with no figure, and an empty slot for the fifth', () => {
    const picks = new Map(KEYS.filter((key) => key !== 'fuel-filter').map((key, i): [OilChangePartKey, OilChangePick] => [key, pick(i, 500, i)]));
    const block = toOilChangeBlock(picks, ALL_PAGES);
    expect(block?.sum).toEqual({ state: 'missing' });
    expect(block?.parts[3]).toEqual({ key: 'fuel-filter', categorySlug: 'filtros-de-combustible', hasPublicPage: true, product: null });
  });

  it('with no pick is null', () => {
    expect(toOilChangeBlock(new Map(), ALL_PAGES)).toBeNull();
  });

  it('puts the parts in the constant order whatever the map order, and reads hasPublicPage from the slug set', () => {
    const picks = new Map<OilChangePartKey, OilChangePick>([
      ['cabin-filter', pick(5, 300, 1)],
      ['oil', pick(1, 200, 1)],
    ]);
    const block = toOilChangeBlock(picks, new Set(['filtros-de-habitaculo']));
    expect(block?.parts.map((part) => [part.key, part.hasPublicPage, part.product?.slug ?? null])).toEqual([
      ['oil', false, 'producto-1'],
      ['oil-filter', false, null],
      ['air-filter', false, null],
      ['fuel-filter', false, null],
      ['cabin-filter', true, 'producto-5'],
    ]);
  });
});
