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

beforeAll(async () => {
  await resetDatabase();
  carId = await vehicleIdBySlug(CAR.slug);
  const group = await insertCategory({ slug: GROUP, name: 'Grupo guarda listado' });
  const leaf = await insertCategory({ slug: LEAF, name: 'Aceites guarda listado', parentId: group.id, filterSet: 'engine_oil' });

  // A: two visible shops at 20,00 and 30,00 € for 1 L (2.000 c/L), plus every cause at 1,00 € (100 c/L).
  const a = await insertProduct({ slug: A, title: `Aceite ${TERM} A`, categoryId: leaf.id, attrVolumeMl: 1000 });
  const shopA = await insertShop({ name: 'Tienda Visible A' });
  const feedA = await insertFeed(shopA.id);
  const shopB = await insertShop({ name: 'Tienda Visible B' });
  const feedB = await insertFeed(shopB.id);
  visibleIds = [
    await insertOffer({ productId: a.id, feedId: feedA, priceCents: 2000 }),
    await insertOffer({ productId: a.id, feedId: feedB, priceCents: 3000 }),
  ];
  for (const cause of CAUSES) {
    const shop = await insertShop({ name: cause.shop, isApproved: 'shopApproved' in cause ? cause.shopApproved : undefined });
    const feedId = await insertFeed(shop.id, {
      isApproved: 'feedApproved' in cause ? cause.feedApproved : undefined,
      sourceType: 'collected' in cause ? 'collected_file' : undefined,
    });
    await insertOffer({ productId: a.id, feedId, priceCents: 100, ...('offer' in cause ? cause.offer : {}) });
  }

  // B: 15,00 € for 1 L (1.500 c/L): below A's visible figure, above the figure A's leaked offer would give.
  const b = await insertProduct({ slug: B, title: `Aceite ${TERM} B`, categoryId: leaf.id, attrVolumeMl: 1000 });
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
