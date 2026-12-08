import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import {
  CATEGORY_PAGE_SIZE,
  getPublicCategoryPage,
  type CategoryShop,
  type PublicCategoryPage,
} from '@/server/catalogue/category-page';
import { parseShopParam, shopsArg } from '@/server/catalogue/category-query';

import { CAR, OTHER_MAKE } from '../support/car';
import {
  insertCategory,
  insertFeed,
  insertFitment,
  insertOffer,
  insertProduct,
  insertShop,
  vehicleIdBySlug,
} from '../support/catalogue';
import { insertOilProduct } from '../support/attributes';
import { resetDatabase } from '../support/db';

vi.setConfig({ testTimeout: 30_000 });

// S19.12 order A: the shop strip's counts (TT-3), the validity of `tienda` (TT-2) and the shown counts and state
// (TT-8) through the category reader. One world per describe, built in beforeAll, read-only cases. Expected
// figures are worked out by hand from the world below, and the strip is also read against an oracle over the
// reader's own unfiltered cards.

afterAll(async () => {
  await closeDb();
});

/** The loader's shops argument from raw `tienda` values, as the page builds it. */
const key = (...values: string[]) => shopsArg(parseShopParam(values));

type Row = Pick<CategoryShop, 'name' | 'productCount' | 'cheapestCount' | 'cheapestTag' | 'chosen'>;
const rowsOf = (page: PublicCategoryPage | null): Row[] =>
  (page?.shops ?? []).map(({ name, productCount, cheapestCount, cheapestTag, chosen }) => ({
    name,
    productCount,
    cheapestCount,
    cheapestTag,
    chosen,
  }));
const strip = (name: string, productCount: number, cheapestCount: number, cheapestTag: CategoryShop['cheapestTag'], chosen = false): Row => ({
  name,
  productCount,
  cheapestCount,
  cheapestTag,
  chosen,
});

/** Every card of the listing, all pages, with no shop chosen. */
async function allCards(slug: string, brand: string | null, vehicleId: number | null) {
  const first = await getPublicCategoryPage(slug, 1, brand, 'price-asc', vehicleId);
  if (first === null) throw new Error(`${slug} has no page`);
  const cards = [...first.products];
  for (let page = 2; page <= first.pageCount; page += 1) {
    cards.push(...((await getPublicCategoryPage(slug, page, brand, 'price-asc', vehicleId))?.products ?? []));
  }
  return cards;
}

/** The oracle: per shop name, the products it sells and those where one of its lines carries the best flag. */
async function oracle(slug: string, brand: string | null, vehicleId: number | null) {
  const sold = new Map<string, number>();
  const cheapest = new Map<string, number>();
  for (const card of await allCards(slug, brand, vehicleId)) {
    for (const name of new Set(card.lines.map((line) => line.shopName))) sold.set(name, (sold.get(name) ?? 0) + 1);
    for (const name of new Set(card.lines.filter((line) => line.isBestPrice).map((line) => line.shopName))) {
      cheapest.set(name, (cheapest.get(name) ?? 0) + 1);
    }
  }
  return { sold, cheapest };
}

describe('the shop strip, its validity and the shown counts on a leaf and its group (TT-2, TT-3, TT-8)', () => {
  const GROUP = 'tiendas-grupo';
  const LEAF = 'tiendas-hoja';
  let carId = 0;
  const slugOf: Record<string, string> = {};

  beforeAll(async () => {
    await resetDatabase();
    carId = await vehicleIdBySlug(CAR.slug);
    const otherId = await vehicleIdBySlug(OTHER_MAKE.slug);
    const group = await insertCategory({ slug: GROUP, name: 'Grupo tiendas' });
    const leaf = await insertCategory({ slug: LEAF, name: 'Hoja tiendas', parentId: group.id });
    const elsewhere = await insertCategory({ slug: 'otra-categoria', name: 'Otra' });

    const feedOf: Record<string, number> = {};
    for (const name of ['Alfa', 'Beta', 'Gamma', 'Delta', 'Fuera', 'Escondida']) {
      const shop = await insertShop({ name });
      slugOf[name] = shop.slug;
      feedOf[name] = await insertFeed(shop.id);
    }
    const unapproved = await insertShop({ name: 'Sin Aprobar', isApproved: false });
    slugOf['Sin Aprobar'] = unapproved.slug;
    feedOf['Sin Aprobar'] = await insertFeed(unapproved.id);

    const product = async (slug: string, brand: string, offers: [string, number, { isHidden?: boolean }?][]) => {
      const { id } = await insertProduct({ slug, title: `Producto ${slug}`, brand, brandNormalised: brand.toUpperCase(), categoryId: leaf.id });
      for (const [shop, priceCents, extra] of offers) await insertOffer({ productId: id, feedId: feedOf[shop], priceCents, ...extra });
      return id;
    };
    // P1: Alfa cheapest. The unapproved shop is cheaper still, and counts nowhere.
    const p1 = await product('p1', 'Bosch', [['Alfa', 1000], ['Beta', 1200], ['Sin Aprobar', 100]]);
    // P2: two tied offers of Alfa count once. Escondida's only offer is hidden.
    const p2 = await product('p2', 'Bosch', [['Alfa', 900], ['Alfa', 900], ['Beta', 1500], ['Escondida', 50, { isHidden: true }]]);
    // P3: Beta and Gamma tie at the lowest price: both take it.
    const p3 = await product('p3', 'Mahle', [['Beta', 800], ['Gamma', 800], ['Alfa', 1000]]);
    // P4: all equal: no shop. P5: one line: no shop. P6: one shop with two prices: Delta.
    await product('p4', 'Mahle', [['Gamma', 700], ['Delta', 700]]);
    await product('p5', 'Mahle', [['Delta', 500]]);
    await product('p6', 'Mahle', [['Delta', 600], ['Delta', 650]]);
    // Fuera sells only outside the subtree: not a shop of this category.
    const out = await insertProduct({ slug: 'fuera', title: 'Producto fuera', categoryId: elsewhere.id });
    await insertOffer({ productId: out.id, feedId: feedOf.Fuera, priceCents: 300 });

    // With the car: P1 fits, P3 does not (it fits another car), the rest are unknown.
    await insertFitment(p1, carId, feedOf.Alfa);
    await insertFitment(p3, otherId, feedOf.Alfa);
    void p2;
  });

  const ALL_NO_CAR: Row[] = [
    strip('Alfa', 3, 2, 'top'),
    strip('Beta', 3, 1, 'other'),
    strip('Delta', 3, 1, 'other'),
    strip('Gamma', 2, 1, 'other'),
  ];

  it.each([LEAF, GROUP])('counts the public shops of the list on %s: sold once per product, ties to every tied shop (TT-3)', async (slug) => {
    expect(rowsOf(await getPublicCategoryPage(slug, 1, null, 'price-asc'))).toEqual(ALL_NO_CAR);
  });

  it('writes each shop by its slug and never an id', async () => {
    const page = await getPublicCategoryPage(LEAF, 1, null, 'price-asc');
    expect(page?.shops.map((shop) => shop.slug)).toEqual(['Alfa', 'Beta', 'Delta', 'Gamma'].map((name) => slugOf[name]));
    for (const shop of page?.shops ?? []) expect(Object.keys(shop).sort()).toEqual(['cheapestCount', 'cheapestTag', 'chosen', 'name', 'productCount', 'slug']);
  });

  it('follows the brand and the car (TT-3, AC 18)', async () => {
    expect(rowsOf(await getPublicCategoryPage(LEAF, 1, 'bosch', 'price-asc'))).toEqual([strip('Alfa', 2, 2, 'top'), strip('Beta', 2, 0, null)]);
    expect(rowsOf(await getPublicCategoryPage(LEAF, 1, null, 'price-asc', carId))).toEqual([
      strip('Alfa', 2, 2, 'top'),
      strip('Delta', 3, 1, 'other'),
      strip('Beta', 2, 0, null),
      strip('Gamma', 1, 0, null),
    ]);
  });

  it.each([
    ['no brand, no car', null, false],
    ['a brand', 'mahle', false],
    ['a car', null, true],
    ['a brand and a car', 'bosch', true],
  ] as const)('equals the oracle over the reader\'s own unfiltered cards with %s', async (_label, brand, withCar) => {
    const vehicleId = withCar ? carId : null;
    const { sold, cheapest } = await oracle(LEAF, brand, vehicleId);
    const page = await getPublicCategoryPage(LEAF, 1, brand, 'price-asc', vehicleId);
    expect(page?.shops.length).toBeGreaterThan(0);
    expect(new Map(page?.shops.map((shop) => [shop.name, shop.productCount]))).toEqual(sold);
    for (const shop of page?.shops ?? []) expect(shop.cheapestCount, shop.name).toBe(cheapest.get(shop.name) ?? 0);
  });

  it('does not follow the shop filter: the same strip with shops chosen, the chosen ones marked (AC 18)', async () => {
    const chosen = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', null, null, null, null, key(slugOf.Gamma, slugOf.Delta));
    expect(rowsOf(chosen)).toEqual([
      strip('Alfa', 3, 2, 'top'),
      strip('Beta', 3, 1, 'other'),
      strip('Delta', 3, 1, 'other', true),
      strip('Gamma', 2, 1, 'other', true),
    ]);
  });

  it.each([
    ['an unknown slug', ['no-existe']],
    ['a malformed value', ['Alfa!', '']],
    ['a shop that is not approved', ['Sin Aprobar']],
    ['a shop whose only offer is hidden', ['Escondida']],
    ['a shop public only in another category', ['Fuera']],
  ])('ignores %s: the page is the page without it (TT-2, AC 3)', async (_label, names) => {
    const values = names.map((name) => slugOf[name] ?? name);
    for (const vehicleId of [null, carId]) {
      for (const slug of [LEAF, GROUP]) {
        const plain = await getPublicCategoryPage(slug, 1, null, 'price-asc', vehicleId);
        const named = await getPublicCategoryPage(slug, 1, null, 'price-asc', vehicleId, null, null, null, shopsArg(values));
        expect(named, `${slug}, car ${vehicleId}`).toEqual(plain);
      }
    }
  });

  it('drops the invalid values and keeps the valid one beside them (AC 3)', async () => {
    const mixed = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', null, null, null, null, key('no-existe', slugOf['Sin Aprobar'], slugOf.Gamma));
    const gamma = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', null, null, null, null, key(slugOf.Gamma));
    expect(mixed).toEqual(gamma);
    expect(mixed?.shops.filter((shop) => shop.chosen).map((shop) => shop.name)).toEqual(['Gamma']);
  });

  it('narrows the counts to the products with an offer of a chosen shop (TT-8, AC 27)', async () => {
    const gamma = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', null, null, null, null, key(slugOf.Gamma));
    expect(gamma).toMatchObject({ state: 'results', productCount: 2, pageCount: 1, categoryProductCount: 6, fit: null });
    const two = await getPublicCategoryPage(GROUP, 1, null, 'price-asc', null, null, null, null, key(slugOf.Gamma, slugOf.Alfa));
    expect(two).toMatchObject({ state: 'results', productCount: 4, pageCount: 1 });
  });

  it('narrows the three fit counts with a car, the left-out one included (TT-8, AC 38)', async () => {
    const plain = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', carId);
    expect(plain).toMatchObject({ productCount: 5, fit: { fitsCount: 1, unknownCount: 4, leftOutCount: 1 } });
    // Gamma sells P3 (no-fit) and P4 (unknown).
    const gamma = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', carId, null, null, null, key(slugOf.Gamma));
    expect(gamma).toMatchObject({ state: 'results', productCount: 1, pageCount: 1, fit: { fitsCount: 0, unknownCount: 1, leftOutCount: 1 } });
    // Beta sells P1 (fits), P2 (unknown) and P3 (no-fit).
    const beta = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', carId, null, null, null, key(slugOf.Beta));
    expect(beta).toMatchObject({ productCount: 2, fit: { fitsCount: 1, unknownCount: 1, leftOutCount: 1 } });
  });

  it('is shop-no-match when the chosen shops sell none of a non-empty list, and keeps the chosen shop at 0 (TT-8, AC 22, 42)', async () => {
    const page = await getPublicCategoryPage(LEAF, 1, 'bosch', 'price-asc', null, null, null, null, key(slugOf.Gamma));
    expect(page).toMatchObject({ state: 'shop-no-match', productCount: 0, pageCount: 1, products: [] });
    expect(rowsOf(page)).toEqual([strip('Alfa', 2, 2, 'top'), strip('Beta', 2, 0, null), strip('Gamma', 0, 0, null, true)]);
    expect(page?.shops.at(-1)?.slug).toBe(slugOf.Gamma);
    // With a car, the same state, and the fit counts are the shown list's (all zero here).
    const car = await getPublicCategoryPage(LEAF, 1, 'bosch', 'price-asc', carId, null, null, null, key(slugOf.Gamma));
    expect(car).toMatchObject({ state: 'shop-no-match', productCount: 0, fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 0 } });
  });

  it('keeps the brand chips and the category count before the shop filter (D4)', async () => {
    const plain = await getPublicCategoryPage(LEAF, 1, null, 'price-asc');
    const gamma = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', null, null, null, null, key(slugOf.Gamma));
    expect(gamma?.brands).toEqual(plain?.brands);
    expect(gamma?.categoryProductCount).toBe(plain?.categoryProductCount);
    expect(gamma?.indexable).toBe(plain?.indexable);
  });
});

describe('the strip on every page and the page past the last shown page (TT-3, TT-8)', () => {
  const LEAF = 'tiendas-paginas';
  const MANY = CATEGORY_PAGE_SIZE + 2;
  let big = '';
  let small = '';

  beforeAll(async () => {
    await resetDatabase();
    const leaf = await insertCategory({ slug: LEAF, name: 'Tiendas páginas' });
    const bigShop = await insertShop({ name: 'Grande' });
    const smallShop = await insertShop({ name: 'Pequeña' });
    big = bigShop.slug;
    small = smallShop.slug;
    const bigFeed = await insertFeed(bigShop.id);
    const smallFeed = await insertFeed(smallShop.id);
    for (let index = 0; index < MANY; index += 1) {
      const { id } = await insertProduct({ slug: `pagina-${String(index).padStart(2, '0')}`, categoryId: leaf.id });
      await insertOffer({ productId: id, feedId: bigFeed, priceCents: 1000 + index });
      if (index === 0) await insertOffer({ productId: id, feedId: smallFeed, priceCents: 900 });
    }
  });

  it('gives the same shops on page 1 and on the last page', async () => {
    const first = await getPublicCategoryPage(LEAF, 1, null, 'price-asc');
    const last = await getPublicCategoryPage(LEAF, 2, null, 'price-asc');
    expect(first?.pageCount).toBe(2);
    expect(rowsOf(first)).toEqual([strip('Pequeña', 1, 1, 'top'), strip('Grande', MANY, 0, null)]);
    expect(last?.shops).toEqual(first?.shops);
  });

  it('pages the shown list: one page with the small shop, and its page 2 is not found', async () => {
    const shown = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', null, null, null, null, key(small));
    expect(shown).toMatchObject({ productCount: 1, pageCount: 1, state: 'results' });
    expect(await getPublicCategoryPage(LEAF, 2, null, 'price-asc', null, null, null, null, key(small))).toBeNull();
    const both = await getPublicCategoryPage(LEAF, 2, null, 'price-asc', null, null, null, null, key(big, small));
    expect(both).toMatchObject({ productCount: MANY, pageCount: 2, page: 2 });
  });
});

describe('the attribute no-match wins over the shop no-match (TT-8, AC 42)', () => {
  beforeAll(async () => {
    await resetDatabase();
    const shop = await insertShop({ name: 'Aceites' });
    const feedId = await insertFeed(shop.id);
    const other = await insertShop({ name: 'Otra' });
    const otherFeed = await insertFeed(other.id);
    await insertOilProduct({ slug: 'aceite-uno', brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], prices: [1000], feedId });
    await insertOilProduct({ slug: 'aceite-dos', brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], prices: [1100], feedId: otherFeed });
    otherSlug = other.slug;
  });
  let otherSlug = '';
  const OIL = 'aceite-de-motor';

  it('is no-match for a selection nobody holds, whatever shop is chosen', async () => {
    const page = await getPublicCategoryPage(OIL, 1, null, 'price-asc', null, '15W-40', null, null, key(otherSlug));
    expect(page).toMatchObject({ state: 'no-match', productCount: 0 });
  });

  it('is results with the shop that sells a held product, and shop-no-match only past a non-empty list', async () => {
    const page = await getPublicCategoryPage(OIL, 1, null, 'price-asc', null, '5W-30', null, null, key(otherSlug));
    expect(page).toMatchObject({ state: 'results', productCount: 1 });
    expect(page?.shops.find((shop) => shop.chosen)?.name).toBe('Otra');
  });
});
