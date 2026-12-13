import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import type { offers, products } from '@/db/schema';
import { searchOwnPath } from '@/server/catalogue/own-path';
import { getPublicSearchPage } from '@/server/catalogue/search-page';

import { CAR } from '../support/car';
import { insertFeed, insertFitment, insertOffer, insertProduct, insertShop, vehicleIdBySlug } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { BACKSTOP_MODES, stubLocalFlag, type LocalFlagMode } from '../support/local-flag';

vi.setConfig({ testTimeout: 30_000 });

// S17.8 (ACs 21, 22, guardrail 1): nothing that is not public reaches a chip, a count, a card or an address of a
// search, and an address naming such a brand or shop is answered as if it did not. Each cause has its own shop, which
// sells public product A through a non-public offer, and its own brand, whose only product is not public for that
// cause. The causes of listing-shops-guard.test.ts plus a hidden product. One world per file, read-only cases.

type Cause = {
  name: string;
  offer?: Partial<typeof offers.$inferInsert>;
  product?: Partial<typeof products.$inferInsert>;
  feedApproved?: boolean;
  shopApproved?: boolean;
  collected?: boolean;
};
const CAUSES: Cause[] = [
  { name: 'oculta', offer: { isHidden: true } },
  { name: 'retirada', offer: { isRemoved: true } },
  { name: 'en-revision', offer: { inReview: true } },
  { name: 'feed-sin-aprobar', feedApproved: false },
  { name: 'sin-aprobar', shopApproved: false },
  { name: 'coleccion', collected: true },
  // The product is hidden, not its offer: the shop sells nothing public and A is not one of its products.
  { name: 'producto-oculto', product: { isHidden: true } },
];
const shopSlug = (cause: Cause) => `tienda-${cause.name}`;
const brandSlugOf = (cause: Cause) => `marca-${cause.name}`;
const TERM = 'guardabusca';

let carId = 0;

beforeAll(async () => {
  await resetDatabase();
  carId = await vehicleIdBySlug(CAR.slug);
  const visible = await insertFeed((await insertShop({ slug: 'visible', name: 'Visible' })).id);
  const second = await insertFeed((await insertShop({ slug: 'segunda', name: 'Segunda' })).id);
  const add = async (slug: string, brand: string, over: Cause['product'] = {}) => {
    const product = await insertProduct({ slug, title: `Filtro ${TERM} ${slug}`, brand, brandNormalised: brand.toUpperCase(), ...over });
    await insertFitment(product.id, carId, visible);
    return product.id;
  };
  const a = await add('a', 'Publica');
  await insertOffer({ productId: a, feedId: visible, priceCents: 2000 });
  await insertOffer({ productId: a, feedId: second, priceCents: 3000 });
  const b = await add('b', 'Otra');
  await insertOffer({ productId: b, feedId: visible, priceCents: 2500 });

  for (const cause of CAUSES) {
    const shop = await insertShop({ slug: shopSlug(cause), name: `Tienda ${cause.name}`, isApproved: cause.shopApproved });
    const feedId = await insertFeed(shop.id, { isApproved: cause.feedApproved, sourceType: cause.collected ? 'collected_file' : undefined });
    if (cause.product === undefined) await insertOffer({ productId: a, feedId, priceCents: 100, ...cause.offer });
    const own = await add(`solo-${cause.name}`, `Marca ${cause.name}`, { ...cause.product, ...(cause.collected ? { isCollected: true } : {}) });
    await insertOffer({ productId: own, feedId, priceCents: 100, ...cause.offer });
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(closeDb);

const read = (withCar: boolean, brand: string | null = null, shops: string | null = null) =>
  getPublicSearchPage(TERM, 1, withCar ? carId : null, brand, 'price-asc', shops);

const CASES = (['off', ...BACKSTOP_MODES] as LocalFlagMode[]).flatMap((mode) => [false, true].map((withCar) => [mode, withCar] as const));

describe('the search filters hold public values only (S17.8, guardrail 1)', () => {
  it.each(CASES)('flag %s, car %s: no chip, count, card or address names a non-public brand or shop', async (mode, withCar) => {
    stubLocalFlag(mode);
    const page = await read(withCar);
    if (page?.state !== 'results') throw new Error('expected results');
    expect(page).toMatchObject({ termProductCount: 2, productCount: 2 });
    expect(page.products.map((card) => card.slug)).toEqual(['a', 'b']);
    expect(page.brands).toEqual([
      { slug: 'otra', label: 'Otra', productCount: 1 },
      { slug: 'publica', label: 'Publica', productCount: 1 },
    ]);
    expect(page.shops.map((shop) => [shop.slug, shop.productCount])).toEqual([['visible', 2], ['segunda', 1]]);
    const json = JSON.stringify(page);
    for (const cause of CAUSES) expect(json, cause.name).not.toContain(cause.name);
  });

  it.each(CASES)('flag %s, car %s: an address naming one is the search without it, alone or beside a real choice', async (mode, withCar) => {
    stubLocalFlag(mode);
    const plain = await read(withCar);
    const withReal = await read(withCar, 'publica', 'segunda');
    const withShop = await read(withCar, null, 'segunda');
    if (plain === null || withReal === null) throw new Error('expected a page');
    expect(searchOwnPath(withReal)).toBe(`/buscar?q=${TERM}&marca=publica&tienda=segunda`);
    for (const cause of CAUSES) {
      const brand = brandSlugOf(cause);
      const shop = shopSlug(cause);
      for (const [b, s] of [[brand, null], [null, shop], [brand, shop]] as const) {
        const answered = await read(withCar, b, s);
        expect(answered, `${cause.name}: ${b} ${s}`).toEqual(plain);
        expect(answered === null ? null : searchOwnPath(answered)).toBe(`/buscar?q=${TERM}`);
      }
      expect(await read(withCar, 'publica', `segunda,${shop}`), cause.name).toEqual(withReal);
      expect(await read(withCar, null, `segunda,${shop}`), cause.name).toEqual(withShop);
    }
    // The same answer as for a value that names nothing at all.
    expect(await read(withCar, 'no-existe', 'tampoco')).toEqual(plain);
  });

  it.each(CASES)('flag %s, car %s: a filtered card counts and names public hidden shops only', async (mode, withCar) => {
    stubLocalFlag(mode);
    // A public product whose cheapest offers, at 1,00, are the non-public ones.
    const cardUnder = async (shop: string) => {
      const page = await read(withCar, 'publica', shop);
      if (page?.state !== 'results') throw new Error('expected results');
      expect(page.products).toHaveLength(1);
      return page.products[0];
    };
    expect(await cardUnder('segunda')).toMatchObject({
      lines: [{ shopName: 'Segunda', priceCents: 3000, isBestPrice: false }],
      hiddenShopCount: 1,
      cheapestHidden: { shopName: 'Visible', priceCents: 2000 },
      lowestPriceCents: 2000,
      shopCount: 2,
    });
    expect(await cardUnder('visible')).toMatchObject({
      lines: [{ shopName: 'Visible', priceCents: 2000, isBestPrice: true }],
      hiddenShopCount: 1,
      cheapestHidden: null,
    });
  });

  it.each([false, true])('non-vacuity, car %s: with the flag on beside a loopback origin the collected brand and shop are choices', async (withCar) => {
    stubLocalFlag('on');
    const page = await read(withCar, 'marca-coleccion', 'tienda-coleccion');
    if (page?.state !== 'results') throw new Error('expected results');
    expect(page.products.map((card) => card.slug)).toEqual(['solo-coleccion']);
    expect(page.selectedBrand?.slug).toBe('marca-coleccion');
    expect(searchOwnPath(page)).toBe(`/buscar?q=${TERM}&marca=marca-coleccion&tienda=tienda-coleccion`);
    expect(JSON.stringify(page)).not.toContain('tienda-oculta');
  });
});
