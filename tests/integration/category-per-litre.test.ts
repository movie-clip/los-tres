import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { offers } from '@/db/schema';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { getPublicCategoryPage, CATEGORY_PAGE_SIZE } from '@/server/catalogue/category-page';
import {
  NO_ATTRIBUTE_SELECTION,
  type AttributeSelection,
  type CategorySearchParams,
  type CategorySort,
} from '@/server/catalogue/category-query';

import messages from '../../messages/es-ES.json';
import { filterTarget, insertOilProduct } from '../support/attributes';
import {
  insertCollectedFeed,
  insertFeed,
  insertFitment,
  insertListedProduct,
  insertOffer,
  insertShop,
  vehicleIdBySlug,
} from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { startRequest } from '../support/next-request';

// S17.2 (US-17.2), the story's test plan at integration (ACs 11, 25 to 38, 46; D-31, D-33): the per-litre sort of the
// real category loader and the real category page. The arithmetic of the figure and the bound of the sort key's scale
// are tests/unit/price-per-litre.test.ts; the markup of a row and of the select is tests/unit/category-components.test.ts.
// What is proved here needs rows in a database: the exact-ratio order with its id tie-break, the rows with no volume
// last across pages and never dropped, the car grouping first, the offers that never feed the figure, the count behind
// the note, and what the page does with the new value (the options, the fallback, the links, the note).
//
// Orders are read against an independent oracle, never a hand-sorted list alone: the cross product of two packs
// decides a precedes b, in BigInt, the way AC 29 words it.

// A hang guard at over ten times the slowest case of this file (0006 rule 4); the Vitest default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// The page and its metadata look their copy up through next-intl/server, which needs a request: the real es-ES
// messages, so the options and the note are the ones a visitor reads.
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof createTranslator>[0]),
  };
});
// The selected car (S5.7) comes from the headers the proxy sets; `startRequest` gives the page one.
vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDb();
});

const OIL = 'aceite-de-motor';
const PER_LITRE: CategorySort = 'price-per-litre';
const NBSP = ' ';
type Page = NonNullable<Awaited<ReturnType<typeof getPublicCategoryPage>>>;
type Options = { page?: number; brand?: string | null; car?: number | null; selection?: AttributeSelection };

/** The loader's positional arguments, in its order. */
const load = (slug: string, sort: CategorySort, o: Options = {}) => {
  const selection = o.selection ?? NO_ATTRIBUTE_SELECTION;
  return getPublicCategoryPage(slug, o.page ?? 1, o.brand ?? null, sort, o.car ?? null, selection.viscosity, selection.volumeMl, selection.acea);
};

async function must(slug: string, sort: CategorySort, o: Options = {}): Promise<Page> {
  const page = await load(slug, sort, o);
  if (page === null) throw new Error(`the loader answered null for ${slug}, ${sort}`);
  return page;
}

const slugsOf = (page: Page): string[] => page.products.map((card) => card.slug);
const figuresOf = (page: Page): (number | null)[] => page.products.map((card) => card.oil?.pricePerLitreCents ?? null);

/** A pack as the oracle reads it: the product id (the tie-break), its lowest visible price and its stored volume. */
type Pack = { slug: string; id: number; price: number; volumeMl: number | null };

/** The order of AC 29 to 33 and A-2: rows with a volume by the exact ratio, then by id; rows without, by price, then id. */
function oracle(packs: Pack[]): string[] {
  const before = (a: Pack, b: Pack): boolean => BigInt(a.price) * BigInt(b.volumeMl ?? 0) < BigInt(b.price) * BigInt(a.volumeMl ?? 0);
  const withVolume = packs.filter((pack) => pack.volumeMl !== null);
  const without = packs.filter((pack) => pack.volumeMl === null);
  withVolume.sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : a.id - b.id));
  without.sort((a, b) => a.price - b.price || a.id - b.id);
  return [...withVolume, ...without].map((pack) => pack.slug);
}

type Spec = { slug: string; prices: number[]; volumeMl: number | null; brand?: string; viscosity?: string | null };

/** Inserts the specs in the order given, so a product's id is its position. Returns each pack for the oracle. */
async function seed(specs: Spec[], feedId?: number): Promise<Pack[]> {
  const feed = feedId ?? (await insertFeed((await insertShop()).id));
  const packs: Pack[] = [];
  for (const spec of specs) {
    const made = await insertOilProduct({
      slug: spec.slug,
      brand: spec.brand ?? 'Castrol',
      viscosity: spec.viscosity === undefined ? '5W-30' : spec.viscosity,
      volumeMl: spec.volumeMl,
      // One offer per price, each in its own shop and feed, unless the product has a single price.
      prices: spec.prices,
      feedId: spec.prices.length === 1 ? feed : undefined,
    });
    packs.push({ slug: spec.slug, id: made.id, price: Math.min(...spec.prices), volumeMl: spec.volumeMl });
  }
  return packs;
}

// ---------------------------------------------------------------------------
// The order: the exact ratio, the id tie-break, the rows with no volume last (AC 29 to 33, 35).
// ---------------------------------------------------------------------------

// Inserted scrambled, so neither insertion order nor price order is the per-litre order; the ids are the positions.
const ORDER_WORLD: Spec[] = [
  { slug: 'castrol-5w40', prices: [3990], volumeMl: 5000, viscosity: '5W-40' }, // 798
  { slug: 'sin-volumen-3', prices: [1200], volumeMl: null },
  { slug: 'repsol-10w40', prices: [1595], volumeMl: 2000, viscosity: '10W-40' }, // 797,5
  { slug: 'empate-z', prices: [2000], volumeMl: 4000 }, // 500, the lower id
  { slug: 'mobil', prices: [3339, 2949], volumeMl: 4000 }, // 737,25 on the lowest of two shops
  { slug: 'sin-volumen-1', prices: [100], volumeMl: null }, // the cheapest pack of the category
  { slug: 'empate-a', prices: [1000], volumeMl: 2000 }, // 500, the higher id
  { slug: 'repsol-5w30', prices: [3195], volumeMl: 4500 }, // 710
  { slug: 'motul', prices: [2290], volumeMl: 4000, viscosity: '5W-40' }, // 572,5
  { slug: 'sin-volumen-2', prices: [1200], volumeMl: null },
  { slug: 'shell-5w30', prices: [3549], volumeMl: 5000 }, // 709,8
];
const ORDER_EXPECTED = [
  'empate-z',
  'empate-a',
  'motul',
  'shell-5w30',
  'repsol-5w30',
  'mobil',
  'repsol-10w40',
  'castrol-5w40',
  'sin-volumen-1',
  'sin-volumen-3',
  'sin-volumen-2',
];

describe('the per-litre order of the listing (AC 29 to 35; D-33)', () => {
  let packs: Pack[] = [];
  beforeAll(async () => {
    await resetDatabase();
    packs = await seed(ORDER_WORLD);
  });

  it('orders the rows with a volume by the exact ratio, ties by product id, and the rows with none after them (AC 29, 30, 33)', async () => {
    const page = await must(OIL, PER_LITRE);
    expect(slugsOf(page)).toEqual(ORDER_EXPECTED);
    expect(slugsOf(page)).toEqual(oracle(packs));
  });

  it('is not the default order, so the cases above are not the price order in disguise', async () => {
    const byPrice = await must(OIL, 'price-asc');
    expect(slugsOf(byPrice)).not.toEqual(ORDER_EXPECTED);
    expect(slugsOf(byPrice)[0]).toBe('sin-volumen-1');
  });

  it('breaks an exact tie by product id, not by price, slug or insertion of the cheaper pack (AC 30)', async () => {
    // 2000 / 4000 and 1000 / 2000 are one ratio: the pack inserted first is the first, though it costs more and sorts later by slug.
    const [first, second] = [packs.find((pack) => pack.slug === 'empate-z'), packs.find((pack) => pack.slug === 'empate-a')];
    expect(first?.id).toBeLessThan(second?.id ?? 0);
    const slugs = slugsOf(await must(OIL, PER_LITRE));
    expect(slugs.indexOf('empate-z')).toBeLessThan(slugs.indexOf('empate-a'));
  });

  it('puts every row with a volume before every row without one, though a pack with none is the cheapest (AC 32, 33)', async () => {
    const page = await must(OIL, PER_LITRE);
    const volumes = page.products.map((card) => card.oil?.volumeMl ?? null);
    const firstNone = volumes.indexOf(null);
    expect(firstNone).toBe(8);
    expect(volumes.slice(0, firstNone).every((volume) => volume !== null)).toBe(true);
    expect(volumes.slice(firstNone).every((volume) => volume === null)).toBe(true);
  });

  it('keeps the rows with no volume in the default order among themselves: price, then id (A-2, D-23)', async () => {
    const page = await must(OIL, PER_LITRE);
    // 100, then the two of 1200 by id (sin-volumen-3 was inserted before sin-volumen-2).
    expect(slugsOf(page).slice(8)).toEqual(['sin-volumen-1', 'sin-volumen-3', 'sin-volumen-2']);
  });

  it('shows a figure that never contradicts the order: Repsol 10W-40 before Castrol 5W-40 and Shell before Repsol 5W-30 at one figure (AC 31)', async () => {
    const page = await must(OIL, PER_LITRE);
    expect(figuresOf(page)).toEqual([500, 500, 573, 710, 710, 737, 798, 798, null, null, null]);
    const figures = figuresOf(page).filter((figure): figure is number => figure !== null);
    expect([...figures].sort((a, b) => a - b)).toEqual(figures);
    const slugs = slugsOf(page);
    expect(slugs.indexOf('repsol-10w40')).toBeLessThan(slugs.indexOf('castrol-5w40'));
    expect(slugs.indexOf('shell-5w30')).toBeLessThan(slugs.indexOf('repsol-5w30'));
  });

  it('divides the lowest visible price of the row, the price the row shows (AC 11)', async () => {
    const mobil = (await must(OIL, PER_LITRE)).products.find((card) => card.slug === 'mobil');
    expect(mobil?.lowestPriceCents).toBe(2949);
    // S19.6: 737 c/L is not the category's lowest (500), so no "Mejor €/L".
    expect(mobil?.oil).toEqual({ viscosity: '5W-30', volumeMl: 4000, acea: null, pricePerLitreCents: 737, isBestPerLitre: false });
  });

  it('changes the order and nothing else: the same products, counts, brands, option counts and note as the default (AC 35)', async () => {
    const byPrice = await must(OIL, 'price-asc');
    const byLitre = await must(OIL, PER_LITRE);
    expect([...slugsOf(byLitre)].sort()).toEqual([...slugsOf(byPrice)].sort());
    expect(byLitre.productCount).toBe(11);
    for (const field of ['productCount', 'categoryProductCount', 'pageCount', 'state', 'brands', 'selectedBrand', 'attributeFilter', 'withoutVolumeCount', 'demoOnly', 'indexable'] as const) {
      expect(byLitre[field], field).toEqual(byPrice[field]);
    }
    expect(byLitre.sort).toBe(PER_LITRE);
    expect(byPrice.sort).toBe('price-asc');
    // Every row is a row of the other order: same lowest price, offer count and figure.
    const rowOf = (page: Page, slug: string) => page.products.find((card) => card.slug === slug);
    for (const slug of ORDER_EXPECTED) expect(rowOf(byLitre, slug), slug).toEqual(rowOf(byPrice, slug));
  });

  it('keeps the order under a brand and under a selection: the oracle over the listed rows (AC 29, 35)', async () => {
    const narrowed = await must(OIL, PER_LITRE, { selection: { ...NO_ATTRIBUTE_SELECTION, volumeMl: 4000 } });
    const wanted = oracle(packs.filter((pack) => pack.volumeMl === 4000));
    expect(slugsOf(narrowed)).toEqual(wanted);
    expect(slugsOf(narrowed)).toEqual(['empate-z', 'motul', 'mobil']);
    // The world is one brand, so the brand filter lists every product and is the whole order.
    const brand = await must(OIL, PER_LITRE, { brand: 'castrol' });
    expect(slugsOf(brand)).toEqual(oracle(packs));
  });
});

// ---------------------------------------------------------------------------
// The order is the whole listing's, across pages (AC 32).
// ---------------------------------------------------------------------------

describe('the per-litre order across pages (AC 32, 33)', () => {
  const VOLUMES = [1000, 2000, 4000, 4500, 5000, 5200, 20000];
  /** 30 packs: four hold no volume, three forced to one ratio (500 cents a litre), the rest by a fixed spread. */
  const specs: Spec[] = Array.from({ length: 30 }, (_unused, n) => {
    const volumeMl = n % 7 === 6 ? null : VOLUMES[n % 7];
    return { slug: `aceite-${String(n).padStart(2, '0')}`, prices: [700 + ((n * 7919) % 5200)], volumeMl };
  });
  specs[5] = { slug: specs[5].slug, prices: [1000], volumeMl: 2000 };
  specs[12] = { slug: specs[12].slug, prices: [2000], volumeMl: 4000 };
  specs[19] = { slug: specs[19].slug, prices: [500], volumeMl: 1000 };

  let packs: Pack[] = [];
  beforeAll(async () => {
    await resetDatabase();
    packs = await seed(specs);
  });

  it('holds the lowest figures of the whole listing on page 1, whatever the insertion order of the rest', async () => {
    const first = await must(OIL, PER_LITRE, { page: 1 });
    const second = await must(OIL, PER_LITRE, { page: 2 });
    expect(first.pageCount).toBe(2);
    expect(first.products).toHaveLength(CATEGORY_PAGE_SIZE);
    expect(second.products).toHaveLength(30 - CATEGORY_PAGE_SIZE);
    const wanted = oracle(packs);
    expect(slugsOf(first)).toEqual(wanted.slice(0, CATEGORY_PAGE_SIZE));
    expect(slugsOf(second)).toEqual(wanted.slice(CATEGORY_PAGE_SIZE));
  });

  it('repeats no product and skips none between the pages, and drops none: all 30 are listed (AC 33, 35)', async () => {
    const seen = [...slugsOf(await must(OIL, PER_LITRE, { page: 1 })), ...slugsOf(await must(OIL, PER_LITRE, { page: 2 }))];
    expect(new Set(seen).size).toBe(30);
    expect([...seen].sort()).toEqual(packs.map((pack) => pack.slug).sort());
    const page = await must(OIL, PER_LITRE);
    expect(page.productCount).toBe(30);
    // The count line is the one of any other sort.
    expect(page.productCount).toBe((await must(OIL, 'price-asc')).productCount);
  });

  it('puts no row with a volume after a row without one, on either page and across the boundary (AC 32)', async () => {
    const rows = [...(await must(OIL, PER_LITRE, { page: 1 })).products, ...(await must(OIL, PER_LITRE, { page: 2 })).products];
    const volumes = rows.map((card) => card.oil?.volumeMl ?? null);
    const firstNone = volumes.indexOf(null);
    expect(firstNone).toBe(26);
    expect(volumes.slice(firstNone).every((volume) => volume === null)).toBe(true);
    // The last rows of page 2 are the rows with no volume, so page 2 opens with volumes and ends without.
    const second = await must(OIL, PER_LITRE, { page: 2 });
    expect(second.products.map((card) => card.oil?.volumeMl ?? null).slice(0, 2).every((volume) => volume !== null)).toBe(true);
  });

  it('answers a page past the last with null, as under every other sort', async () => {
    expect(await load(OIL, PER_LITRE, { page: 3 })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The closest two ratios the stored range allows still order exactly (AC 29; D-33).
// ---------------------------------------------------------------------------

describe('the closest ratios the volumes allow (AC 29; D-33)', () => {
  // 1 / 220 000 and 1 / 219 999 differ by 2e-11 of a cent a millilitre: a key scaled by less than 220 000 squared
  // gives both the same integer, and the pack inserted first (the dearer litre) would lead. Inserted dearer first.
  it('puts 1 cent in 220 000 ml before 1 cent in 219 999 ml, though the second has the lower id', async () => {
    await resetDatabase();
    const packs = await seed([
      { slug: 'v-219999', prices: [1], volumeMl: 219_999 },
      { slug: 'v-220000', prices: [1], volumeMl: 220_000 },
    ]);
    expect(packs[0].id).toBeLessThan(packs[1].id);
    expect(slugsOf(await must(OIL, PER_LITRE))).toEqual(['v-220000', 'v-219999']);
  });

  it('orders the largest price a feed can carry over the largest volume exactly: 999 999 999 cents in 220 000 ml and 999 999 998 in 219 999', async () => {
    await resetDatabase();
    const packs = await seed([
      { slug: 'w-b', prices: [999_999_998], volumeMl: 219_999 },
      { slug: 'w-a', prices: [999_999_999], volumeMl: 220_000 },
    ]);
    const page = await must(OIL, PER_LITRE);
    expect(slugsOf(page)).toEqual(oracle(packs));
    expect(slugsOf(page)).toEqual(['w-a', 'w-b']);
    // The figure is the nearest cent of the exact one, with no overflow on the way.
    expect(figuresOf(page)).toEqual([4_545_455, 4_545_475]);
  });

  it('keeps equal ratios one place apart by the id at the extremes: 2 cents in 200 000 ml and 1 cent in 100 000 ml', async () => {
    await resetDatabase();
    const packs = await seed([
      { slug: 'e-2', prices: [2], volumeMl: 200_000 },
      { slug: 'e-1', prices: [1], volumeMl: 100_000 },
    ]);
    expect(slugsOf(await must(OIL, PER_LITRE))).toEqual(oracle(packs));
    expect(slugsOf(await must(OIL, PER_LITRE))).toEqual(['e-2', 'e-1']);
  });
});

// ---------------------------------------------------------------------------
// With a car: the fit grouping stays first, the per-litre order applies inside each group (AC 34).
// ---------------------------------------------------------------------------

describe('the per-litre order with a selected car (AC 34, D-31)', () => {
  let carId = 0;
  let otherId = 0;
  beforeAll(async () => {
    await resetDatabase();
    carId = await vehicleIdBySlug(VEHICLE_CATALOGUE[0].slug);
    otherId = await vehicleIdBySlug(VEHICLE_CATALOGUE[1].slug);
  });

  /** Resets, then builds the world and the feed that says what fits (the vehicles survive a reset). */
  async function carWorld(): Promise<{ fits: Pack[]; unknown: Pack[]; noFit: Pack[] }> {
    await resetDatabase();
    const fitFeed = await insertFeed((await insertShop()).id);
    const fitsSpecs: Spec[] = [
      { slug: 'f-750', prices: [3000], volumeMl: 4000 },
      { slug: 'f-sin', prices: [100], volumeMl: null },
      { slug: 'f-500', prices: [2000], volumeMl: 4000 },
    ];
    // The no-data group holds the best figures and the cheapest pack, so only the group can put it second.
    const unknownSpecs: Spec[] = [
      { slug: 'u-sin', prices: [50], volumeMl: null },
      { slug: 'u-200', prices: [800], volumeMl: 4000 },
    ];
    const noFitSpecs: Spec[] = [{ slug: 'n-sin', prices: [60], volumeMl: null }, { slug: 'n-100', prices: [400], volumeMl: 4000 }];
    const fits = await seed(fitsSpecs);
    const unknown = await seed(unknownSpecs);
    const noFit = await seed(noFitSpecs);
    const idOf = (packs: Pack[]) => packs.map((pack) => pack.id);
    for (const id of idOf(fits)) await insertFitment(id, carId, fitFeed);
    for (const id of idOf(noFit)) await insertFitment(id, otherId, fitFeed);
    return { fits, unknown, noFit };
  }

  it('lists the fitting group, then the no-data group, the per-litre order and the rows with no volume last inside each', async () => {
    const world = await carWorld();
    const page = await must(OIL, PER_LITRE, { car: carId });
    expect(slugsOf(page)).toEqual([...oracle(world.fits), ...oracle(world.unknown)]);
    expect(slugsOf(page)).toEqual(['f-500', 'f-750', 'f-sin', 'u-200', 'u-sin']);
    expect(page.products.map((card) => card.fitGroup)).toEqual(['fits', 'fits', 'fits', 'unknown', 'unknown']);
  });

  it('leaves the no-fit group out under this sort as under every other', async () => {
    await carWorld();
    for (const sort of ['price-asc', PER_LITRE] as const) {
      const page = await must(OIL, sort, { car: carId });
      expect(slugsOf(page), sort).not.toContain('n-100');
      expect(slugsOf(page), sort).not.toContain('n-sin');
      expect(page.fit).toEqual({ fitsCount: 3, unknownCount: 2, leftOutCount: 2 });
    }
  });

  it('counts the rows with no volume of the listed set only: the fitting and the no-data ones, never the left out (D-31)', async () => {
    await carWorld();
    // f-sin and u-sin; n-sin is out of the listing with the car.
    expect((await must(OIL, PER_LITRE, { car: carId })).withoutVolumeCount).toBe(2);
    expect((await must(OIL, 'price-asc', { car: carId })).withoutVolumeCount).toBe(2);
    // With no car every product is listed: f-sin, u-sin and n-sin.
    expect((await must(OIL, PER_LITRE)).withoutVolumeCount).toBe(3);
  });

  it('keeps the grouping over two pages: every fitting row, in order, before any no-data row', async () => {
    await resetDatabase();
    const fitFeed = await insertFeed((await insertShop()).id);
    const fits: Spec[] = Array.from({ length: 26 }, (_unused, n) => ({ slug: `f-${String(n).padStart(2, '0')}`, prices: [1000 + n * 13], volumeMl: n % 5 === 4 ? null : 4000 }));
    const unknown: Spec[] = Array.from({ length: 6 }, (_unused, n) => ({ slug: `u-${n}`, prices: [100 + n], volumeMl: 5000 }));
    const fitPacks = await seed(fits);
    const unknownPacks = await seed(unknown);
    for (const pack of fitPacks) await insertFitment(pack.id, carId, fitFeed);
    const first = await must(OIL, PER_LITRE, { car: carId, page: 1 });
    const second = await must(OIL, PER_LITRE, { car: carId, page: 2 });
    expect([...slugsOf(first), ...slugsOf(second)]).toEqual([...oracle(fitPacks), ...oracle(unknownPacks)]);
    expect(first.products.filter((card) => card.fitGroup === 'fits')).toHaveLength(24);
    expect(second.products.map((card) => card.fitGroup)).toEqual(['fits', 'fits', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown']);
  });
});

// ---------------------------------------------------------------------------
// What never feeds the figure or the order (AC 11, 46; guardrails 1 and 2).
// ---------------------------------------------------------------------------

describe('an offer the public must not see never feeds the figure or the order (AC 11, 46)', () => {
  beforeEach(resetDatabase);

  type Cheap = (productId: number) => Promise<number>;
  // Each makes a 1000-cent offer, the cheapest of the product, in one state that takes it off the site.
  const CASES: [string, Cheap][] = [
    ['hidden', async (productId) => insertOffer({ productId, feedId: await insertFeed((await insertShop()).id), priceCents: 1000, isHidden: true })],
    ['removed', async (productId) => insertOffer({ productId, feedId: await insertFeed((await insertShop()).id), priceCents: 1000, isRemoved: true })],
    ['in review', async (productId) => insertOffer({ productId, feedId: await insertFeed((await insertShop()).id), priceCents: 1000, inReview: true })],
    ['from an unapproved feed', async (productId) => insertOffer({ productId, feedId: await insertFeed((await insertShop()).id, { isApproved: false }), priceCents: 1000 })],
    ['from an unapproved shop', async (productId) => insertOffer({ productId, feedId: await insertFeed((await insertShop({ isApproved: false })).id), priceCents: 1000 })],
    ['collected, with the local flag off', async (productId) => insertOffer({ productId, feedId: (await insertCollectedFeed()).feedId, priceCents: 1000 })],
  ];

  // a: 500 a litre; p: 750 on its visible 3000 (250 if the cheap offer counted); b: 875. Only a hidden cheap offer keeps p in the middle.
  async function world(): Promise<{ p: number }> {
    const feed = await insertFeed((await insertShop()).id);
    await insertOilProduct({ slug: 'a', volumeMl: 4000, prices: [2000], feedId: feed });
    const p = await insertOilProduct({ slug: 'p', volumeMl: 4000, prices: [3000], feedId: feed });
    await insertOilProduct({ slug: 'b', volumeMl: 4000, prices: [3500], feedId: feed });
    return { p: p.id };
  }

  it('control: a visible cheap offer is the price, the figure and the first place', async () => {
    const { p } = await world();
    await insertOffer({ productId: p, feedId: await insertFeed((await insertShop()).id), priceCents: 1000 });
    const page = await must(OIL, PER_LITRE);
    expect(slugsOf(page)).toEqual(['p', 'a', 'b']);
    expect(page.products[0]).toMatchObject({ lowestPriceCents: 1000, offerCount: 2, oil: { pricePerLitreCents: 250 } });
  });

  it.each(CASES)('an offer %s is neither the price nor the figure nor the rank: the figure follows the next offer', async (_name, makeCheap) => {
    const { p } = await world();
    await makeCheap(p);
    const page = await must(OIL, PER_LITRE);
    expect(slugsOf(page)).toEqual(['a', 'p', 'b']);
    expect(page.products.find((card) => card.slug === 'p')).toMatchObject({ lowestPriceCents: 3000, offerCount: 1, oil: { pricePerLitreCents: 750 } });
  });

  it('lists no hidden product, and a product with no visible offer, so neither has a figure or a place', async () => {
    await world();
    await insertOilProduct({ slug: 'oculto', volumeMl: 1000, prices: [100], isHidden: true });
    const noOffer = await insertOilProduct({ slug: 'sin-oferta', volumeMl: 1000, prices: [100] });
    await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, noOffer.offerIds[0]));
    const page = await must(OIL, PER_LITRE);
    expect(slugsOf(page)).toEqual(['a', 'p', 'b']);
    expect(page.productCount).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// The count behind the note: whether a product of the whole listing holds no volume (AC 36, 37; D-31).
// ---------------------------------------------------------------------------

describe('withoutVolumeCount (AC 36, 37; D-31)', () => {
  let carId = 0;
  let otherId = 0;
  beforeAll(async () => {
    await resetDatabase();
    carId = await vehicleIdBySlug(VEHICLE_CATALOGUE[0].slug);
    otherId = await vehicleIdBySlug(VEHICLE_CATALOGUE[1].slug);
    const feed = await insertFeed((await insertShop()).id);
    const fitFeed = await insertFeed((await insertShop()).id);
    const make = (slug: string, o: { brand: string; viscosity: string; volumeMl: number | null; prices?: number[]; isHidden?: boolean; feedId?: number }) =>
      insertOilProduct({ slug, brand: o.brand, viscosity: o.viscosity, volumeMl: o.volumeMl, prices: o.prices ?? [1000], feedId: o.feedId ?? feed, isHidden: o.isHidden });
    const v1 = await make('v1', { brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000 });
    await make('v2', { brand: 'Shell', viscosity: '10W-40', volumeMl: 5000 });
    const n1 = await make('n1', { brand: 'Castrol', viscosity: '5W-30', volumeMl: null });
    await make('n2', { brand: 'Shell', viscosity: '10W-40', volumeMl: null });
    // The two the public never sees, and one that fits another car: none of them is counted.
    await make('n3-oculto', { brand: 'Shell', viscosity: '10W-40', volumeMl: null, isHidden: true });
    await make('n4-sin-aprobar', { brand: 'Shell', viscosity: '10W-40', volumeMl: null, feedId: await insertFeed((await insertShop()).id, { isApproved: false }) });
    const n5 = await make('n5-otro-coche', { brand: 'Shell', viscosity: '10W-40', volumeMl: null });
    await insertFitment(v1.id, carId, fitFeed);
    await insertFitment(n1.id, carId, fitFeed);
    await insertFitment(n5.id, otherId, fitFeed);
  });

  const sorts: CategorySort[] = ['price-asc', PER_LITRE, 'price-desc', 'name'];

  it.each(sorts)('counts the products of the whole listing that hold no volume, the same under %s', async (sort) => {
    const page = await must(OIL, sort);
    // n1, n2 and n5; never the hidden product or the one of an unapproved feed.
    expect(page.withoutVolumeCount).toBe(3);
    expect(page.productCount).toBe(5);
  });

  it('counts only the listed set under a selection: a volume selection lists only products that hold one, so the count is 0 (AC 37)', async () => {
    expect((await must(OIL, PER_LITRE, { selection: { ...NO_ATTRIBUTE_SELECTION, volumeMl: 4000 } })).withoutVolumeCount).toBe(0);
    const viscosity = await must(OIL, PER_LITRE, { selection: { ...NO_ATTRIBUTE_SELECTION, viscosity: '5W-30' } });
    expect(viscosity.productCount).toBe(2);
    expect(viscosity.withoutVolumeCount).toBe(1);
  });

  it('counts only the listed brand', async () => {
    expect((await must(OIL, PER_LITRE, { brand: 'castrol' })).withoutVolumeCount).toBe(1);
    expect((await must(OIL, PER_LITRE, { brand: 'shell' })).withoutVolumeCount).toBe(2);
  });

  it('counts the whole listing, as the plain read does, for a brand that names no chip: it lists as no brand (DL-9, US-17.5)', async () => {
    const page = await must(OIL, PER_LITRE, { brand: 'no-existe' });
    const plain = await must(OIL, PER_LITRE);
    expect(page.state).toBe(plain.state);
    expect(page.withoutVolumeCount).toBe(plain.withoutVolumeCount);
    expect(page.withoutVolumeCount).toBe(3);
    expect(page.products.map((card) => card.slug)).toEqual(plain.products.map((card) => card.slug));
  });

  it('counts the fitting and no-data products with a car, and every listed product without one (D-31)', async () => {
    // With the car: v1 and n1 fit; v2, n2 have no data; n5 fits another car and is left out, so it is not counted.
    const withCar = await must(OIL, PER_LITRE, { car: carId });
    expect(withCar.fit).toMatchObject({ fitsCount: 2, unknownCount: 2, leftOutCount: 1 });
    expect(withCar.withoutVolumeCount).toBe(2);
    expect((await must(OIL, PER_LITRE)).withoutVolumeCount).toBe(3);
  });

  it('is null on every category but aceite-de-motor: a note never draws there (AC 37)', async () => {
    const filter = await filterTarget();
    // A filter category needs a public product to have a page at all (S18.1 R6).
    await insertListedProduct({ slug: 'filtro-sin-volumen', prices: [500], categoryId: filter.id });
    expect((await must(filter.slug, 'price-asc')).withoutVolumeCount).toBeNull();
    expect((await must('mantenimiento-del-coche', 'price-asc')).withoutVolumeCount).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The per-litre sort exists on aceite-de-motor only (AC 25, 28; A-4).
// ---------------------------------------------------------------------------

describe('the per-litre sort and the row data off aceite-de-motor (AC 6, 25, 28)', () => {
  beforeAll(async () => {
    await resetDatabase();
    const feed = await insertFeed((await insertShop()).id);
    const filter = await filterTarget();
    // A filter holding a stray engine-oil value, stored but never shown (A-4), and two plain filters.
    await insertListedProduct({ slug: 'filtro-con-valor', title: 'Filtro con valor', prices: [900], categoryId: filter.id, feedId: feed, extra: { attrViscosity: '5W-30', attrVolumeMl: 4000, attrAcea: ['C3'] } });
    await insertListedProduct({ slug: 'filtro-barato', title: 'Filtro barato', prices: [500], categoryId: filter.id, feedId: feed });
    await insertListedProduct({ slug: 'filtro-caro', title: 'Filtro caro', prices: [2500], categoryId: filter.id, feedId: feed });
    await insertOilProduct({ slug: 'aceite-con-volumen', brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000, prices: [3000], feedId: feed });
  });

  it('carries no oil data on a card of a category that is not aceite-de-motor, whatever is stored', async () => {
    const page = await must((await filterTarget()).slug, 'price-asc');
    expect(slugsOf(page)).toEqual(['filtro-barato', 'filtro-con-valor', 'filtro-caro']);
    for (const card of page.products) expect(card.oil, card.slug).toBeNull();
    expect(JSON.stringify(page.products)).not.toMatch(/pricePerLitre|volumeMl|viscosity/);
  });

  it('carries the oil data on the oil rows of the root and none on the filters beside them (AC 6)', async () => {
    const root = await must('mantenimiento-del-coche', 'price-asc');
    const oil = root.products.filter((card) => card.oil !== null).map((card) => card.slug);
    expect(oil).toEqual(['aceite-con-volumen']);
    expect(root.products.find((card) => card.slug === 'aceite-con-volumen')?.oil).toMatchObject({ volumeMl: 4000, pricePerLitreCents: 750 });
    expect(root.products.find((card) => card.slug === 'filtro-con-valor')?.oil).toBeNull();
  });

  it.each([
    ['a filter category', async () => (await filterTarget()).slug],
    ['the root', async () => 'mantenimiento-del-coche'],
  ])('treats precio-litro on %s as an unknown sort: the default order and the default sort echoed', async (_name, slugOf) => {
    const slug = await slugOf();
    const requested = await must(slug, PER_LITRE);
    const plain = await must(slug, 'price-asc');
    expect(requested.sort).toBe('price-asc');
    expect(slugsOf(requested)).toEqual(slugsOf(plain));
    expect(requested).toEqual(plain);
  });

  it('echoes the per-litre sort on aceite-de-motor itself', async () => {
    expect((await must(OIL, PER_LITRE)).sort).toBe(PER_LITRE);
  });
});

// ---------------------------------------------------------------------------
// The page over the real loader: the options, the fallback, the links, the note (AC 25 to 28, 36, 37, 47).
// ---------------------------------------------------------------------------

describe('the category page and the per-litre sort (AC 25 to 28, 36, 37, 47)', () => {
  const SORT_LABELS = [messages.Category.sortPriceAsc, messages.Category.sortPricePerLitre, messages.Category.sortPriceDesc, messages.Category.sortName];
  const SORT_VALUES = ['precio-asc', 'precio-litro', 'precio-desc', 'nombre'];

  async function render(slug: string, query: CategorySearchParams, headers: Record<string, string> = {}): Promise<string> {
    startRequest(headers);
    const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
    return renderToStaticMarkup(await CategoryPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) }));
  }

  // S19.5: the sort is a row of links (`category-sort-option`, `data-sort` the URL value, the current one
  // `aria-current="true"`); its links carry their own sort, so the page's other links are read without them.
  const sortLinks = (html: string) =>
    [...html.matchAll(/<a\b([^>]*data-testid="category-sort-option"[^>]*)>([\s\S]*?)<\/a>/g)].map((match) => ({
      sort: /data-sort="([^"]+)"/.exec(match[1])?.[1] ?? '',
      href: (/href="([^"]*)"/.exec(match[1])?.[1] ?? '').replace(/&amp;/g, '&'),
      label: match[2].replace(/<[^>]*>/g, ''),
      current: /aria-current="true"/.test(match[1]),
    }));
  const optionsOf = (html: string): [string, string][] => sortLinks(html).map((link) => [link.sort, link.label]);
  const selectedOf = (html: string): string[] => sortLinks(html).filter((link) => link.current).map((link) => link.sort);
  const withoutSortLinks = (html: string): string => html.replace(/<a\b[^>]*data-testid="category-sort-option"[^>]*>/g, '');
  const hrefsTo = (html: string, slug: string): string[] => [...html.matchAll(/href="(\/categoria\/[^"]*)"/g)].map((match) => match[1].replace(/&amp;/g, '&')).filter((href) => href === `/categoria/${slug}` || href.startsWith(`/categoria/${slug}?`));
  const countOf = (html: string, needle: string): number => html.split(needle).length - 1;

  describe('with enough products for a second page and brands to narrow by', () => {
    beforeAll(async () => {
      await resetDatabase();
      const specs: Spec[] = Array.from({ length: 30 }, (_unused, n) => ({
        slug: `aceite-${String(n).padStart(2, '0')}`,
        prices: [900 + n * 41],
        volumeMl: n % 6 === 5 ? null : [1000, 4000, 5000][n % 3],
        brand: n % 2 === 0 ? 'Castrol' : 'Shell',
        viscosity: n % 4 < 2 ? '5W-30' : '10W-40',
      }));
      await seed(specs);
    });

    it('offers four options on aceite-de-motor, in the order of AC 25, with the values of the URL', async () => {
      const html = await render(OIL, {});
      expect(optionsOf(html)).toEqual(SORT_VALUES.map((value, index) => [value, SORT_LABELS[index]]));
      expect(SORT_LABELS).toEqual(['Menor precio', 'Menor precio por litro', 'Mayor precio', 'Nombre (A a Z)']);
    });

    it('keeps the default sort the default: "Menor precio" selected, no orden in any link but the other sorts, no note, as before (AC 27)', async () => {
      const html = await render(OIL, {});
      expect(selectedOf(html)).toEqual(['precio-asc']);
      expect(withoutSortLinks(html)).not.toMatch(/orden=/);
      expect(sortLinks(html).map((link) => link.href)).toEqual([
        `/categoria/${OIL}`,
        `/categoria/${OIL}?orden=precio-litro`,
        `/categoria/${OIL}?orden=precio-desc`,
        `/categoria/${OIL}?orden=nombre`,
      ]);
      expect(countOf(html, 'data-testid="category-sort-note"')).toBe(0);
      const hrefs = hrefsTo(withoutSortLinks(html), OIL);
      expect(hrefs.length).toBeGreaterThan(0);
      for (const href of hrefs) expect(href).not.toContain('orden');
    });

    it('selects "Menor precio por litro" and lists the rows with a volume first, the rows with none last, with the note (AC 26, 33, 36)', async () => {
      const html = await render(OIL, { orden: 'precio-litro' });
      expect(selectedOf(html)).toEqual(['precio-litro']);
      expect(countOf(html, 'data-testid="category-sort-note"')).toBe(1);
      expect(html).toMatch(new RegExp(`data-testid="category-sort-note"[^>]*>${messages.Category.sortNoVolumeNote.replace('.', '\\.')}<`));
      // 24 rows on page 1: every one with a volume, so every one carries a figure (30 products, 5 hold no volume).
      expect(countOf(html, 'data-testid="card-price-per-litre"')).toBe(24);
    });

    it('carries the value on every link of the page that carries a sort: the options, the pagination, the strip and "Borrar filtros"; the sort links keep the selection (AC 26)', async () => {
      const bare = await render(OIL, { orden: 'precio-litro' });
      const barePagination = hrefsTo(bare, OIL).filter((href) => href.includes('pagina='));
      expect(barePagination.length).toBeGreaterThan(0);
      for (const href of barePagination) expect(href).toContain('orden=precio-litro');

      const html = await render(OIL, { orden: 'precio-litro', marca: 'castrol', viscosidad: '5w-30' });
      const hrefs = hrefsTo(withoutSortLinks(html), OIL);
      expect(hrefs.length).toBeGreaterThan(8);
      // Every listing link of the page keeps the sort; the options of a group, the strip's chips and "Borrar filtros" among them.
      for (const href of hrefs) expect(href, href).toContain('orden=precio-litro');
      expect(html).toMatch(/href="\/categoria\/aceite-de-motor\?orden=precio-litro"[^>]*data-testid="filter-remove-all"/);
      expect(countOf(html, 'data-testid="filter-active-remove"')).toBe(2);
      // The sort links keep the brand and the selection, each with its own sort and no pagina.
      expect(sortLinks(html).map((link) => link.href)).toEqual([
        `/categoria/${OIL}?marca=castrol&viscosidad=5w-30`,
        `/categoria/${OIL}?marca=castrol&viscosidad=5w-30&orden=precio-litro`,
        `/categoria/${OIL}?marca=castrol&viscosidad=5w-30&orden=precio-desc`,
        `/categoria/${OIL}?marca=castrol&viscosidad=5w-30&orden=nombre`,
      ]);
    });

    it('drops pagina on a change of selection, as under every sort, and keeps the sort (AC 26)', async () => {
      const html = await render(OIL, { orden: 'precio-litro', pagina: '2' });
      const optionLinks = [...html.matchAll(/href="(\/categoria\/aceite-de-motor\?[^"]*)"[^>]*data-testid="filter-option"/g)].map((match) => match[1].replace(/&amp;/g, '&'));
      expect(optionLinks.length).toBeGreaterThan(0);
      for (const href of optionLinks) {
        expect(href).toContain('orden=precio-litro');
        expect(href).not.toContain('pagina');
      }
    });

    it('carries the car with the sort and groups by fit first, with no change to the sort links (AC 26, 34)', async () => {
      const html = await render(OIL, { orden: 'precio-litro' }, { 'x-car-slug': VEHICLE_CATALOGUE[0].slug });
      expect(selectedOf(html)).toEqual(['precio-litro']);
      for (const href of hrefsTo(withoutSortLinks(html), OIL)) expect(href).toContain('orden=precio-litro');
    });

    it('draws no note when every listed product holds a volume, though the sort is the per-litre one (AC 37)', async () => {
      const html = await render(OIL, { orden: 'precio-litro', volumen: '4000' });
      expect(selectedOf(html)).toEqual(['precio-litro']);
      expect(countOf(html, 'data-testid="category-card"')).toBeGreaterThan(0);
      expect(countOf(html, 'data-testid="category-sort-note"')).toBe(0);
    });

    it('draws no note on any other sort, though some products hold no volume (AC 37)', async () => {
      for (const orden of ['precio-asc', 'precio-desc', 'nombre', undefined]) {
        expect(countOf(await render(OIL, { orden }), 'data-testid="category-sort-note"'), String(orden)).toBe(0);
      }
    });

    it('draws a figure only on rows holding a volume and no line, dash or gap on the others (AC 15)', async () => {
      const html = await render(OIL, { orden: 'precio-litro', pagina: '2' });
      // Page 2 of 30 holds six rows: one with a volume and the five with none.
      expect(countOf(html, 'data-testid="category-card"')).toBe(6);
      expect(countOf(html, 'data-testid="card-price-per-litre"')).toBe(1);
      expect(html).not.toMatch(/n\/d|>—<|>-<|null|undefined/);
    });
  });

  describe('on the other categories', () => {
    beforeAll(async () => {
      await resetDatabase();
      const feed = await insertFeed((await insertShop()).id);
      const filter = await filterTarget();
      for (const [slug, price] of [['filtro-a', 900], ['filtro-b', 500], ['filtro-c', 2500]] as const) {
        await insertListedProduct({ slug, title: slug, prices: [price], categoryId: filter.id, feedId: feed, brand: 'Bosch' });
      }
      await insertOilProduct({ slug: 'aceite-a', brand: 'Castrol', volumeMl: 4000, prices: [3000], feedId: feed });
      await insertOilProduct({ slug: 'aceite-b', brand: 'Castrol', volumeMl: null, prices: [2000], feedId: feed });
    });

    it.each(['filtros-de-aceite', 'mantenimiento-del-coche'])('%s offers the original three, in order, and no per-litre option (AC 25)', async (slug) => {
      const html = await render(slug, {});
      expect(optionsOf(html)).toEqual([
        ['precio-asc', messages.Category.sortPriceAsc],
        ['precio-desc', messages.Category.sortPriceDesc],
        ['nombre', messages.Category.sortName],
      ]);
      expect(html).not.toContain(messages.Category.sortPricePerLitre);
    });

    it.each(['filtros-de-aceite', 'mantenimiento-del-coche'])('draws %s with precio-litro exactly as with no orden: the default order, "Menor precio" selected, no note (AC 28)', async (slug) => {
      const requested = await render(slug, { orden: 'precio-litro' });
      expect(selectedOf(requested)).toEqual(['precio-asc']);
      expect(countOf(requested, 'data-testid="category-sort-note"')).toBe(0);
      expect(requested).toBe(await render(slug, {}));
      expect(requested).toBe(await render(slug, { orden: 'zzz' }));
    });

    it('draws the tags and the figure on the oil row of the root and nothing new on the filter rows beside it (AC 6)', async () => {
      const html = await render('mantenimiento-del-coche', {});
      expect(countOf(html, 'data-testid="category-card"')).toBe(5);
      // One oil row holds a volume, one holds none: a figure and a tag line on the first only.
      expect(countOf(html, 'data-testid="card-price-per-litre"')).toBe(1);
      expect(countOf(html, 'data-testid="card-tags"')).toBe(1);
      expect(html).toContain(`4${NBSP}L`);
    });

    it('draws no tag and no figure on a filter category, whatever the product stores (AC 6)', async () => {
      const html = await render('filtros-de-aceite', {});
      expect(countOf(html, 'data-testid="card-tags"')).toBe(0);
      expect(countOf(html, 'data-testid="card-price-per-litre"')).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
// What a page opened with the new value tells search engines (AC 47).
// ---------------------------------------------------------------------------

describe('canonical and noindex under orden=precio-litro (AC 47)', () => {
  type Metadata = { alternates?: { canonical?: string }; robots?: unknown };
  beforeAll(async () => {
    await resetDatabase();
    const feed = await insertFeed((await insertShop()).id, { isDemo: false });
    await insertOilProduct({ slug: 'a', brand: 'Castrol', volumeMl: 4000, prices: [3000], feedId: feed });
    await insertOilProduct({ slug: 'b', brand: 'Castrol', volumeMl: null, prices: [2000], feedId: feed });
  });

  async function metadataFor(searchParams: Record<string, string>, headers: Record<string, string> = {}): Promise<Metadata> {
    startRequest(headers);
    const mod = await import('../../src/app/(public)/categoria/[slug]/page');
    return (await mod.generateMetadata({ params: Promise.resolve({ slug: OIL }), searchParams: Promise.resolve(searchParams) })) as Metadata;
  }

  const origin = process.env.SITE_URL?.replace(/\/$/, '') ?? '';

  it('points the canonical at the page without the sort, as for every other sort', async () => {
    expect(origin).not.toBe('');
    for (const searchParams of [{ orden: 'precio-litro' }, { orden: 'precio-litro', marca: 'castrol' }, { orden: 'precio-litro', volumen: '4000' }] as Record<string, string>[]) {
      expect((await metadataFor(searchParams)).alternates?.canonical, JSON.stringify(searchParams)).toBe(`${origin}/categoria/${OIL}`);
    }
  });

  it('keeps only pagina in the canonical beside the new value', async () => {
    const feed = await insertFeed((await insertShop()).id);
    for (let index = 0; index < 26; index += 1) {
      await insertOilProduct({ slug: `extra-${index}`, brand: 'Shell', volumeMl: 4000, prices: [1000 + index], feedId: feed });
    }
    expect((await metadataFor({ orden: 'precio-litro', pagina: '2' })).alternates?.canonical).toBe(`${origin}/categoria/${OIL}?pagina=2`);
  });

  it('carries no canonical and a noindex for a page opened with a car, whatever the sort (S5.7)', async () => {
    const metadata = await metadataFor({ orden: 'precio-litro' }, { 'x-car-slug': VEHICLE_CATALOGUE[0].slug });
    expect(metadata.alternates?.canonical).toBeUndefined();
    expect(metadata.robots).toMatchObject({ index: false });
  });
});
