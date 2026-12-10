import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import type { FilterSet } from '@/db/filter-sets';
import { categories, products } from '@/db/schema';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';
import { getSimilarProducts } from '@/server/catalogue/similar-products';

import { insertCategory, insertListedProduct } from '../support/catalogue';
import { idOf } from '../support/category-tree';
import { resetDatabase } from '../support/db';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4).
vi.setConfig({ testTimeout: 30_000 });

// S18.4 (US-18.4 ACs 12 to 19), test target 7: every reader asks the category's filter set, never its address.
// The world is a second group with two invented categories, one with the engine-oil filter set and one with
// none, holding products with the same stored attributes, beside the starting engine-oil category. The existing
// engine-oil tests (category-filters, category-per-litre, product-page, similar-products) keep proving the
// behaviour itself; this file proves who decides it. Invented data only.

beforeEach(resetDatabase);
afterAll(closeDb);

const GROUP = 'grupo-de-lubricantes';
const OIL = 'lubricantes-con-filtros';
const PLAIN = 'lubricantes-sin-filtros';

type Attrs = { viscosity: string | null; volumeMl: number | null; acea: string[] | null; oilType?: string; approvals?: string[] };

async function product(categoryId: number, slug: string, price: number, attrs: Attrs, brand: string | null = null) {
  return insertListedProduct({
    slug,
    title: `Lubricante ${slug}`,
    prices: [price],
    categoryId,
    brand,
    extra: {
      brandNormalised: brand === null ? null : brand.toUpperCase(),
      attrViscosity: attrs.viscosity,
      attrVolumeMl: attrs.volumeMl,
      attrAcea: attrs.acea,
      attrOilType: attrs.oilType ?? null,
      attrApprovals: attrs.approvals ?? null,
    },
  });
}

/** Two categories under a new group, one per filter set, with mirrored products; and one product in the starting engine oil. */
async function world() {
  const group = await insertCategory({ slug: GROUP, name: 'Grupo de lubricantes', position: 1 });
  const oil = await insertCategory({ slug: OIL, name: 'Lubricantes con filtros', parentId: group.id, filterSet: 'engine_oil' });
  const plain = await insertCategory({ slug: PLAIN, name: 'Lubricantes sin filtros', parentId: group.id });
  for (const [category, prefix] of [
    [oil.id, 'con'],
    [plain.id, 'sin'],
  ] as const) {
    await product(category, `${prefix}-a`, 2000, { viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], oilType: 'synthetic', approvals: ['VW 504 00', 'MB 229.51'] }, 'Marca');
    await product(category, `${prefix}-b`, 1000, { viscosity: '10W-40', volumeMl: 1000, acea: ['A3/B4'] }, null);
    await product(category, `${prefix}-c`, 1500, { viscosity: '5W-30', volumeMl: null, acea: null }, null);
    await product(category, `${prefix}-d`, 1200, { viscosity: '0W-20', volumeMl: 5000, acea: null }, 'Marca');
  }
  await product(await idOf('aceite-de-motor'), 'motor-a', 3000, { viscosity: '5W-30', volumeMl: 5000, acea: ['C3'] });
  return { group, oil, plain };
}

async function setFilterSet(slug: string, filterSet: FilterSet) {
  await getDb().update(categories).set({ filterSet }).where(eq(categories.slug, slug));
}

async function page(slug: string, sort: 'price-asc' | 'price-per-litre' = 'price-asc', viscosity: string | null = null) {
  const read = await getPublicCategoryPage(slug, 1, null, sort, null, viscosity);
  if (read === null) throw new Error(`no page ${slug}`);
  return read;
}

const oilBySlug = (rows: { slug: string; oil: unknown }[]) => Object.fromEntries(rows.map((row) => [row.slug, row.oil]));

describe('the category page follows the filter set (AC 12, 13, 18)', () => {
  it('engine oil: filters, facets, the selection, the per-litre sort and the row data', async () => {
    await world();
    const read = await page(OIL);
    expect(read.attributeFilter).not.toBeNull();
    expect(read.attributeFilter?.groups.map((group) => group.key)).toEqual(['viscosity', 'volume', 'acea']);
    expect(read.withoutVolumeCount).toBe(1);
    expect(read.sorts).toEqual(['price-asc', 'price-per-litre', 'price-desc', 'name']);
    expect(read.products.every((row) => row.oil !== null)).toBe(true);
    // S19.6: con-d holds the lowest figure (1200 c for 5 L, 240 c/L), so con-a carries no "Mejor €/L".
    expect(oilBySlug(read.products)['con-a']).toEqual({ viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], pricePerLitreCents: 500, isBestPerLitre: false });
    // S19.7 test target 3: Tipo and Homologaciones as held, absent ones null.
    const detail = Object.fromEntries(read.products.map((row) => [row.slug, row.compare.oilDetail]));
    expect(detail['con-a']).toEqual({ oilType: 'synthetic', approvals: ['VW 504 00', 'MB 229.51'] });
    expect(detail['con-b']).toEqual({ oilType: null, approvals: null });

    const selected = await page(OIL, 'price-asc', '5W-30');
    expect(selected.products.map((row) => row.slug).sort()).toEqual(['con-a', 'con-c']);

    const perLitre = await page(OIL, 'price-per-litre');
    expect(perLitre.sort).toBe('price-per-litre');
    // 2,40 €/L, then 5,00 €/L, then 10,00 €/L, then the one with no volume.
    expect(perLitre.products.map((row) => row.slug)).toEqual(['con-d', 'con-a', 'con-b', 'con-c']);
  });

  it('none: no filters, the selection ignored, three sorts, the per-litre address falling to the default, no row data', async () => {
    await world();
    const read = await page(PLAIN);
    expect(read.attributeFilter).toBeNull();
    expect(read.withoutVolumeCount).toBeNull();
    expect(read.sorts).toEqual(['price-asc', 'price-desc', 'name']);
    expect(read.products.map((row) => row.oil)).toEqual([null, null, null, null]);
    // S19.7 test target 3: sin-a holds a type and approvals, and still carries no oil detail.
    expect(read.products.map((row) => row.compare.oilDetail)).toEqual([null, null, null, null]);

    expect(await page(PLAIN, 'price-asc', '5W-30')).toEqual(read);
    const perLitre = await page(PLAIN, 'price-per-litre');
    expect(perLitre.sort).toBe('price-asc');
    expect(perLitre).toEqual(read);
  });

  it('two engine-oil categories each filter, sort and count their own products only', async () => {
    await world();
    const mine = await page(OIL, 'price-asc', '5W-30');
    const starting = await page('aceite-de-motor', 'price-asc', '5W-30');
    expect(mine.products.map((row) => row.slug).sort()).toEqual(['con-a', 'con-c']);
    expect(mine.categoryProductCount).toBe(4);
    expect(starting.products.map((row) => row.slug)).toEqual(['motor-a']);
    expect(starting.categoryProductCount).toBe(1);
    const viscosity = (read: typeof mine) => read.attributeFilter?.groups.find((group) => group.key === 'viscosity');
    expect(viscosity(mine)?.options.find((option) => option.label === '5W-30')?.count).toBe(2);
    expect(viscosity(starting)?.options.map((option) => [option.label, option.count])).toEqual([['5W-30', 1]]);
  });
});

describe('a row follows its own product\'s category, on a group page, search and similar (AC 14, 16)', () => {
  it('the group page tags exactly the rows of the engine-oil category, and has no filters of its own', async () => {
    await world();
    const read = await page(GROUP);
    expect(read.attributeFilter).toBeNull();
    expect(read.sorts).toEqual(['price-asc', 'price-desc', 'name']);
    const oil = oilBySlug(read.products);
    expect(Object.keys(oil).sort()).toEqual(['con-a', 'con-b', 'con-c', 'con-d', 'sin-a', 'sin-b', 'sin-c', 'sin-d']);
    for (const [slug, row] of Object.entries(oil)) {
      if (slug.startsWith('con-')) expect(row, slug).not.toBeNull();
      else expect(row, slug).toBeNull();
    }
  });

  it('search tags the engine-oil rows only, with their per-litre', async () => {
    await world();
    const read = await getPublicSearchPage(parseSearchTerm('lubricante'), 1);
    if (read === null || read.state !== 'results') throw new Error('no results');
    const oil = oilBySlug(read.products);
    // S19.6 AC 11: search never tags "Mejor €/L".
    expect(oil['con-a']).toEqual({ viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], pricePerLitreCents: 500, isBestPerLitre: false });
    expect(oil['sin-a']).toBeNull();
    expect(oil['motor-a']).not.toBeNull();
  });

  it('similar products count the viscosity on engine oil only, and tag rows by the set', async () => {
    await world();
    // Engine oil: same brand and viscosity first (none here), then the same viscosity, then the same brand.
    const withSet = await getSimilarProducts('con-a');
    expect(withSet.map((row) => row.slug)).toEqual(['con-c', 'con-d']);
    expect(withSet.every((row) => row.oil !== null)).toBe(true);
    // None: the viscosity does not count, so only the same brand is similar, with no row data.
    const without = await getSimilarProducts('sin-a');
    expect(without.map((row) => row.slug)).toEqual(['sin-d']);
    expect(without.map((row) => row.oil)).toEqual([null]);
    // No brand and no counted viscosity: nothing to match on.
    expect(await getSimilarProducts('sin-c')).toEqual([]);
    expect((await getSimilarProducts('con-c')).map((row) => row.slug)).toEqual(['con-a']);
  });
});

describe('the product page follows the filter set (AC 15)', () => {
  it('shows the card and the per-litre on engine oil, neither on none', async () => {
    await world();
    const withSet = await getPublicProductBySlug('con-a');
    expect(withSet?.attributes).toMatchObject({ viscosity: '5W-30', acea: ['C3'] });
    expect(withSet?.pricePerLitreCents).toBe(500);
    const without = await getPublicProductBySlug('sin-a');
    expect(without?.attributes).toBeNull();
    expect(without?.pricePerLitreCents).toBeNull();
  });
});

describe('turning the setting off and on (AC 17, 19)', () => {
  it('off: an ordinary category on the next read, nothing stored or public changed; on: the held values again', async () => {
    const { oil } = await world();
    const storedBefore = await getDb().select().from(products).where(eq(products.categoryId, oil.id));
    const onBefore = await page(OIL);
    const productBefore = await getPublicProductBySlug('con-a');

    await setFilterSet(OIL, 'none');
    const off = await page(OIL);
    expect(off.attributeFilter).toBeNull();
    expect(off.sorts).toEqual(['price-asc', 'price-desc', 'name']);
    expect(off.products.map((row) => row.oil)).toEqual([null, null, null, null]);
    expect(off.products.map((row) => row.slug)).toEqual(onBefore.products.map((row) => row.slug));
    expect(off.categoryProductCount).toBe(onBefore.categoryProductCount);
    expect((await getPublicProductBySlug('con-a'))?.attributes).toBeNull();
    expect(await getDb().select().from(products).where(eq(products.categoryId, oil.id))).toEqual(storedBefore);

    await setFilterSet(OIL, 'engine_oil');
    expect(await page(OIL)).toEqual(onBefore);
    expect(await getPublicProductBySlug('con-a')).toEqual(productBefore);
  });

  it('turning the starting engine oil off leaves its page an ordinary one, and on again as before', async () => {
    await world();
    const before = await page('aceite-de-motor');
    await setFilterSet('aceite-de-motor', 'none');
    const off = await page('aceite-de-motor');
    expect(off.attributeFilter).toBeNull();
    expect(off.products.map((row) => row.oil)).toEqual([null]);
    await setFilterSet('aceite-de-motor', 'engine_oil');
    expect(await page('aceite-de-motor')).toEqual(before);
  });
});
