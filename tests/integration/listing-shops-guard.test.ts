import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import type { offers } from '@/db/schema';
import { getPublicCategoryPage, type CategoryProductCard } from '@/server/catalogue/category-page';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { buildCardShopsView } from '@/server/catalogue/shop-lines';

import { CAR } from '../support/car';
import {
  insertCategory,
  insertFeed,
  insertFitment,
  insertOffer,
  insertProduct,
  insertShop,
  vehicleIdBySlug,
} from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { BACKSTOP_MODES, stubLocalFlag, type LocalFlagMode } from '../support/local-flag';

vi.setConfig({ testTimeout: 30_000 });

// S19.6 T19.6.2 (TT-1; AC 34, 37, guardrail 1): a listing card's lines, counts, saving, lowest price, per-litre
// figure and "Mejor €/L" are made from the public offers only. Each non-public offer below is the cheapest of
// product A, from its own named shop: had one reached the card, its lines, lowest price, saving, per-litre figure
// and the "Mejor €/L" decision (which B holds only while A's leaked figure stays out) would all move. Modelled on
// product-shops-guard.test.ts; one world per file, read-only cases.

/** Each way an offer is not public, with the shop name that would show if it leaked. */
const CAUSES = [
  { name: 'hidden', shop: 'Tienda Oculta', offer: { isHidden: true } },
  { name: 'removed', shop: 'Tienda Retirada', offer: { isRemoved: true } },
  { name: 'in review', shop: 'Tienda En Revision', offer: { inReview: true } },
  { name: 'from an unapproved feed', shop: 'Tienda Feed Sin Aprobar', feedApproved: false },
  { name: 'from an unapproved shop', shop: 'Tienda Sin Aprobar', shopApproved: false },
  { name: 'collected', shop: 'Tienda Coleccion', collected: true },
] as const satisfies readonly {
  name: string;
  shop: string;
  offer?: Partial<typeof offers.$inferInsert>;
  feedApproved?: boolean;
  shopApproved?: boolean;
  collected?: boolean;
}[];

const NON_PUBLIC_SHOPS: string[] = CAUSES.map((cause) => cause.shop);
const TERM = 'guardalistado';
const GROUP = 'grupo-guarda-listado';
const LEAF = 'aceites-guarda-listado';
const A = 'aceite-guarda-a';
const B = 'aceite-guarda-b';

let visibleIds: number[] = [];
let carId = 0;
/** shops.slug by shop name, as insertShop made them. */
const slugOf: Record<string, string> = {};

beforeAll(async () => {
  await resetDatabase();
  carId = await vehicleIdBySlug(CAR.slug);
  const group = await insertCategory({ slug: GROUP, name: 'Grupo guarda listado' });
  const leaf = await insertCategory({ slug: LEAF, name: 'Aceites guarda listado', parentId: group.id, filterSet: 'engine_oil' });

  // A: two visible shops at 20,00 and 30,00 € for 1 L (2.000 c/L), plus every cause at 1,00 € (100 c/L).
  const a = await insertProduct({ slug: A, title: `Aceite ${TERM} A`, categoryId: leaf.id, attrVolumeMl: 1000, brand: 'Marca A', brandNormalised: 'MARCA A', attrViscosity: '5W-30' });
  const shopA = await insertShop({ name: 'Tienda Visible A' });
  const feedA = await insertFeed(shopA.id);
  const shopB = await insertShop({ name: 'Tienda Visible B' });
  const feedB = await insertFeed(shopB.id);
  slugOf[shopA.name] = shopA.slug;
  slugOf[shopB.name] = shopB.slug;
  visibleIds = [
    await insertOffer({ productId: a.id, feedId: feedA, priceCents: 2000 }),
    await insertOffer({ productId: a.id, feedId: feedB, priceCents: 3000 }),
  ];
  for (const cause of CAUSES) {
    const shop = await insertShop({ name: cause.shop, isApproved: 'shopApproved' in cause ? cause.shopApproved : undefined });
    slugOf[cause.shop] = shop.slug;
    const feedId = await insertFeed(shop.id, {
      isApproved: 'feedApproved' in cause ? cause.feedApproved : undefined,
      sourceType: 'collected' in cause ? 'collected_file' : undefined,
    });
    await insertOffer({ productId: a.id, feedId, priceCents: 100, ...('offer' in cause ? cause.offer : {}) });
  }

  // B: 15,00 € for 1 L (1.500 c/L): below A's visible figure, above the figure A's leaked offer would give.
  const b = await insertProduct({ slug: B, title: `Aceite ${TERM} B`, categoryId: leaf.id, attrVolumeMl: 1000, brand: 'Marca B', brandNormalised: 'MARCA B', attrViscosity: '10W-40' });
  await insertOffer({ productId: b.id, feedId: feedA, priceCents: 1500 });

  // Both fit the car, so the car keeps both listed.
  await insertFitment(a.id, carId, feedA);
  await insertFitment(b.id, carId, feedA);
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

type Where = 'leaf' | 'group' | 'search';
const WHERE: Where[] = ['leaf', 'group', 'search'];

async function cards(where: Where, withCar: boolean): Promise<CategoryProductCard[]> {
  const vehicleId = withCar ? carId : null;
  if (where === 'search') {
    const page = await getPublicSearchPage(TERM, 1, vehicleId);
    if (page?.state !== 'results') throw new Error(`search for ${TERM} has no results`);
    return page.products;
  }
  const page = await getPublicCategoryPage(where === 'leaf' ? LEAF : GROUP, 1, null, 'price-asc', vehicleId);
  if (page === null) throw new Error(`${where} has no page`);
  return page.products;
}

function cardOf(list: CategoryProductCard[], slug: string): CategoryProductCard {
  const card = list.find((entry) => entry.slug === slug);
  if (card === undefined) throw new Error(`${slug} is not listed`);
  return card;
}

const CASES = (['off', ...BACKSTOP_MODES] as LocalFlagMode[]).flatMap((mode) =>
  WHERE.flatMap((where) => [false, true].map((withCar) => [mode, where, withCar] as const)),
);

describe('a listing card holds public offers only (TT-1, AC 34, 37, guardrail 1)', () => {
  it.each(CASES)('flag %s, %s, car %s: lines, counts, saving, lowest price, per-litre and "Mejor €/L" are the visible ones', async (mode, where, withCar) => {
    stubLocalFlag(mode);
    const list = await cards(where, withCar);
    const a = cardOf(list, A);
    const b = cardOf(list, B);

    expect(a.lines).toEqual([
      { offerId: visibleIds[0], shopName: 'Tienda Visible A', priceCents: 2000, isBestPrice: true },
      { offerId: visibleIds[1], shopName: 'Tienda Visible B', priceCents: 3000, isBestPrice: false },
    ]);
    expect(a.offerCount).toBe(2);
    expect(a.shopCount).toBe(2);
    expect(a.savingCents).toBe(1000);
    expect(a.lowestPriceCents).toBe(2000);
    expect(a.lines[0].priceCents).toBe(2000);
    expect(a.oil?.pricePerLitreCents).toBe(2000);
    expect(b.oil?.pricePerLitreCents).toBe(1500);
    expect(a.oil?.isBestPerLitre).toBe(false);
    expect(b.oil?.isBestPerLitre).toBe(where !== 'search');

    const json = JSON.stringify({ list, views: list.map((card) => buildCardShopsView(card)) });
    for (const shop of NON_PUBLIC_SHOPS) expect(json, shop).not.toContain(shop);
  });

  it.each(WHERE)('non-vacuity: with the flag on beside a loopback origin the collected offer is a line of A on %s', async (where) => {
    stubLocalFlag('on');
    const a = cardOf(await cards(where, false), A);
    expect(a.lines.map((line) => line.shopName)).toContain('Tienda Coleccion');
    expect(a.lowestPriceCents).toBe(100);
    expect(a.lines.map((line) => line.shopName)).not.toContain('Tienda Oculta');
  });
});

// S19.12 TT-1 (AC 44, guardrail 1): the shop strip and the Tienda chips (`shops`) count public offers only. Each
// cause shop's only offer is the cheapest of A: had one leaked, it would be a strip shop, cheapest for A, and Tienda
// Visible A would lose its count. An address naming a cause shop is ignored (AC 3): the page equals the page without
// it, so nothing tells a non-public shop from a value that names no shop.
type Listing = 'leaf' | 'group';
const SHOP_CASES = (['off', ...BACKSTOP_MODES] as LocalFlagMode[]).flatMap((mode) =>
  (['leaf', 'group'] as Listing[]).flatMap((where) => [false, true].map((withCar) => [mode, where, withCar] as const)),
);

describe('the shop strip counts public offers only (S19.12 TT-1, AC 44, guardrail 1)', () => {
  const read = (where: Listing, withCar: boolean, shops: string | null = null) =>
    getPublicCategoryPage(where === 'leaf' ? LEAF : GROUP, 1, null, 'price-asc', withCar ? carId : null, null, null, null, shops);

  it.each(SHOP_CASES)('flag %s, %s, car %s: only the visible shops, with the visible counts', async (mode, where, withCar) => {
    stubLocalFlag(mode);
    const page = await read(where, withCar);
    expect(page?.shops).toEqual([
      { slug: slugOf['Tienda Visible A'], name: 'Tienda Visible A', productCount: 2, cheapestCount: 1, cheapestTag: 'top', chosen: false },
      { slug: slugOf['Tienda Visible B'], name: 'Tienda Visible B', productCount: 1, cheapestCount: 0, cheapestTag: null, chosen: false },
    ]);
    const json = JSON.stringify(page?.shops);
    for (const shop of NON_PUBLIC_SHOPS) {
      expect(json, shop).not.toContain(shop);
      expect(json, shop).not.toContain(slugOf[shop]);
    }
  });

  it.each(SHOP_CASES)('flag %s, %s, car %s: an address naming a non-public shop is the page without it (AC 3)', async (mode, where, withCar) => {
    stubLocalFlag(mode);
    const plain = await read(where, withCar);
    for (const shop of NON_PUBLIC_SHOPS) expect(await read(where, withCar, slugOf[shop]), shop).toEqual(plain);
  });

  it.each(['leaf', 'group'] as Listing[])('non-vacuity: with the flag on beside a loopback origin the collected shop is a strip shop, cheapest for A, on %s', async (where) => {
    stubLocalFlag('on');
    const page = await read(where, false);
    expect(page?.shops.map((shop) => [shop.name, shop.productCount, shop.cheapestCount, shop.cheapestTag])).toEqual([
      ['Tienda Coleccion', 1, 1, 'top'],
      ['Tienda Visible A', 2, 0, null],
      ['Tienda Visible B', 1, 0, null],
    ]);
    const chosen = await read(where, false, slugOf['Tienda Coleccion']);
    expect(chosen?.shops.find((shop) => shop.chosen)?.name).toBe('Tienda Coleccion');
  });
});

// S19.12 TT-12 (AC 44, guardrail 1): a filtered card counts public offers only. With Tienda Visible B chosen, A's
// hidden part is Tienda Visible A alone: no cause offer is a hidden shop, the cheapest hidden or a price of the
// saving; B, sold by Visible A only, is not listed.
describe('a filtered card holds public offers only (S19.12 TT-12, AC 44, guardrail 1)', () => {
  it.each(SHOP_CASES)('flag %s, %s, car %s: hidden count, cheapest hidden and saving are the visible ones', async (mode, where, withCar) => {
    stubLocalFlag(mode);
    const page = await getPublicCategoryPage(where === 'leaf' ? LEAF : GROUP, 1, null, 'price-asc', withCar ? carId : null, null, null, null, slugOf['Tienda Visible B']);
    expect(page?.products.map((card) => card.slug)).toEqual([A]);
    const a = cardOf(page?.products ?? [], A);
    expect(a.lines).toEqual([{ offerId: visibleIds[1], shopName: 'Tienda Visible B', priceCents: 3000, isBestPrice: false }]);
    expect(a).toMatchObject({
      lowestPriceCents: 2000,
      offerCount: 2,
      shopCount: 2,
      savingCents: null,
      hiddenShopCount: 1,
      cheapestHidden: { shopName: 'Tienda Visible A', priceCents: 2000 },
      samePrice: false,
    });
    const json = JSON.stringify({ products: page?.products, views: page?.products.map((card) => buildCardShopsView(card)) });
    for (const shop of NON_PUBLIC_SHOPS) expect(json, shop).not.toContain(shop);
  });

  it('non-vacuity: with the flag on beside a loopback origin the collected offer is the cheapest hidden', async () => {
    stubLocalFlag('on');
    const page = await getPublicCategoryPage(LEAF, 1, null, 'price-asc', null, null, null, null, slugOf['Tienda Visible B']);
    expect(cardOf(page?.products ?? [], A)).toMatchObject({ hiddenShopCount: 2, cheapestHidden: { shopName: 'Tienda Coleccion', priceCents: 100 } });
  });
});

// S19.7 test target 2 (AC 38, 50, guardrail 1): the compare facts of a card name a public offer only. Each cause
// offer is A's cheapest: had one leaked, it would be compare.lowestOffer and move lowestPriceCents and shopCount.
// With Tienda Visible B chosen, the record still holds A's real lowest public offer, Tienda Visible A's.
describe('the compare facts hold public offers only (S19.7 test target 2, guardrail 1)', () => {
  const read = async (where: Listing, withCar: boolean, shops: string | null = null) => {
    const page = await getPublicCategoryPage(where === 'leaf' ? LEAF : GROUP, 1, null, 'price-asc', withCar ? carId : null, null, null, null, shops);
    if (page === null) throw new Error(`${where} has no page`);
    return page.products;
  };
  const SHOWN = [null, 'Tienda Visible B'] as const;
  const COMPARE_CASES = SHOP_CASES.flatMap((entry) => SHOWN.map((shop) => [...entry, shop] as const));

  it.each(COMPARE_CASES)('flag %s, %s, car %s, shop %s: lowestOffer is Tienda Visible A\'s offer, the figures the visible ones', async (mode, where, withCar, shop) => {
    stubLocalFlag(mode);
    const list = await read(where, withCar, shop === null ? null : slugOf[shop]);
    const a = list.find((card) => card.slug === A);
    if (a === undefined) throw new Error('A is not listed');
    expect(a.compare.lowestOffer).toEqual({ offerId: visibleIds[0], shopName: 'Tienda Visible A' });
    expect(a).toMatchObject({ lowestPriceCents: 2000, shopCount: 2 });
    const json = JSON.stringify(list.map((card) => card.compare));
    for (const cause of NON_PUBLIC_SHOPS) expect(json, cause).not.toContain(cause);
  });

  it('non-vacuity: with the flag on beside a loopback origin the collected offer is the lowest, filter or not', async () => {
    stubLocalFlag('on');
    for (const shop of [null, slugOf['Tienda Visible B']]) {
      const a = (await read('leaf', false, shop)).find((card) => card.slug === A);
      expect(a?.compare.lowestOffer.shopName).toBe('Tienda Coleccion');
    }
  });
});

// S17.7 test target 9 (AC 64, guardrails 1 and 2): the price range reads public offers only. Each cause offer costs
// 1,00 €: had one been read, A would be listed and counted up to 5,00 €, would leave the range 10 to 25 €, and the
// hint would start at 1,00 €. An address naming a cause shop tests no price of it: the page is the one without it.
describe('the price range reads public offers only (S17.7, AC 64, guardrail 1)', () => {
  const read = (where: Listing, withCar: boolean, from: number | null, to: number | null, shops: string | null = null, brand: string | null = null) =>
    getPublicCategoryPage(where === 'leaf' ? LEAF : GROUP, 1, brand, 'price-asc', withCar ? carId : null, null, null, null, shops, from, to);
  const brandsOf = (page: Awaited<ReturnType<typeof read>>) => page?.brands.map((brand) => [brand.slug, brand.productCount]);

  it.each(SHOP_CASES)('flag %s, %s, car %s: no cause lists, counts, tags or sets a figure of the hint', async (mode, where, withCar) => {
    stubLocalFlag(mode);
    // Where only the causes have a price: nothing.
    const below = await read(where, withCar, null, 500);
    expect(below).toMatchObject({
      state: withCar ? 'no-match' : 'price-no-match',
      productCount: 0,
      products: [],
      shops: [],
      priceBounds: { minCents: 1500, maxCents: 2000 },
      fit: withCar ? { fitsCount: 0, unknownCount: 0, leftOutCount: 0 } : null,
    });
    expect(brandsOf(below)).toEqual([['marca-a', 0], ['marca-b', 0]]);
    expect(below?.withoutVolumeCount).toBe(where === 'leaf' ? 0 : null);
    expect(below?.attributeFilter?.groups.flatMap((group) => group.options) ?? []).toEqual([]);

    // Around the visible prices: both, each by its visible lowest price.
    const around = await read(where, withCar, 1000, 2500);
    expect(around?.products.map((card) => [card.slug, card.lowestPriceCents])).toEqual([[B, 1500], [A, 2000]]);
    expect(around?.shops.map((shop) => [shop.name, shop.productCount, shop.cheapestCount, shop.cheapestTag])).toEqual([['Tienda Visible A', 2, 1, 'top']]);
    expect(brandsOf(around)).toEqual([['marca-a', 1], ['marca-b', 1]]);
    // The hint's other source, read when a brand narrows the list.
    expect((await read(where, withCar, 1000, 2500, null, 'marca-a'))?.priceBounds).toEqual({ minCents: 1500, maxCents: 2000 });

    // Every cause shop in one address: one of them taken as valid would test its price and change the page.
    const causeShops = NON_PUBLIC_SHOPS.map((shop) => slugOf[shop]).sort().join(',');
    expect(await read(where, withCar, null, 500, causeShops)).toEqual(below);
    expect(await read(where, withCar, 1000, 2500, causeShops)).toEqual(around);
  });

  it.each(['leaf', 'group'] as Listing[])('non-vacuity: with the flag on beside a loopback origin the collected offer lists A up to 5,00 € on %s', async (where) => {
    stubLocalFlag('on');
    for (const shop of [null, slugOf['Tienda Coleccion']]) {
      const page = await read(where, false, null, 500, shop);
      expect(page).toMatchObject({ state: 'results', productCount: 1, priceBounds: { minCents: 100, maxCents: 1500 } });
      expect(page?.products.map((card) => card.slug)).toEqual([A]);
      expect(page?.shops.map((entry) => entry.name)).toEqual(['Tienda Coleccion']);
      expect(brandsOf(page)).toEqual([['marca-a', 1], ['marca-b', 0]]);
    }
  });
});
