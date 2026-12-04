import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { feeds, offers, products, shops } from '@/db/schema';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { setOfferHidden, setProductHidden } from '@/server/admin/products';
import { CAR_HEADER, PATH_HEADER } from '@/server/car/request';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicCategoryTree } from '@/server/catalogue/category-tree';
import { getHomeCatalogue } from '@/server/catalogue/home-catalogue';
import { countPublicShops } from '@/server/catalogue/shop-count';

import {
  insertCategory,
  insertCollectedFeed,
  insertFeed,
  insertFitment,
  insertListedProduct,
  insertOffer,
  insertProduct,
  insertShop,
  vehicleIdBySlug,
} from '../support/catalogue';
import { fiveTargets, ROOT_SLUG, rootCategory } from '../support/categories';
import { resetDatabase } from '../support/db';
import { BACKSTOP_MODES, stubLocalFlag, type LocalFlagMode } from '../support/local-flag';
import { startRequest } from '../support/next-request';
import { captureQueries } from '../support/query-count';

// S17.4 (ACs 22 to 25, 29, 30, 34 and 36): what the home's two figures count, over a seeded database. The
// products figure is the sum of every group of the category tree (S18.3 ACs 19 to 23; with the fixed tree
// alone that is the root's count); the shops figure is `countPublicShops()`, the number
// of distinct shops with an offer on the site now (D-2), never offers. Every case builds its own small world
// under the fixed category tree's root, so an expected number is read off the world and never off the demo.
// The cases that break something (a hidden offer, an unapproved shop, ...) first assert the unbroken world,
// so none can pass because the world was empty to begin with.

vi.setConfig({ testTimeout: 30_000 });

const hoisted = vi.hoisted(() => ({ shopsFailure: null as Error | null }));

// The shops count is real, except that a test may make it fail (AC 36).
vi.mock('@/server/catalogue/shop-count', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/catalogue/shop-count')>();
  return {
    ...actual,
    countPublicShops: async () => {
      if (hoisted.shopsFailure !== null) throw hoisted.shopsFailure;
      return actual.countPublicShops();
    },
  };
});
// The home page and its car data look their copy up through next-intl/server: the real es-ES messages.
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof createTranslator>[0]),
  };
});
// The selected car comes from the headers the proxy sets; `startRequest` gives the page one.
vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

beforeEach(resetDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
  hoisted.shopsFailure = null;
});
afterAll(closeDb);

type Parts = {
  shop?: { isApproved?: boolean };
  feed?: { isApproved?: boolean };
  product?: Partial<typeof products.$inferInsert>;
  offer?: Partial<typeof offers.$inferInsert>;
};

type Listing = { shopId: number; feedId: number; productId: number; offerId: number };

/** One shop, one feed, one product in `categoryId` and its one offer; every part visible unless `parts` says otherwise. */
async function listing(slug: string, categoryId: number | null, parts: Parts = {}): Promise<Listing> {
  const shop = await insertShop(parts.shop);
  const feedId = await insertFeed(shop.id, parts.feed);
  const product = await insertProduct({ slug, categoryId, ...parts.product });
  const offerId = await insertOffer({ productId: product.id, feedId, ...parts.offer });
  return { shopId: shop.id, feedId, productId: product.id, offerId };
}

/** A second shop with its own feed and one offer on an existing product. */
async function secondShopOn(productId: number, parts: Parts = {}): Promise<Listing> {
  const shop = await insertShop(parts.shop);
  const feedId = await insertFeed(shop.id, parts.feed);
  const offerId = await insertOffer({ productId, feedId, ...parts.offer });
  return { shopId: shop.id, feedId, productId, offerId };
}

/** What the home draws: the two figures, read through the one catalogue call. */
async function figures() {
  return (await getHomeCatalogue()).figures;
}

/** Both numbers, whatever the threshold hides: the products figure and the shops count. */
async function numbers() {
  const home = await getHomeCatalogue();
  return { products: home.figures?.products ?? 0, shops: await countPublicShops() };
}

/**
 * The invented groups of S18.3 (D-16), inserted straight into the database beside the fixed tree: a
 * second group with one new category under it, and a third group that stays empty. Positions after the
 * fixed root's 0, so the tree reads root, second, third.
 */
async function moreGroups() {
  const second = await insertCategory({ slug: 'grupo-de-prueba', name: 'Grupo de prueba', parentId: null, position: 1 });
  const nueva = await insertCategory({ slug: 'categoria-nueva', name: 'Categoría nueva', parentId: second.id });
  const third = await insertCategory({ slug: 'grupo-vacio', name: 'Grupo vacío', parentId: null, position: 2 });
  return { second, nueva, third };
}

/** What the home draws, as plain data: each group's slug, count and tiles, and the figures. */
async function drawn() {
  const home = await getHomeCatalogue();
  return {
    groups: home.tree.map((group) => ({
      slug: group.slug,
      count: group.productCount,
      tiles: group.children.map((child) => [child.slug, child.productCount]),
    })),
    figures: home.figures,
  };
}

type Drawn = Awaited<ReturnType<typeof drawn>>;

describe('the shops count: distinct shops, never offers (ACs 23, 24)', () => {
  it('is zero on an empty catalogue, and the home then has no figures and no tree (AC 33)', async () => {
    expect(await countPublicShops()).toBe(0);
    expect(await getHomeCatalogue()).toEqual({ tree: [], figures: null });
  });

  it('counts a shop with two offers of two products once', async () => {
    const root = await rootCategory();
    const first = await listing('producto-uno', root.id);
    const second = await insertProduct({ slug: 'producto-dos', categoryId: root.id });
    await insertOffer({ productId: second.id, feedId: first.feedId });
    expect(await numbers()).toEqual({ products: 2, shops: 1 });
  });

  it('counts a shop with two offers of one product once', async () => {
    const root = await rootCategory();
    const first = await listing('producto-uno', root.id);
    await insertOffer({ productId: first.productId, feedId: first.feedId });
    expect(await numbers()).toEqual({ products: 1, shops: 1 });
  });

  it('counts a shop with two feeds once', async () => {
    const root = await rootCategory();
    const first = await listing('producto-uno', root.id);
    const secondFeed = await insertFeed(first.shopId);
    const second = await insertProduct({ slug: 'producto-dos', categoryId: root.id });
    await insertOffer({ productId: second.id, feedId: secondFeed });
    expect(await numbers()).toEqual({ products: 2, shops: 1 });
  });

  it('counts each shop once whatever its offers, so the shops are fewer than the offers', async () => {
    const root = await rootCategory();
    const one = await listing('producto-uno', root.id);
    await insertOffer({ productId: one.productId, feedId: one.feedId });
    await insertOffer({ productId: one.productId, feedId: one.feedId });
    await secondShopOn(one.productId);
    await listing('producto-dos', root.id);
    expect(await numbers()).toEqual({ products: 2, shops: 3 });
    const offerRows = await getDb().select({ id: offers.id }).from(offers);
    expect(offerRows).toHaveLength(5);
  });

  it('counts a shop reached by a visible offer although another offer of it is hidden', async () => {
    const root = await rootCategory();
    const one = await listing('producto-uno', root.id);
    const hidden = await insertProduct({ slug: 'producto-dos', categoryId: root.id });
    await insertOffer({ productId: hidden.id, feedId: one.feedId, isHidden: true });
    expect(await numbers()).toEqual({ products: 1, shops: 1 });
  });
});

type Cause = { name: string; level: 'offer' | 'product'; apply: (listed: Listing) => Promise<void> };

const CAUSES: Cause[] = [
  {
    name: 'a hidden offer',
    level: 'offer',
    apply: async ({ offerId }) => void (await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, offerId))),
  },
  {
    name: 'an offer in review',
    level: 'offer',
    apply: async ({ offerId }) => void (await getDb().update(offers).set({ inReview: true }).where(eq(offers.id, offerId))),
  },
  {
    name: 'a removed offer',
    level: 'offer',
    apply: async ({ offerId }) => void (await getDb().update(offers).set({ isRemoved: true }).where(eq(offers.id, offerId))),
  },
  {
    name: 'an unapproved feed',
    level: 'offer',
    apply: async ({ feedId }) => void (await getDb().update(feeds).set({ isApproved: false }).where(eq(feeds.id, feedId))),
  },
  {
    name: 'an unapproved shop',
    level: 'offer',
    apply: async ({ shopId }) => void (await getDb().update(shops).set({ isApproved: false }).where(eq(shops.id, shopId))),
  },
  {
    name: 'a hidden product',
    level: 'product',
    apply: async ({ productId }) =>
      void (await getDb().update(products).set({ isHidden: true }).where(eq(products.id, productId))),
  },
  {
    name: 'an unmapped product',
    level: 'product',
    apply: async ({ productId }) =>
      void (await getDb().update(products).set({ categoryId: null }).where(eq(products.id, productId))),
  },
];

describe('what no figure counts (AC 24, guardrail 1)', () => {
  it.each(CAUSES)('does not count a shop, or its product, reached only through $name', async ({ apply }) => {
    const root = await rootCategory();
    await listing('producto-a', root.id);
    const b = await listing('producto-b', root.id);
    expect(await figures()).toEqual({ products: 2, shops: 2 });

    await apply(b);

    expect(await numbers()).toEqual({ products: 1, shops: 1 });
    // One shop is below the threshold: the home then draws the products figure alone.
    expect(await figures()).toEqual({ products: 1, shops: null });
  });

  it.each(CAUSES.filter(({ level }) => level === 'offer'))(
    'does not count a shop whose offer is $name although its product is public through another shop',
    async ({ apply }) => {
      const root = await rootCategory();
      const a = await listing('compartido', root.id);
      const b = await secondShopOn(a.productId);
      expect(await numbers()).toEqual({ products: 1, shops: 2 });

      await apply(b);

      expect(await numbers()).toEqual({ products: 1, shops: 1 });
    },
  );
});

describe('a second group: what no block and no figure counts (S18.3 AC 21, guardrail 1)', () => {
  /** A: a public product in the root. B: one product in the second group's new category, its one offer. */
  async function twoGroups() {
    const root = await rootCategory();
    const { nueva } = await moreGroups();
    await listing('producto-a', root.id);
    const b = await listing('producto-b', nueva.id);
    expect(await drawn()).toEqual({
      groups: [
        { slug: ROOT_SLUG, count: 1, tiles: [] },
        { slug: 'grupo-de-prueba', count: 1, tiles: [['categoria-nueva', 1]] },
      ],
      figures: { products: 2, shops: 2 },
    });
    return b;
  }

  const ROOT_ONLY: Drawn = { groups: [{ slug: ROOT_SLUG, count: 1, tiles: [] }], figures: { products: 1, shops: null } };

  it.each(CAUSES)('draws no second block and does not count its product when it is reached only through $name', async ({ apply }) => {
    const b = await twoGroups();

    await apply(b);

    expect(await drawn()).toEqual(ROOT_ONLY);
    expect(await numbers()).toEqual({ products: 1, shops: 1 });
  });

  it.each(CAUSES)('draws no block for a product of the group itself reached only through $name', async ({ apply }) => {
    const root = await rootCategory();
    const { second } = await moreGroups();
    await listing('producto-a', root.id);
    const own = await listing('producto-propio', second.id);
    expect((await drawn()).groups.map((group) => group.slug)).toEqual([ROOT_SLUG, 'grupo-de-prueba']);

    await apply(own);

    expect(await drawn()).toEqual(ROOT_ONLY);
  });
});

describe('a second group: collected rows and the local flag (S18.3 AC 22, guardrail 2)', () => {
  /** A: a public product in the root. M: a marked product in the second group's category, its one offer of a collected shop. */
  async function collectedInSecondGroup() {
    const root = await rootCategory();
    const { nueva } = await moreGroups();
    await listing('producto-a', root.id);
    const c = await insertCollectedFeed();
    const m = await insertProduct({ slug: 'producto-m', categoryId: nueva.id, isCollected: true });
    await insertOffer({ productId: m.id, feedId: c.feedId });
  }

  const HIDDEN: Drawn = { groups: [{ slug: ROOT_SLUG, count: 1, tiles: [] }], figures: { products: 1, shops: null } };
  const SHOWN: Drawn = {
    groups: [
      { slug: ROOT_SLUG, count: 1, tiles: [] },
      { slug: 'grupo-de-prueba', count: 1, tiles: [['categoria-nueva', 1]] },
    ],
    figures: { products: 2, shops: 2 },
  };

  const EXPECTED: [LocalFlagMode, Drawn][] = [
    ['off', HIDDEN],
    ['on', SHOWN],
    ...BACKSTOP_MODES.map((mode): [LocalFlagMode, Drawn] => [mode, HIDDEN]),
  ];

  it.each(EXPECTED)('with the flag in mode %s draws and counts %o', async (mode, expected) => {
    await collectedInSecondGroup();
    stubLocalFlag(mode);
    expect(await drawn()).toEqual(expected);
  });
});

describe('collected rows and the local flag (AC 25, guardrail 2)', () => {
  /**
   * A: a hand-written product and shop. U: a hand-written product with an offer of A's shop and one of a
   * collected shop D (reached only through that offer). M: a marked product, its one offer of a collected shop C.
   */
  async function collectedWorld() {
    const root = await rootCategory();
    const a = await listing('producto-a', root.id);
    const u = await insertProduct({ slug: 'producto-u', categoryId: root.id });
    await insertOffer({ productId: u.id, feedId: a.feedId });
    const d = await insertCollectedFeed();
    await insertOffer({ productId: u.id, feedId: d.feedId });
    const c = await insertCollectedFeed();
    const m = await insertProduct({ slug: 'producto-m', categoryId: root.id, isCollected: true });
    await insertOffer({ productId: m.id, feedId: c.feedId });
  }

  const EXPECTED: [LocalFlagMode, { products: number; shops: number }][] = [
    ['off', { products: 2, shops: 1 }],
    ['on', { products: 3, shops: 3 }],
    ...BACKSTOP_MODES.map((mode): [LocalFlagMode, { products: number; shops: number }] => [
      mode,
      { products: 2, shops: 1 },
    ]),
  ];

  it.each(EXPECTED)('counts, with the flag in mode %s, the collected shops and product as %o', async (mode, expected) => {
    await collectedWorld();
    stubLocalFlag(mode);
    expect(await numbers()).toEqual(expected);
  });

  it('draws the figures of the same mode: products from the tree root, shops from the count', async () => {
    await collectedWorld();
    stubLocalFlag('off');
    expect(await figures()).toEqual({ products: 2, shops: null });
    stubLocalFlag('on');
    expect(await figures()).toEqual({ products: 3, shops: 3 });
  });
});

describe('the products figure is the sum of the groups (S17.4 AC 22, S18.3 AC 20, invariant I-1)', () => {
  it('with one group equals the root group of the tree and the number the root category page lists, and leaves the tree untouched', async () => {
    const root = await rootCategory();
    const [aceite, filtroAceite, aire, , habitaculo] = await fiveTargets();
    await listing('p-raiz', root.id);
    const inAceite = await listing('p-aceite', aceite.id);
    await insertOffer({ productId: inAceite.productId, feedId: inAceite.feedId });
    await insertListedProduct({ slug: 'p-aire', prices: [100, 200], categoryId: aire.id });
    // Four products that are not public: hidden, unmapped, an unapproved feed and an unapproved shop.
    await insertListedProduct({ slug: 'p-oculto', prices: [100], categoryId: habitaculo.id, isHidden: true });
    await listing('p-sin-categoria', null);
    await listing('p-feed-no', filtroAceite.id, { feed: { isApproved: false } });
    await listing('p-tienda-no', filtroAceite.id, { shop: { isApproved: false } });

    const home = await getHomeCatalogue();
    expect(home.figures).toEqual({ products: 3, shops: 4 });
    expect(home.tree).toEqual(await getPublicCategoryTree());
    expect(home.tree.map((group) => group.slug)).toEqual([ROOT_SLUG]);
    expect(home.figures?.products).toBe(home.tree[0].productCount);

    const page = await getPublicCategoryPage(ROOT_SLUG, 1, null, 'price-asc');
    expect(page?.productCount).toBe(3);
    expect(page?.categoryProductCount).toBe(3);
  });

  it('with several groups counts every public product of every drawn group once, and an empty group adds nothing (S18.3 ACs 19, 20)', async () => {
    const root = await rootCategory();
    const [aceite] = await fiveTargets();
    const { second, nueva } = await moreGroups();
    await listing('p-raiz', root.id);
    const inAceite = await listing('p-aceite', aceite.id);
    await insertOffer({ productId: inAceite.productId, feedId: inAceite.feedId });
    // Own product of the second group, from two shops; and one in its new category.
    await insertListedProduct({ slug: 'p-grupo', prices: [100, 200], categoryId: second.id });
    await listing('p-nueva', nueva.id);
    // Not public, in the second group: hidden, and from an unapproved feed.
    await insertListedProduct({ slug: 'p-grupo-oculto', prices: [100], categoryId: second.id, isHidden: true });
    await listing('p-nueva-feed-no', nueva.id, { feed: { isApproved: false } });

    expect(await drawn()).toEqual({
      groups: [
        { slug: ROOT_SLUG, count: 2, tiles: [[aceite.slug, 1]] },
        { slug: 'grupo-de-prueba', count: 2, tiles: [['categoria-nueva', 1]] },
      ],
      figures: { products: 4, shops: 5 },
    });
    const home = await getHomeCatalogue();
    expect(home.tree).toEqual(await getPublicCategoryTree());
    const rootPage = await getPublicCategoryPage(ROOT_SLUG, 1, null, 'price-asc');
    const secondPage = await getPublicCategoryPage('grupo-de-prueba', 1, null, 'price-asc');
    expect(rootPage?.categoryProductCount).toBe(2);
    expect(secondPage?.categoryProductCount).toBe(2);
  });

  it('grows when the empty third group gains its first public product, on the next read', async () => {
    const root = await rootCategory();
    const { third } = await moreGroups();
    await listing('p-raiz', root.id);
    expect((await drawn()).figures).toEqual({ products: 1, shops: null });

    await listing('p-tercero', third.id);

    expect(await drawn()).toEqual({
      groups: [
        { slug: ROOT_SLUG, count: 1, tiles: [] },
        { slug: 'grupo-vacio', count: 1, tiles: [] },
      ],
      figures: { products: 2, shops: 2 },
    });
  });

  it('is not made of offers: a product with many offers is one', async () => {
    const root = await rootCategory();
    await insertListedProduct({ slug: 'muchas-ofertas', prices: [100, 200, 300, 400], categoryId: root.id });
    expect(await figures()).toEqual({ products: 1, shops: 4 });
  });
});

describe('the figures are the whole catalogue, whatever car is selected (ACs 29, D-7)', () => {
  const [CAR, OTHER] = VEHICLE_CATALOGUE;

  /** Three products in the root: one that fits CAR, one that fits only another car, one with no data. */
  async function carWorld() {
    const root = await rootCategory();
    const fits = await listing('p-encaja', root.id);
    const noFit = await listing('p-no-encaja', root.id);
    await listing('p-sin-datos', root.id);
    await insertFitment(fits.productId, await vehicleIdBySlug(CAR.slug), fits.feedId);
    await insertFitment(noFit.productId, await vehicleIdBySlug(OTHER.slug), noFit.feedId);
    return { carId: await vehicleIdBySlug(CAR.slug) };
  }

  /** The home as a visitor's request draws it: the figures sentence and every count of the page, as text. */
  async function homeCounts(car: string | null) {
    startRequest(car === null ? {} : { [CAR_HEADER]: car, [PATH_HEADER]: '/' });
    const { default: HomePage } = await import('@/app/(public)/page');
    const html = renderToStaticMarkup(await HomePage());
    const sentence = /<p [^>]*data-testid="home-figures"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1].replace(/<[^>]+>/g, '');
    const counts = [...html.matchAll(/data-testid="(?:home-all-count|category-tile-count)"[^>]*>([^<]*)</g)].map(([, text]) => text);
    return { sentence, counts };
  }

  it('takes no argument, so no car can reach it', () => {
    expect(getHomeCatalogue.length).toBe(0);
    expect(countPublicShops.length).toBe(0);
  });

  it('reads the same before and after a car has fitments, while the listing for that car narrows', async () => {
    const before = await getHomeCatalogue();
    const { carId } = await carWorld();
    const after = await getHomeCatalogue();
    expect(before).toEqual({ tree: [], figures: null });
    expect(after.figures).toEqual({ products: 3, shops: 3 });

    const listed = await getPublicCategoryPage(ROOT_SLUG, 1, null, 'price-asc', carId);
    expect(listed?.productCount).toBe(2);
    expect(listed?.categoryProductCount).toBe(after.figures?.products);
    expect(await getHomeCatalogue()).toEqual(after);
  });

  it('draws the same sentence and the same tile counts with no car, a recognised car and an unrecognised car', async () => {
    await carWorld();
    const none = await homeCounts(null);
    const recognised = await homeCounts(CAR.slug);
    const unrecognised = await homeCounts('coche-que-no-existe');
    expect(none.sentence).toBe('3 productos de 3 tiendas');
    expect(none.counts.length).toBeGreaterThan(0);
    expect(recognised).toEqual(none);
    expect(unrecognised).toEqual(none);
  });

  it('with a second group, draws the same groups, counts and figure sentence for every car (S18.3 AC 23)', async () => {
    await carWorld();
    const { second, nueva } = await moreGroups();
    const fits = await listing('p-grupo-encaja', nueva.id);
    await insertFitment(fits.productId, await vehicleIdBySlug(CAR.slug), fits.feedId);
    await listing('p-grupo-sin-datos', second.id);

    const before = await drawn();
    expect(before.groups.map((group) => [group.slug, group.count])).toEqual([
      [ROOT_SLUG, 3],
      ['grupo-de-prueba', 2],
    ]);
    expect(before.figures).toEqual({ products: 5, shops: 5 });

    const none = await homeCounts(null);
    expect(none.sentence).toBe('5 productos de 5 tiendas');
    expect(await homeCounts(CAR.slug)).toEqual(none);
    expect(await homeCounts('coche-que-no-existe')).toEqual(none);
    expect(await drawn()).toEqual(before);
  });
});

describe('an admin change shows on the next read, with nothing between (AC 30, D-7)', () => {
  /** Two shops, each with one product, the second product in a child category of its own. */
  async function twoShops() {
    const root = await rootCategory();
    const [aceite] = await fiveTargets();
    await listing('producto-a', root.id);
    const b = await listing('producto-b', aceite.id);
    expect(await figures()).toEqual({ products: 2, shops: 2 });
    expect((await getHomeCatalogue()).tree[0].children.map((child) => child.slug)).toEqual([aceite.slug]);
    return b;
  }

  const tileSlugs = async () => (await getHomeCatalogue()).tree[0].children.map((child) => child.slug);

  it('drops a shop and a product when the offer is hidden, and restores them when it is shown again', async () => {
    const b = await twoShops();
    await setOfferHidden(b.offerId, true);
    expect(await figures()).toEqual({ products: 1, shops: null });
    expect(await tileSlugs()).toEqual([]);
    await setOfferHidden(b.offerId, false);
    expect(await figures()).toEqual({ products: 2, shops: 2 });
    expect(await tileSlugs()).toHaveLength(1);
  });

  it('drops a shop and a product when the product is hidden, and restores them when it is shown again', async () => {
    const b = await twoShops();
    await setProductHidden(b.productId, true);
    expect(await figures()).toEqual({ products: 1, shops: null });
    expect(await tileSlugs()).toEqual([]);
    await setProductHidden(b.productId, false);
    expect(await figures()).toEqual({ products: 2, shops: 2 });
  });

  it('drops a shop and a product when its shop is unapproved, and again when its feed is', async () => {
    const b = await twoShops();
    await getDb().update(shops).set({ isApproved: false }).where(eq(shops.id, b.shopId));
    expect(await figures()).toEqual({ products: 1, shops: null });
    await getDb().update(shops).set({ isApproved: true }).where(eq(shops.id, b.shopId));
    expect(await figures()).toEqual({ products: 2, shops: 2 });
    await getDb().update(feeds).set({ isApproved: false }).where(eq(feeds.id, b.feedId));
    expect(await figures()).toEqual({ products: 1, shops: null });
    expect(await tileSlugs()).toEqual([]);
  });

  it('drops and restores a second group and its count when its product or offer is hidden by the admin (S18.3 AC 23)', async () => {
    const root = await rootCategory();
    const { nueva } = await moreGroups();
    await listing('producto-a', root.id);
    const b = await listing('producto-b', nueva.id);
    const groupSlugs = async () => (await getHomeCatalogue()).tree.map((group) => group.slug);
    expect(await groupSlugs()).toEqual([ROOT_SLUG, 'grupo-de-prueba']);
    expect(await figures()).toEqual({ products: 2, shops: 2 });

    await setProductHidden(b.productId, true);
    expect(await groupSlugs()).toEqual([ROOT_SLUG]);
    expect(await figures()).toEqual({ products: 1, shops: null });
    await setProductHidden(b.productId, false);
    expect(await groupSlugs()).toEqual([ROOT_SLUG, 'grupo-de-prueba']);
    expect(await figures()).toEqual({ products: 2, shops: 2 });

    await setOfferHidden(b.offerId, true);
    expect(await groupSlugs()).toEqual([ROOT_SLUG]);
    expect(await figures()).toEqual({ products: 1, shops: null });
    await setOfferHidden(b.offerId, false);
    expect(await figures()).toEqual({ products: 2, shops: 2 });
  });

  it('shows a new shop on the next read', async () => {
    const root = await rootCategory();
    await listing('producto-a', root.id);
    expect(await figures()).toEqual({ products: 1, shops: null });
    await listing('producto-b', root.id);
    expect(await figures()).toEqual({ products: 2, shops: 2 });
  });
});

describe('the cost of the figures (AC 34, D-16)', () => {
  it('is one extra database read on top of the category tree, with at least two shops', async () => {
    const root = await rootCategory();
    await insertListedProduct({ slug: 'uno', prices: [100, 200], categoryId: root.id });
    await insertListedProduct({ slug: 'dos', prices: [300], categoryId: root.id });
    expect(await countPublicShops()).toBeGreaterThanOrEqual(2);

    const tree = await captureQueries(getPublicCategoryTree);
    const home = await captureQueries(getHomeCatalogue);

    expect(tree.queries.length).toBeGreaterThan(0);
    expect(home.queries).toHaveLength(tree.queries.length + 1);
    expect(home.result.tree).toEqual(tree.result);
  });

  it('is exactly one read for the shops count', async () => {
    const root = await rootCategory();
    await insertListedProduct({ slug: 'uno', prices: [100, 200], categoryId: root.id });
    const shopsRead = await captureQueries(countPublicShops);
    expect(shopsRead.queries).toHaveLength(1);
    expect(shopsRead.result).toBe(2);
  });
});

describe('a failing figure read (AC 36)', () => {
  it('rejects the home catalogue call, so the page gives its error page and not a wrong figure', async () => {
    const root = await rootCategory();
    await insertListedProduct({ slug: 'uno', prices: [100, 200], categoryId: root.id });
    expect(await figures()).toEqual({ products: 1, shops: 2 });

    hoisted.shopsFailure = new Error('shops read failed');
    await expect(getHomeCatalogue()).rejects.toThrow('shops read failed');
    startRequest();
    const { default: HomePage } = await import('@/app/(public)/page');
    await expect(HomePage()).rejects.toThrow('shops read failed');
  });

  it('writes no log line of its own when the read fails (AC 53)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      hoisted.shopsFailure = new Error('shops read failed');
      await expect(getHomeCatalogue()).rejects.toThrow();
      expect(error).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      log.mockRestore();
    }
  });
});
