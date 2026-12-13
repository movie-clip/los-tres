import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import type { FilterSet } from '@/db/filter-sets';
import { getPublicCategoryPage, type CategoryPageCard, type PublicCategoryPage } from '@/server/catalogue/category-page';
import type { CategorySort } from '@/server/catalogue/category-query';
import { buildCardShopsView } from '@/server/catalogue/shop-lines';

import { CAR, OTHER_MAKE } from '../support/car';
import { insertCategory, insertFeed, insertFitment, insertOffer, insertProduct, insertShop, vehicleIdBySlug } from '../support/catalogue';
import { resetDatabase } from '../support/db';

vi.setConfig({ testTimeout: 30_000 });

// S17.7 test targets 5 to 8: the price range through the category reader. One world per describe, built in beforeAll,
// read-only cases. Every expected figure is worked out by hand from the world written here; the first one is the
// story's § Worked example, kept in four listings: a leaf with the engine-oil filters and one without, and the group
// of each, because the two kinds of leaf count their list in different statements.

afterAll(async () => {
  await closeDb();
});

type Ask = {
  from?: number;
  to?: number;
  shops?: string[];
  brand?: string;
  car?: number | null;
  viscosity?: string;
  sort?: CategorySort;
  page?: number;
};

async function read(slug: string, ask: Ask = {}): Promise<PublicCategoryPage> {
  const page = await getPublicCategoryPage(
    slug,
    ask.page ?? 1,
    ask.brand ?? null,
    ask.sort ?? 'price-asc',
    ask.car ?? null,
    ask.viscosity ?? null,
    null,
    null,
    ask.shops === undefined ? null : [...ask.shops].sort().join(','),
    ask.from ?? null,
    ask.to ?? null,
  );
  if (page === null) throw new Error(`${slug} has no page`);
  return page;
}

/** The products of a page by the last part of their slug: `oil-p1` is `p1`. */
const listed = (page: PublicCategoryPage) => page.products.map((card) => card.slug.split('-').at(-1));
/** Each strip shop with its two counts, in order. */
const strip = (page: PublicCategoryPage) => page.shops.map((shop) => [shop.name, shop.productCount, shop.cheapestCount]);
/** The brand chips that count something. */
const brands = (page: PublicCategoryPage) =>
  Object.fromEntries(page.brands.filter((brand) => brand.productCount > 0).map((brand) => [brand.slug, brand.productCount]));
const viscosities = (page: PublicCategoryPage) =>
  Object.fromEntries((page.attributeFilter?.groups.find((group) => group.key === 'viscosity')?.options ?? []).map((option) => [option.label, option.count]));

const RANGE = { from: 5000, to: 9000 };
const ALL_BRANDS = { castrol: 1, elf: 1, motul: 1, repsol: 1, shell: 1, total: 1 };
const HINT = { minCents: 1100, maxCents: 5500 };

describe('the worked example, on a leaf and its group, with and without the engine-oil filters', () => {
  const LISTINGS = ['oil-hoja', 'oil-grupo', 'plain-hoja', 'plain-grupo'];
  let car = 0;

  /** [product, brand, viscosity, volume, [shop, cents][]]: the story's table. */
  const PRODUCTS: [string, string, string, number | null, [string, number][]][] = [
    ['p1', 'Castrol', '5W-30', 1000, [['alfa', 4800], ['beta', 6200], ['gama', 7500]]],
    ['p2', 'Motul', '10W-40', 4000, [['alfa', 4900], ['beta', 12000]]],
    ['p3', 'Shell', '10W-40', 1000, [['beta', 5500], ['gama', 5800]]],
    ['p4', 'Elf', '5W-30', 4000, [['alfa', 1100], ['gama', 1400]]],
    ['p5', 'Total', '5W-30', 4000, [['beta', 4000], ['gama', 7000]]],
    ['p6', 'Repsol', '5W-30', null, [['alfa', 5200], ['beta', 9500]]],
  ];

  beforeAll(async () => {
    await resetDatabase();
    car = await vehicleIdBySlug(CAR.slug);
    const otherCar = await vehicleIdBySlug(OTHER_MAKE.slug);
    const feedOf: Record<string, number> = {};
    for (const slug of ['alfa', 'beta', 'gama']) feedOf[slug] = await insertFeed((await insertShop({ slug, name: slug })).id);
    for (const [key, filterSet] of [['oil', 'engine_oil'], ['plain', undefined]] as [string, FilterSet | undefined][]) {
      const group = await insertCategory({ slug: `${key}-grupo` });
      const leaf = await insertCategory({ slug: `${key}-hoja`, parentId: group.id, filterSet });
      for (const [name, brand, attrViscosity, attrVolumeMl, offers] of PRODUCTS) {
        const { id } = await insertProduct({ slug: `${key}-${name}`, brand, brandNormalised: brand.toUpperCase(), categoryId: leaf.id, attrViscosity, attrVolumeMl });
        for (const [shop, priceCents] of offers) await insertOffer({ productId: id, feedId: feedOf[shop], priceCents });
        // With the car: P3 fits, P1 and P6 do not, the rest are unknown.
        if (name === 'p3') await insertFitment(id, car, feedOf.beta);
        if (name === 'p1' || name === 'p6') await insertFitment(id, otherCar, feedOf.beta);
      }
    }
  });

  it.each(LISTINGS)('%s: with no shop, lists what costs 50 to 90 € at its cheapest, and counts it', async (slug) => {
    const page = await read(slug, RANGE);
    expect(listed(page)).toEqual(['p6', 'p3']);
    expect(page).toMatchObject({
      state: 'results',
      productCount: 2,
      pageCount: 1,
      categoryProductCount: 6,
      fit: null,
      priceRange: { fromCents: 5000, toCents: 9000 },
      priceBounds: HINT,
    });
    // Each shop by its own price (Gama's 3 beside a list of 2); the two wins of the list tie.
    expect(strip(page)).toEqual([['beta', 2, 1], ['alfa', 1, 1], ['gama', 3, 0]]);
    expect(page.shops.map((shop) => shop.cheapestTag)).toEqual(['top', 'top', null]);
    expect(brands(page)).toEqual({ repsol: 1, shell: 1 });
    expect(listed(await read(slug, { ...RANGE, sort: 'price-desc' }))).toEqual(['p3', 'p6']);
    expect(listed(await read(slug, { from: 5000 }))).toEqual(['p6', 'p3']);
    expect(listed(await read(slug, { to: 4000 }))).toEqual(['p4', 'p5']);
  });

  it.each(LISTINGS)('%s: with shops chosen, tests and orders by the chosen shops\' lowest price; the strip does not move', async (slug) => {
    const unshopped = strip(await read(slug, RANGE));
    const cases: [string[], string[], Record<string, number>][] = [
      [['beta'], ['p3', 'p1'], { castrol: 1, shell: 1 }],
      [['gama'], ['p3', 'p5', 'p1'], { castrol: 1, shell: 1, total: 1 }],
      [['alfa'], ['p6'], { repsol: 1 }],
      // Gama's card says 3 and adding it to Beta lists 2 (the accepted limit, AC 26).
      [['beta', 'gama'], ['p3', 'p1'], { castrol: 1, shell: 1 }],
      // A slug that names no shop of the category, beside a valid one, changes nothing.
      [['beta', 'no-existe'], ['p3', 'p1'], { castrol: 1, shell: 1 }],
    ];
    for (const [shops, products, chips] of cases) {
      const page = await read(slug, { ...RANGE, shops });
      expect(listed(page), shops.join()).toEqual(products);
      expect(page.productCount, shops.join()).toBe(products.length);
      expect(brands(page), shops.join()).toEqual(chips);
      expect(strip(page), shops.join()).toEqual(unshopped);
      expect(page.priceBounds, shops.join()).toEqual(HINT);
    }
    // Alone, it is no shop at all.
    expect(await read(slug, { ...RANGE, shops: ['no-existe'] })).toEqual(await read(slug, RANGE));
  });

  it.each(LISTINGS)('%s: a brand chip counts what its press lists; with no range the chips ignore the shop (AC 18)', async (slug) => {
    const castrol = await read(slug, { ...RANGE, shops: ['beta'], brand: 'castrol' });
    expect(listed(castrol)).toEqual(['p1']);
    expect(castrol.selectedBrand).toMatchObject({ slug: 'castrol', productCount: 1 });
    expect(castrol.priceBounds).toEqual(HINT);
    expect(strip(castrol)).toEqual([['beta', 1, 0], ['gama', 1, 0]]);
    expect(brands(await read(slug, { shops: ['beta'] }))).toEqual(ALL_BRANDS);
    // A brand the range empties stays resolved at 0, so it can be removed; no price card with it (AC 51).
    const none = await read(slug, { ...RANGE, brand: 'castrol' });
    expect(none).toMatchObject({ state: 'no-match', productCount: 0, products: [], selectedBrand: { slug: 'castrol', productCount: 0 }, priceBounds: HINT });
    // A brand that names no chip is no brand: the price card, as without it.
    expect((await read(slug, { from: 10000, to: 20000, brand: 'nadie' })).state).toBe('price-no-match');
  });

  it.each(LISTINGS)('%s: the bounds are inclusive to the cent', async (slug) => {
    expect(listed(await read(slug, { from: 5200, to: 5500 }))).toEqual(['p6', 'p3']);
    expect(listed(await read(slug, { from: 5201, to: 5500 }))).toEqual(['p3']);
    expect(listed(await read(slug, { from: 5200, to: 5499 }))).toEqual(['p6']);
    expect(listed(await read(slug, { from: 5500, to: 5500 }))).toEqual(['p3']);
    expect(listed(await read(slug, { from: 0 }))).toHaveLength(6);
  });

  it.each(LISTINGS)('%s: an empty range keeps the strip of what each shop sells inside it (AC 23, 49, 52)', async (slug) => {
    const empty = await read(slug, { from: 6000, to: 9000 });
    expect(empty).toMatchObject({ state: 'price-no-match', productCount: 0, pageCount: 1, fit: null, products: [], priceBounds: HINT });
    expect(strip(empty)).toEqual([['gama', 2, 0], ['beta', 1, 0]]);
    expect(listed(await read(slug, { from: 6000, to: 9000, shops: ['gama'] }))).toEqual(['p5', 'p1']);
    expect((await read(slug, { to: 0 })).state).toBe('price-no-match');
    // Alfa sells nothing at 60 to 90 €: the shop's card, and Alfa stays as a chip at 0.
    const alfa = await read(slug, { from: 6000, to: 9000, shops: ['alfa'] });
    expect(alfa).toMatchObject({ state: 'shop-no-match', productCount: 0, priceBounds: HINT });
    expect(strip(alfa)).toEqual([['gama', 2, 0], ['beta', 1, 0], ['alfa', 0, 0]]);
  });

  it.each(LISTINGS)('%s: with a car, the list and its three counts follow the range (AC 17, 51 to 53)', async (slug) => {
    const page = await read(slug, { ...RANGE, car });
    expect(listed(page)).toEqual(['p3']);
    expect(page).toMatchObject({ state: 'results', productCount: 1, fit: { fitsCount: 1, unknownCount: 0, leftOutCount: 1 }, priceBounds: HINT });
    expect(strip(page)).toEqual([['beta', 1, 1], ['gama', 2, 0]]);
    expect(brands(page)).toEqual({ shell: 1 });
    const gama = await read(slug, { ...RANGE, car, shops: ['gama'] });
    expect(listed(gama)).toEqual(['p3', 'p5']);
    expect(gama.fit).toEqual({ fitsCount: 1, unknownCount: 1, leftOutCount: 1 });
    expect(brands(gama)).toEqual({ shell: 1, total: 1 });

    expect(await read(slug, { from: 5200, to: 5300, car })).toMatchObject({ state: 'all-left-out', productCount: 0, fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 1 } });
    expect(await read(slug, { from: 10000, to: 20000, car })).toMatchObject({ state: 'no-match', fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 0 } });
    // Alfa's one product inside the range does not fit: the shop's card, not the car's.
    expect(await read(slug, { ...RANGE, car, shops: ['alfa'] })).toMatchObject({ state: 'shop-no-match', fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 1 } });
  });

  it('counts the attribute chips and the sort note over the list as shown (AC 19, 20, 24)', async () => {
    const note = async (ask: Ask) => (await read('oil-hoja', ask)).withoutVolumeCount;
    expect(viscosities(await read('oil-hoja', RANGE))).toEqual({ '5W-30': 1, '10W-40': 1 });
    expect(viscosities(await read('oil-hoja', { ...RANGE, shops: ['gama'] }))).toEqual({ '5W-30': 2, '10W-40': 1 });
    // Without a range the shop does not move them.
    expect(viscosities(await read('oil-hoja', { shops: ['gama'] }))).toEqual({ '5W-30': 4, '10W-40': 2 });
    expect([await note(RANGE), await note({ ...RANGE, shops: ['beta'] }), await note({ shops: ['beta'] }), await note({ to: 4000 })]).toEqual([1, 0, 1, 0]);

    const selected = await read('oil-hoja', { ...RANGE, viscosity: '5W-30' });
    expect(listed(selected)).toEqual(['p6']);
    expect(selected).toMatchObject({ state: 'results', productCount: 1, priceBounds: HINT });
    expect(viscosities(selected)).toEqual({ '5W-30': 1, '10W-40': 1 });
    expect(brands(selected)).toEqual({ repsol: 1 });
    expect((await read('oil-hoja', { from: 5300, to: 9000, viscosity: '5W-30' })).state).toBe('no-match');
  });

  it.each(LISTINGS)('%s: the hint is the whole category\'s, whatever else is asked (AC 27, 29)', async (slug) => {
    const asks: Ask[] = [{}, { car }, { shops: ['beta'] }, { brand: 'shell' }, { brand: 'shell', car, shops: ['gama'] }, { viscosity: '10W-40' }, { brand: 'nadie' }, { from: 10000 }];
    for (const ask of asks) expect((await read(slug, ask)).priceBounds, JSON.stringify(ask)).toEqual(HINT);
    expect((await read(slug)).priceRange).toBeNull();
  });

  it('leaves the per-litre figures, their best and their order as without the range (AC 16, 56)', async () => {
    const plain = await read('oil-hoja', { sort: 'price-per-litre' });
    const ranged = await read('oil-hoja', { from: 4000, sort: 'price-per-litre' });
    const inRange = new Set(['oil-p1', 'oil-p2', 'oil-p3', 'oil-p5', 'oil-p6']);
    expect(ranged.products).toEqual(plain.products.filter((card) => inRange.has(card.slug)));
    expect(listed(ranged)).toEqual(['p5', 'p2', 'p1', 'p3', 'p6']);
  });
});

describe('the hint\'s figures of a small category (AC 28)', () => {
  beforeAll(async () => {
    await resetDatabase();
    const feedA = await insertFeed((await insertShop()).id);
    const feedB = await insertFeed((await insertShop()).id);
    const group = await insertCategory({ slug: 'grupo' });
    const one = await insertCategory({ slug: 'un-precio', parentId: group.id });
    const other = await insertCategory({ slug: 'otro-precio', parentId: group.id });
    for (const [categoryId, cents] of [[one.id, [1000, 2000]], [one.id, [1000]], [other.id, [700]]] as [number, number[]][]) {
      const { id } = await insertProduct({ categoryId, brand: 'Uno', brandNormalised: 'UNO' });
      for (const [i, priceCents] of cents.entries()) await insertOffer({ productId: id, feedId: i === 0 ? feedA : feedB, priceCents });
    }
  });

  it('is null when every product has one lowest price, whatever its dearer lines, and spans a group\'s subtree', async () => {
    for (const brand of [undefined, 'uno']) {
      expect((await read('un-precio', { brand })).priceBounds).toBeNull();
      expect((await read('otro-precio', { brand })).priceBounds).toBeNull();
      expect((await read('grupo', { brand })).priceBounds).toEqual({ minCents: 700, maxCents: 1000 });
    }
  });
});

// Test target 6 (AC 14, 15): "Más barata" never moves. Each shape of a product, its best lines written by hand.
describe('a range never moves "Más barata" nor a line (the matrix)', () => {
  /** Each product's offers; those that carry "Más barata" on the unfiltered card. */
  const SHAPES: Record<string, { offers: [string, number][]; best: string[] }> = {
    cheapest: { offers: [['uno', 1000], ['dos', 2000], ['tres', 3000]], best: ['uno 1000'] },
    tie: { offers: [['uno', 1500], ['dos', 1500], ['tres', 2500]], best: ['uno 1500', 'dos 1500'] },
    equal: { offers: [['uno', 2000], ['dos', 2000]], best: [] },
    single: { offers: [['dos', 2000]], best: [] },
    twice: { offers: [['uno', 1200], ['uno', 2200], ['dos', 1800]], best: ['uno 1200'] },
    oneshop: { offers: [['tres', 1000], ['tres', 2000]], best: [] },
  };
  const RANGES: Ask[] = [{ from: 1000 }, { from: 1500 }, { to: 1500 }, { to: 2000 }, { from: 1500, to: 2000 }, { from: 2000, to: 2000 }, { from: 1800, to: 2500 }];
  const SHOPS: string[][] = [[], ['uno'], ['dos'], ['tres'], ['dos', 'tres']];

  beforeAll(async () => {
    await resetDatabase();
    const category = await insertCategory({ slug: 'matriz' });
    const feedOf: Record<string, number> = {};
    for (const slug of ['uno', 'dos', 'tres']) feedOf[slug] = await insertFeed((await insertShop({ slug, name: slug })).id);
    for (const [slug, { offers }] of Object.entries(SHAPES)) {
      const { id } = await insertProduct({ slug, categoryId: category.id });
      for (const [shop, priceCents] of offers) await insertOffer({ productId: id, feedId: feedOf[shop], priceCents });
    }
  });

  it('draws every listed card as the same address without the range does', async () => {
    const seen = new Set<string>();
    for (const shops of SHOPS) {
      const plain = new Map((await read('matriz', { shops })).products.map((card) => [card.slug, card]));
      for (const range of RANGES) {
        const label = `${shops.join('+') || 'no shop'}, ${JSON.stringify(range)}`;
        const { from = 0, to = Infinity } = range;
        const wanted = Object.keys(SHAPES).filter((slug) => {
          const shown = SHAPES[slug].offers.filter(([shop]) => shops.length === 0 || shops.includes(shop)).map(([, cents]) => cents);
          return shown.length > 0 && Math.min(...shown) >= from && Math.min(...shown) <= to;
        });
        const { products } = await read('matriz', { shops, ...range });
        expect(products.map((card) => card.slug).sort(), label).toEqual(wanted.sort());
        for (const card of products) {
          const without = plain.get(card.slug) as CategoryPageCard;
          expect(card, `${label}, ${card.slug}`).toEqual(without);
          expect(buildCardShopsView(card), `${label}, ${card.slug}`).toEqual(buildCardShopsView(without));
          const best = SHAPES[card.slug].best.filter((line) => shops.length === 0 || shops.includes(line.split(' ')[0]));
          expect(card.lines.filter((line) => line.isBestPrice).map((line) => `${line.shopName} ${line.priceCents}`).sort(), `${label}, ${card.slug}`).toEqual(best.sort());
          seen.add(`${card.slug} ${shops.join('+')}`);
        }
      }
    }
    // Every product was listed under a range for every choice of shops that sells it.
    expect(seen.size).toBe(6 + 4 + 5 + 3 + 6);
  });
});

// A hidden product (AC 64, guardrail 1): the one product of the category the admin hid is the cheapest, and its visible
// offer comes from a shop that sells nothing else there. The two places where the price SQL repeats the product's own
// visibility, because their statement's scope does not hold it, are the hint a brand or an attribute narrows and the
// check of which shop slugs are valid; the offer builder alone does not cover either.
describe('a hidden product sets no figure of the hint and makes no shop valid (S17.7, AC 64, guardrail 1)', () => {
  beforeAll(async () => {
    await resetDatabase();
    const feedOf: Record<string, number> = {};
    for (const slug of ['alfa', 'beta', 'solo']) feedOf[slug] = await insertFeed((await insertShop({ slug, name: slug })).id);
    const leaf = await insertCategory({ slug: 'oculto-hoja' });
    for (const [name, brand, shop, priceCents, isHidden] of [
      ['pa', 'Castrol', 'alfa', 2000, false],
      ['pb', 'Motul', 'beta', 3000, false],
      ['ph', 'Shell', 'solo', 300, true],
    ] as [string, string, string, number, boolean][]) {
      const { id } = await insertProduct({ slug: `oculto-${name}`, brand, brandNormalised: brand.toUpperCase(), categoryId: leaf.id, isHidden });
      await insertOffer({ productId: id, feedId: feedOf[shop], priceCents });
    }
  });

  it('starts the hint at the lowest public price, whatever narrows the list', async () => {
    expect((await read('oculto-hoja')).priceBounds).toEqual({ minCents: 2000, maxCents: 3000 });
    // A brand takes the hint from its own statement, which must not start at the hidden product's 3,00 €.
    expect((await read('oculto-hoja', { brand: 'castrol' })).priceBounds).toEqual({ minCents: 2000, maxCents: 3000 });
  });

  it('ignores a shop that sells only the hidden product: the page is the one without it', async () => {
    const range = { from: 1000, to: 4000 };
    const plain = await read('oculto-hoja', range);
    expect(listed(plain)).toEqual(['pa', 'pb']);
    expect(await read('oculto-hoja', { ...range, shops: ['solo'] })).toEqual(plain);
  });
});
