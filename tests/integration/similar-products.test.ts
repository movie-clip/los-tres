import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { offers, products } from '@/db/schema';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { brandSlug } from '@/server/catalogue/category-query';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { getSimilarProducts, SIMILAR_PRODUCTS_LIMIT } from '@/server/catalogue/similar-products';

import { filterTarget, insertOilProduct } from '../support/attributes';
import { fiveTargets } from '../support/categories';
import { insertCollectedFeed, insertFeed, insertListedProduct, insertOffer, insertProduct, insertShop } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { BACKSTOP_MODES, stubLocalFlag, type LocalFlagMode } from '../support/local-flag';
import { unusedPort } from '../support/net';
import { captureQueries } from '../support/query-count';

// S17.3 (US-17.3) ACs 22 to 27, 29 to 31 and 33: the similar-products read, the product page's block. One world per
// describe, built once and read many times (the pattern of category-filters.test.ts): the cases below only read, and
// the excluded products are priced below every visible one, so a leak would take a place in the first four rows and
// be seen. The rows are asserted by slug and by the fields the page needs; the page's own wiring is
// unit/product-page-saving-similar.test.ts, and the reader joins both public sweeps. Kept to a few worlds on
// purpose: integration was at 52 s of its 60 s budget when this file was written.

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDb();
});

const slugsOf = async (slug: string) => (await getSimilarProducts(slug)).map((row) => row.slug);

type Listed = {
  slug: string;
  brand: string | null;
  prices: number[];
  categoryId: number | null;
  /** One shop for every offer of the product (a shared feed), instead of one shop per offer. */
  oneShop?: boolean;
  title?: string;
  extra?: Partial<typeof products.$inferInsert>;
};

/** A product in the fully visible state, brand stored the way the importer stores it (upper case). */
async function listed(o: Listed) {
  const feedId = o.oneShop ? await insertFeed((await insertShop()).id) : undefined;
  return insertListedProduct({
    slug: o.slug,
    prices: o.prices,
    categoryId: o.categoryId,
    brand: o.brand,
    feedId,
    title: o.title,
    extra: { brandNormalised: o.brand === null ? null : o.brand.trim().toUpperCase(), ...o.extra },
  });
}

const setOffer = (offerId: number, set: Partial<typeof offers.$inferInsert>) =>
  getDb().update(offers).set(set).where(eq(offers.id, offerId));

describe('the similar read on a filter category: same brand, by price then id, at most four (AC 22 to 24, 27 to 29)', () => {
  beforeAll(async () => {
    await resetDatabase();
    const oil = (await fiveTargets()).find((target) => target.slug === 'filtros-de-aceite');
    const air = (await fiveTargets()).find((target) => target.slug === 'filtros-de-aire');
    if (!oil || !air) throw new Error('fixed categories missing');
    const F = oil.id;

    // The viewer and its visible neighbours, Bosch: the first four by price are f-700, f-800, f-900-a, f-900-b.
    await listed({ slug: 'viewer-bosch', brand: 'Bosch', prices: [1000], categoryId: F });
    await listed({ slug: 'f-700', brand: 'Bosch', prices: [700], categoryId: F });
    const hiddenCheapest = await listed({ slug: 'f-800', brand: 'Bosch', prices: [100, 800], categoryId: F });
    await setOffer(hiddenCheapest.offerIds[0], { isHidden: true });
    await listed({ slug: 'f-900-a', brand: 'Bosch', prices: [900, 950], categoryId: F, oneShop: true });
    await listed({ slug: 'f-900-b', brand: 'Bosch', prices: [900, 1000], categoryId: F });
    await listed({ slug: 'f-1200', brand: 'Bosch', prices: [1200], categoryId: F });
    await listed({ slug: 'f-1500', brand: 'Bosch', prices: [1500], categoryId: F });

    // Everything below is cheaper than every visible neighbour (100) and must never appear.
    await listed({ slug: 'x-hidden-product', brand: 'Bosch', prices: [100], categoryId: F, extra: { isHidden: true } });
    const removed = await listed({ slug: 'x-removed', brand: 'Bosch', prices: [100], categoryId: F });
    await setOffer(removed.offerIds[0], { isRemoved: true });
    const review = await listed({ slug: 'x-review', brand: 'Bosch', prices: [100], categoryId: F });
    await setOffer(review.offerIds[0], { inReview: true });
    const hiddenOffers = await listed({ slug: 'x-hidden-offers', brand: 'Bosch', prices: [100, 100], categoryId: F });
    for (const id of hiddenOffers.offerIds) await setOffer(id, { isHidden: true });
    const shopOut = await insertProduct({ slug: 'x-shop-unapproved', brand: 'Bosch', brandNormalised: 'BOSCH', categoryId: F });
    await insertOffer({ productId: shopOut.id, feedId: await insertFeed((await insertShop({ isApproved: false })).id), priceCents: 100 });
    const feedOut = await insertProduct({ slug: 'x-feed-unapproved', brand: 'Bosch', brandNormalised: 'BOSCH', categoryId: F });
    await insertOffer({ productId: feedOut.id, feedId: await insertFeed((await insertShop()).id, { isApproved: false }), priceCents: 100 });
    await listed({ slug: 'x-unmapped', brand: 'Bosch', prices: [100], categoryId: null });
    await listed({ slug: 'x-other-category', brand: 'Bosch', prices: [100], categoryId: air.id });
    await listed({ slug: 'x-other-brand', brand: 'Mann', prices: [100], categoryId: F });
    await listed({ slug: 'x-no-brand', brand: null, prices: [100], categoryId: F });

    // The cases of fewer rows, of fields and of a viewer with nothing to match.
    await listed({ slug: 'pareja-viewer', brand: 'Pareja', prices: [500], categoryId: F });
    await listed({ slug: 'pareja-padded', brand: 'Pareja', prices: [600], categoryId: F, extra: { brand: '  Pareja  ', partNumber: '   ' } });
    await listed({ slug: 'pareja-ref', brand: 'Pareja', prices: [700], categoryId: F, extra: { partNumber: 'PR-1' } });
    await listed({ slug: 'solo-viewer', brand: 'Solo', prices: [500], categoryId: F });
    await listed({ slug: 'no-brand-viewer', brand: null, prices: [500], categoryId: F });
    await listed({ slug: 'no-brand-neighbour', brand: null, prices: [400], categoryId: F });

    // A demo product sits in a block as it does on a category page (AC 31).
    await listed({ slug: 'demo-viewer', brand: 'Demostra', prices: [500], categoryId: F });
    const demoFeed = await insertFeed((await insertShop()).id, { isDemo: true });
    const demo = await insertProduct({ slug: 'demo-neighbour', brand: 'Demostra', brandNormalised: 'DEMOSTRA', categoryId: F });
    await insertOffer({ productId: demo.id, feedId: demoFeed, priceCents: 300 });
  });

  it('lists the same brand by lowest visible price, then product id, and stops at four: the fifth and sixth are left out (AC 23, 24, 27)', async () => {
    const rows = await getSimilarProducts('viewer-bosch');
    expect(rows.map((row) => row.slug)).toEqual(['f-700', 'f-800', 'f-900-a', 'f-900-b']);
    expect(rows).toHaveLength(SIMILAR_PRODUCTS_LIMIT);
    // The two at 900 tie on price, so the one stored first comes first.
    expect(rows[2].lowestPriceCents).toBe(rows[3].lowestPriceCents);
  });

  it('never lists the viewed product, wherever it would rank (AC 22)', async () => {
    expect(await slugsOf('f-700')).not.toContain('f-700');
    expect(await slugsOf('f-1500')).not.toContain('f-1500');
    // From the dearest of the brand, the viewer of the first case is among the cheapest four.
    expect(await slugsOf('f-1500')).toEqual(['f-700', 'f-800', 'f-900-a', 'f-900-b']);
  });

  it('leaves out what the public cannot see and what is not similar: hidden, removed, in review, unapproved, unmapped, other category, other brand, no brand (AC 22, 23, 29)', async () => {
    const all = await slugsOf('f-1500');
    for (const excluded of [
      'x-hidden-product',
      'x-removed',
      'x-review',
      'x-hidden-offers',
      'x-shop-unapproved',
      'x-feed-unapproved',
      'x-unmapped',
      'x-other-category',
      'x-other-brand',
      'x-no-brand',
    ]) {
      expect(all, excluded).not.toContain(excluded);
    }
    // They are all cheaper than the visible ones, so a leak would have taken the first places.
    expect(all[0]).toBe('f-700');
  });

  it('prices a row from its visible offers only and counts offers and shops apart: hidden cheapest, two offers of one shop, two shops (AC 16, 29)', async () => {
    const rows = await getSimilarProducts('viewer-bosch');
    const byslug = Object.fromEntries(rows.map((row) => [row.slug, row]));
    // The 1,00 euro offer of f-800 is hidden, so its row reads the next price and one offer.
    expect(byslug['f-800']).toMatchObject({ lowestPriceCents: 800, offerCount: 1, shopCount: 1 });
    // "Desde" counts offers; the chip counts distinct shops: two offers of one shop are one shop.
    expect(byslug['f-900-a']).toMatchObject({ lowestPriceCents: 900, offerCount: 2, shopCount: 1 });
    expect(byslug['f-900-b']).toMatchObject({ lowestPriceCents: 900, offerCount: 2, shopCount: 2 });
    for (const row of rows) {
      expect(Number.isInteger(row.lowestPriceCents)).toBe(true);
      expect(row.shopCount).toBeLessThanOrEqual(row.offerCount);
    }
  });

  it('keeps the category page counting offers while the block and the page count shops: the divergence of D-2 (AC 16, 17)', async () => {
    const category = await getPublicCategoryPage('filtros-de-aceite', 1, brandSlug('BOSCH'), 'price-asc');
    const card = category?.products.find((candidate) => candidate.slug === 'f-900-a');
    expect(card).toMatchObject({ offerCount: 2, lowestPriceCents: 900 });
    expect((await getPublicProductBySlug('f-900-a'))?.shopCount).toBe(1);
    expect((await getSimilarProducts('viewer-bosch')).find((row) => row.slug === 'f-900-a')?.shopCount).toBe(1);
  });

  it('gives each row its own category, its trimmed brand and part number as null when blank, and no oil data off the oil category (AC 19, 20)', async () => {
    const rows = await getSimilarProducts('pareja-viewer');
    expect(rows.map((row) => row.slug)).toEqual(['pareja-padded', 'pareja-ref']);
    const [padded, ref] = rows;
    expect(padded).toMatchObject({ brand: 'Pareja', partNumber: null, title: 'Producto pareja-padded' });
    expect(ref).toMatchObject({ brand: 'Pareja', partNumber: 'PR-1' });
    for (const row of rows) {
      expect(row.categorySlug).toBe('filtros-de-aceite');
      expect(row.oil).toBeNull();
    }
    // The row is the fields the page needs and not a database row: no id, no flag, no offer url.
    expect(Object.keys(padded).sort()).toEqual(
      ['brand', 'categorySlug', 'lowestPriceCents', 'offerCount', 'oil', 'partNumber', 'shopCount', 'slug', 'title'].sort(),
    );
  });

  it('shows fewer rows when fewer exist and pads nothing: two neighbours give two rows (AC 27)', async () => {
    expect(await slugsOf('pareja-viewer')).toHaveLength(2);
    // Seen from the third, the other two come by price, the viewer of the first case included.
    expect(await slugsOf('pareja-ref')).toEqual(['pareja-viewer', 'pareja-padded']);
  });

  it('gives no row at all for a viewer with nobody to match, with no brand, unknown, malformed, hidden or not public (AC 23, 28)', async () => {
    expect(await slugsOf('solo-viewer')).toEqual([]);
    // A product with no brand has no similar product, even beside another product with no brand (the null never matches).
    expect(await slugsOf('no-brand-viewer')).toEqual([]);
    expect(await slugsOf('no-existe')).toEqual([]);
    for (const malformed of ['', 'Bad_Slug', 'UPPER', 'a b', "x'; --", 'a'.repeat(121)]) expect(await slugsOf(malformed), malformed).toEqual([]);
    for (const notPublic of ['x-hidden-product', 'x-unmapped', 'x-shop-unapproved', 'x-feed-unapproved', 'x-hidden-offers', 'x-removed']) {
      expect(await slugsOf(notPublic), notPublic).toEqual([]);
    }
  });

  it('lists a demo product in a block as the category page lists it (AC 31)', async () => {
    const rows = await getSimilarProducts('demo-viewer');
    expect(rows.map((row) => row.slug)).toEqual(['demo-neighbour']);
    expect((await getPublicCategoryPage('filtros-de-aceite', 1, brandSlug('DEMOSTRA'), 'price-asc'))?.products.map((card) => card.slug)).toContain('demo-neighbour');
  });

  it('runs two statements however many rows come back, one when there is nothing to match, and none for a malformed slug (AC 33)', async () => {
    const count = async (slug: string) => (await captureQueries(() => getSimilarProducts(slug))).queries.length;
    expect(await count('viewer-bosch')).toBe(2); // four rows
    expect(await count('pareja-ref')).toBe(2); // two rows
    expect(await count('demo-viewer')).toBe(2); // one row
    expect(await count('solo-viewer')).toBe(2); // no row: the seed has a brand, the candidates are empty
    expect(await count('no-brand-viewer')).toBe(1); // no key to match: the seed only
    expect(await count('no-existe')).toBe(1); // the seed only
    expect(await count('x-hidden-product')).toBe(1);
    expect(await count('Bad_Slug')).toBe(0);
  });

  it('answers an empty block and one fixed log line when the read fails, naming no slug (AC 28)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const port = await unusedPort();
    await closeDb();
    vi.stubEnv('DATABASE_URL', `postgres://nobody:pw@127.0.0.1:${port}/nothing`);

    await expect(getSimilarProducts('viewer-bosch')).resolves.toEqual([]);
    // A malformed slug never reached the database, so it logs nothing.
    await expect(getSimilarProducts('Bad_Slug')).resolves.toEqual([]);

    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(line).toMatch(/^similar: failed \([A-Za-z0-9_]+\)$/);
    expect(line).not.toMatch(/viewer-bosch|nobody|127\.0\.0\.1|postgres/);
    expect(log.mock.calls[0]).toHaveLength(1);

    vi.unstubAllEnvs();
    await closeDb();
    // The pool is back on the test database and the data is untouched.
    expect(await slugsOf('viewer-bosch')).toHaveLength(4);
  });
});

describe('the similar read on engine oil: brand and viscosity in three tiers (AC 25, 26, 20)', () => {
  beforeAll(async () => {
    await resetDatabase();
    const filter = await filterTarget();
    const oil = (o: Parameters<typeof insertOilProduct>[0]) => insertOilProduct(o);

    // Viewing V, a Castrol 5W-30 of 4 L: tier 1 o1; tier 2 t2b then t2a; tier 3 t3a then t3b.
    await oil({ slug: 'oil-v', brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], prices: [3000] });
    await oil({ slug: 'oil-o1', brand: 'Castrol', viscosity: '5W-30', volumeMl: 1000, acea: ['A3/B4'], prices: [1000] });
    await oil({ slug: 'oil-t2a', brand: 'Mobil', viscosity: '5W-30', volumeMl: 5000, prices: [2500] });
    await oil({ slug: 'oil-t2b', brand: null, viscosity: '5W-30', prices: [2000] });
    await oil({ slug: 'oil-t3a', brand: 'Castrol', viscosity: '5W-40', prices: [1500] });
    await oil({ slug: 'oil-t3b', brand: 'Castrol', viscosity: null, prices: [1800] });
    // Not similar, and priced below every row that is: another brand and another viscosity, neither, a hidden one,
    // and a Castrol 5W-30 that sits in a filter category.
    await oil({ slug: 'oil-x1', brand: 'Mobil', viscosity: '5W-40', prices: [100] });
    await oil({ slug: 'oil-x2', brand: null, viscosity: null, prices: [100] });
    await oil({ slug: 'oil-x3', brand: 'Castrol', viscosity: '5W-30', prices: [100], isHidden: true });
    await oil({ slug: 'oil-x4', brand: 'Castrol', viscosity: '5W-30', prices: [100], categoryId: filter.id });
  });

  it('orders by tier first: same brand and viscosity, then same viscosity of another or no brand, then same brand; price inside a tier (AC 25)', async () => {
    // Tier 3 holds oil-t3a (1500) and oil-t3b (1800); only the first fits the fourth place.
    expect(await slugsOf('oil-v')).toEqual(['oil-o1', 'oil-t2b', 'oil-t2a', 'oil-t3a']);
  });

  it('counts a candidate with no brand and the same viscosity as another brand, tier two, and never as the same brand (A-2)', async () => {
    const rows = await slugsOf('oil-v');
    expect(rows.indexOf('oil-t2b')).toBeGreaterThan(rows.indexOf('oil-o1'));
    expect(rows.indexOf('oil-t2b')).toBeLessThan(rows.indexOf('oil-t3a'));
  });

  it('gives a viewer with no stored viscosity its same-brand products only, by price (A-2)', async () => {
    // Castrol, no viscosity: oil-o1 1000, oil-t3a 1500, oil-v 3000. No Mobil, and the hidden and the filter one stay out.
    expect(await slugsOf('oil-t3b')).toEqual(['oil-o1', 'oil-t3a', 'oil-v']);
  });

  it('gives a viewer with no brand its same-viscosity products only, by price, and nothing of another viscosity (A-2)', async () => {
    expect(await slugsOf('oil-t2b')).toEqual(['oil-o1', 'oil-t2a', 'oil-v']);
  });

  it('gives no row to an oil with neither a brand nor a viscosity, and never leaves the category (A-2, AC 22, 26)', async () => {
    expect(await slugsOf('oil-x2')).toEqual([]);
    // The Castrol 5W-30 of a filter category is not in the oil block, and the oil is not in that filter's block.
    expect(await slugsOf('oil-v')).not.toContain('oil-x4');
    expect(await slugsOf('oil-x4')).toEqual([]);
  });

  it('carries the S17.2 data of each row, from the row\'s own lowest visible price: tags and the per-litre figure, none when no volume is stored (AC 20)', async () => {
    const [o1, t2b, t2a] = await getSimilarProducts('oil-v');
    expect(o1.categorySlug).toBe('aceite-de-motor');
    expect(o1.oil).toEqual({ viscosity: '5W-30', volumeMl: 1000, acea: ['A3/B4'], pricePerLitreCents: 1000, isBestPerLitre: false });
    expect(t2b.oil).toMatchObject({ viscosity: '5W-30', volumeMl: null, acea: null, pricePerLitreCents: null });
    expect(t2a.oil).toMatchObject({ volumeMl: 5000, pricePerLitreCents: 500 });
    expect(t2b.brand).toBeNull();
  });
});

describe('the similar read and the local flag: collected rows follow the category page (AC 30)', () => {
  beforeAll(async () => {
    await resetDatabase();
    const F = (await filterTarget()).id;
    await listed({ slug: 'col-viewer', brand: 'Colecta', prices: [1000], categoryId: F });

    // A hand-written product with one offer of its own (12,00) and a cheaper collected offer (6,00).
    const hand = await listed({ slug: 'col-hand', brand: 'Colecta', prices: [1200], categoryId: F });
    const collected = await insertCollectedFeed();
    await insertOffer({ productId: hand.id, feedId: collected.feedId, priceCents: 600 });

    // A marked product, made from a collected row, with one collected offer (3,00).
    const marked = await insertProduct({ slug: 'col-marked', brand: 'Colecta', brandNormalised: 'COLECTA', categoryId: F, isCollected: true });
    await insertOffer({ productId: marked.id, feedId: collected.feedId, priceCents: 300 });
  });

  it('flag off, and on beside a non-loopback origin in every form, shows no marked product and prices the hand-written one from its own offer', async () => {
    for (const mode of ['off', ...BACKSTOP_MODES] as LocalFlagMode[]) {
      stubLocalFlag(mode);
      const rows = await getSimilarProducts('col-viewer');
      expect(rows.map((row) => row.slug), mode).toEqual(['col-hand']);
      expect(rows[0], mode).toMatchObject({ lowestPriceCents: 1200, offerCount: 1, shopCount: 1 });
      // The marked product has no page and so no block of its own.
      expect(await slugsOf('col-marked'), mode).toEqual([]);
    }
  });

  it('flag on beside a loopback origin shows the marked product and the collected offer, as a category page does', async () => {
    stubLocalFlag('on');
    const rows = await getSimilarProducts('col-viewer');
    expect(rows.map((row) => row.slug)).toEqual(['col-marked', 'col-hand']);
    expect(rows[0]).toMatchObject({ lowestPriceCents: 300, offerCount: 1, shopCount: 1 });
    expect(rows[1]).toMatchObject({ lowestPriceCents: 600, offerCount: 2, shopCount: 2 });
    // The category page lists the same set, in the same flag state.
    const category = await getPublicCategoryPage('filtros-de-aceite', 1, brandSlug('COLECTA'), 'price-asc');
    expect(category?.products.map((card) => card.slug).sort()).toEqual(['col-hand', 'col-marked', 'col-viewer']);
  });
});
