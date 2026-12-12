import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { categories, feeds, offers, products, shops } from '@/db/schema';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { setOfferHidden, setProductHidden } from '@/server/admin/products';
import { CAR_HEADER, PATH_HEADER } from '@/server/car/request';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicCategoryTree } from '@/server/catalogue/category-tree';
import { getHomeCatalogue } from '@/server/catalogue/home-catalogue';
import { getOilChange } from '@/server/catalogue/oil-change';
import type { OilChangeBlock } from '@/server/catalogue/oil-change-block';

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
import { unusedPort } from '../support/net';
import { startRequest } from '../support/next-request';
import { captureQueries } from '../support/query-count';

// S17.4, S18.3 and S19.3 (ACs 10, 11, 13, 51): what the home's figures, cards and chips count, over a seeded
// database. The products figure is the sum of every group of the category tree (S18.3 ACs 19 to 23; with the
// fixed tree alone that is the root's count) and the groups figure is the number of groups the tree draws, one
// card each (S19.3 C1). The figures sentence and its shops figure are gone (S19.3 AC 41), so the home read is
// the tree read alone. Every case builds its own small world under the fixed
// category tree's root, so an expected number is read off the world and never off the demo. The cases that
// break something (a hidden offer, an unapproved shop, ...) first assert the unbroken world, so none can pass
// because the world was empty to begin with.

vi.setConfig({ testTimeout: 30_000 });

const hoisted = vi.hoisted(() => ({ treeFailure: null as Error | null }));

// The category tree is real, except that a test may make it fail (S17.4 AC 36, S19.3 B4).
vi.mock('@/server/catalogue/category-tree', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/catalogue/category-tree')>();
  return {
    ...actual,
    getPublicCategoryTree: async () => {
      if (hoisted.treeFailure !== null) throw hoisted.treeFailure;
      return actual.getPublicCategoryTree();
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
  hoisted.treeFailure = null;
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

/**
 * What the home draws, as plain data: each card's slug, count and chips, and the figures. Every read also
 * checks the subline against the cards: N is the sum of the cards' counts and G the number of cards
 * (S19.3 AC 10).
 */
async function drawn() {
  const home = await getHomeCatalogue();
  const groups = home.tree.map((group) => ({
    slug: group.slug,
    count: group.productCount,
    tiles: group.children.map((child) => [child.slug, child.productCount]),
  }));
  if (groups.length > 0) {
    expect(home.figures?.products).toBe(groups.reduce((sum, group) => sum + group.count, 0));
    expect(home.figures?.groups).toBe(groups.length);
  }
  return { groups, figures: home.figures };
}

type Drawn = Awaited<ReturnType<typeof drawn>>;

describe('an empty catalogue (AC 33)', () => {
  it('has no figures and no tree', async () => {
    expect(await getHomeCatalogue()).toEqual({ tree: [], figures: null });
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

describe('what no figure counts (S17.4 AC 24, S19.3 AC 11, guardrail 1)', () => {
  it.each(CAUSES)('does not count a product reached only through $name', async ({ apply }) => {
    const root = await rootCategory();
    await listing('producto-a', root.id);
    const b = await listing('producto-b', root.id);
    expect(await figures()).toEqual({ products: 2, groups: 1 });

    await apply(b);

    expect(await figures()).toEqual({ products: 1, groups: 1 });
  });

  it.each(CAUSES.filter(({ level }) => level === 'offer'))(
    'keeps counting a product whose offer at one shop is $name while another shop still lists it',
    async ({ apply }) => {
      const root = await rootCategory();
      const a = await listing('compartido', root.id);
      const b = await secondShopOn(a.productId);
      expect((await figures())?.products).toBe(1);

      await apply(b);

      expect((await figures())?.products).toBe(1);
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
      figures: { products: 2, groups: 2 },
    });
    return b;
  }

  const ROOT_ONLY: Drawn = { groups: [{ slug: ROOT_SLUG, count: 1, tiles: [] }], figures: { products: 1, groups: 1 } };

  it.each(CAUSES)('draws no second block and does not count its product when it is reached only through $name', async ({ apply }) => {
    const b = await twoGroups();

    await apply(b);

    expect(await drawn()).toEqual(ROOT_ONLY);
    expect((await figures())?.products).toBe(1);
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

  const HIDDEN: Drawn = { groups: [{ slug: ROOT_SLUG, count: 1, tiles: [] }], figures: { products: 1, groups: 1 } };
  const SHOWN: Drawn = {
    groups: [
      { slug: ROOT_SLUG, count: 1, tiles: [] },
      { slug: 'grupo-de-prueba', count: 1, tiles: [['categoria-nueva', 1]] },
    ],
    figures: { products: 2, groups: 2 },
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

  const EXPECTED: [LocalFlagMode, number][] = [
    ['off', 2],
    ['on', 3],
    ...BACKSTOP_MODES.map((mode): [LocalFlagMode, number] => [mode, 2]),
  ];

  it.each(EXPECTED)('counts, with the flag in mode %s, the collected product as %o', async (mode, expected) => {
    await collectedWorld();
    stubLocalFlag(mode);
    expect((await figures())?.products).toBe(expected);
  });

  it('draws the figures of the same mode, from the tree only', async () => {
    await collectedWorld();
    stubLocalFlag('off');
    expect(await figures()).toEqual({ products: 2, groups: 1 });
    stubLocalFlag('on');
    expect(await figures()).toEqual({ products: 3, groups: 1 });
  });
});

describe('three groups: what no card, chip or figure counts (S19.3 ACs 10, 11, 13, guardrails 1 and 2)', () => {
  /**
   * Root: one public product in the root and one in aceite-de-motor (a chip). Second group: one in its new
   * category. Third group, with a category of its own: its only product is B, so every part of the third card
   * comes from B alone.
   */
  async function threeGroups() {
    const root = await rootCategory();
    const [aceite] = await fiveTargets();
    const { second, nueva, third } = await moreGroups();
    const tercera = await insertCategory({ slug: 'categoria-tercera', name: 'Categoría tercera', parentId: third.id });
    await listing('p-raiz', root.id);
    await listing('p-aceite', aceite.id);
    await listing('p-nueva', nueva.id);
    return { aceite, second, tercera };
  }

  const twoCards = (aceite: string): Drawn => ({
    groups: [
      { slug: ROOT_SLUG, count: 2, tiles: [[aceite, 1]] },
      { slug: 'grupo-de-prueba', count: 1, tiles: [['categoria-nueva', 1]] },
    ],
    figures: { products: 3, groups: 2 },
  });

  it.each(CAUSES)('draws no third card and no chip, and counts nothing, for a product reached only through $name', async ({ apply }) => {
    const { aceite, tercera } = await threeGroups();
    const b = await listing('p-tercera', tercera.id);
    expect(await drawn()).toEqual({
      groups: [
        { slug: ROOT_SLUG, count: 2, tiles: [[aceite.slug, 1]] },
        { slug: 'grupo-de-prueba', count: 1, tiles: [['categoria-nueva', 1]] },
        { slug: 'grupo-vacio', count: 1, tiles: [['categoria-tercera', 1]] },
      ],
      figures: { products: 4, groups: 3 },
    });

    await apply(b);

    expect(await drawn()).toEqual(twoCards(aceite.slug));
  });

  const EXPECTED: [LocalFlagMode, 'three' | 'two'][] = [
    ['off', 'two'],
    ['on', 'three'],
    ...BACKSTOP_MODES.map((mode): [LocalFlagMode, 'three' | 'two'] => [mode, 'two']),
  ];

  it.each(EXPECTED)('with the flag in mode %s, a third group whose only product is collected draws %s cards', async (mode, cards) => {
    const { aceite, tercera } = await threeGroups();
    const c = await insertCollectedFeed();
    const m = await insertProduct({ slug: 'p-recolectado', categoryId: tercera.id, isCollected: true });
    await insertOffer({ productId: m.id, feedId: c.feedId });
    stubLocalFlag(mode);

    const expected =
      cards === 'two'
        ? twoCards(aceite.slug)
        : {
            groups: [...twoCards(aceite.slug).groups, { slug: 'grupo-vacio', count: 1, tiles: [['categoria-tercera', 1]] }],
            figures: { products: 4, groups: 3 },
          };
    expect(await drawn()).toEqual(expected);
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
    expect(home.figures).toEqual({ products: 3, groups: 1 });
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
      figures: { products: 4, groups: 2 },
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
    expect((await drawn()).figures).toEqual({ products: 1, groups: 1 });

    await listing('p-tercero', third.id);

    expect(await drawn()).toEqual({
      groups: [
        { slug: ROOT_SLUG, count: 1, tiles: [] },
        { slug: 'grupo-vacio', count: 1, tiles: [] },
      ],
      figures: { products: 2, groups: 2 },
    });
  });

  it('is not made of offers: a product with many offers is one', async () => {
    const root = await rootCategory();
    await insertListedProduct({ slug: 'muchas-ofertas', prices: [100, 200, 300, 400], categoryId: root.id });
    expect(await figures()).toEqual({ products: 1, groups: 1 });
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

  /**
   * The home as a visitor's request draws it: the subline and every count of the page, as text. The ids are
   * both the S18.3 page's and the S19.3 page's (04-design D6), so the frontend order's markup is read too.
   */
  async function homeCounts(car: string | null) {
    startRequest(car === null ? {} : { [CAR_HEADER]: car, [PATH_HEADER]: '/' });
    const { default: HomePage } = await import('@/app/(public)/page');
    const html = renderToStaticMarkup(await HomePage());
    // The figures sentence is gone with every car (S19.3 AC 41).
    expect(html).not.toContain('data-testid="home-figures"');
    const subline = /<p [^>]*data-testid="home-subline"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1].replace(/<[^>]+>/g, '');
    const counts = [
      ...html.matchAll(/data-testid="(?:home-all-count|home-group-count|category-tile-count|home-department-count)"[^>]*>([^<]*)</g),
    ].map(([, text]) => text);
    return { subline, counts };
  }

  it('takes no argument, so no car can reach it', () => {
    expect(getHomeCatalogue.length).toBe(0);
  });

  it('reads the same before and after a car has fitments, while the listing for that car narrows', async () => {
    const before = await getHomeCatalogue();
    const { carId } = await carWorld();
    const after = await getHomeCatalogue();
    expect(before).toEqual({ tree: [], figures: null });
    expect(after.figures).toEqual({ products: 3, groups: 1 });

    const listed = await getPublicCategoryPage(ROOT_SLUG, 1, null, 'price-asc', carId);
    expect(listed?.productCount).toBe(2);
    expect(listed?.categoryProductCount).toBe(after.figures?.products);
    expect(await getHomeCatalogue()).toEqual(after);
  });

  it('draws the same subline and the same card counts with no car, a recognised car and an unrecognised car (S19.3 AC 33)', async () => {
    await carWorld();
    const none = await homeCounts(null);
    const recognised = await homeCounts(CAR.slug);
    const unrecognised = await homeCounts('coche-que-no-existe');
    expect(none.counts.length).toBeGreaterThan(0);
    expect(recognised).toEqual(none);
    expect(unrecognised).toEqual(none);
  });

  it('with a second group, draws the same groups, counts and subline for every car (S18.3 AC 23, S19.3 AC 33)', async () => {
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
    expect(before.figures).toEqual({ products: 5, groups: 2 });

    const none = await homeCounts(null);
    expect(none.counts.length).toBeGreaterThan(0);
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
    expect(await figures()).toEqual({ products: 2, groups: 1 });
    expect((await getHomeCatalogue()).tree[0].children.map((child) => child.slug)).toEqual([aceite.slug]);
    return b;
  }

  const tileSlugs = async () => (await getHomeCatalogue()).tree[0].children.map((child) => child.slug);

  it('drops a shop and a product when the offer is hidden, and restores them when it is shown again', async () => {
    const b = await twoShops();
    await setOfferHidden(b.offerId, true);
    expect(await figures()).toEqual({ products: 1, groups: 1 });
    expect(await tileSlugs()).toEqual([]);
    await setOfferHidden(b.offerId, false);
    expect(await figures()).toEqual({ products: 2, groups: 1 });
    expect(await tileSlugs()).toHaveLength(1);
  });

  it('drops a shop and a product when the product is hidden, and restores them when it is shown again', async () => {
    const b = await twoShops();
    await setProductHidden(b.productId, true);
    expect(await figures()).toEqual({ products: 1, groups: 1 });
    expect(await tileSlugs()).toEqual([]);
    await setProductHidden(b.productId, false);
    expect(await figures()).toEqual({ products: 2, groups: 1 });
  });

  it('drops a shop and a product when its shop is unapproved, and again when its feed is', async () => {
    const b = await twoShops();
    await getDb().update(shops).set({ isApproved: false }).where(eq(shops.id, b.shopId));
    expect(await figures()).toEqual({ products: 1, groups: 1 });
    await getDb().update(shops).set({ isApproved: true }).where(eq(shops.id, b.shopId));
    expect(await figures()).toEqual({ products: 2, groups: 1 });
    await getDb().update(feeds).set({ isApproved: false }).where(eq(feeds.id, b.feedId));
    expect(await figures()).toEqual({ products: 1, groups: 1 });
    expect(await tileSlugs()).toEqual([]);
  });

  it('drops and restores a second group and its count when its product or offer is hidden by the admin (S18.3 AC 23)', async () => {
    const root = await rootCategory();
    const { nueva } = await moreGroups();
    await listing('producto-a', root.id);
    const b = await listing('producto-b', nueva.id);
    const groupSlugs = async () => (await getHomeCatalogue()).tree.map((group) => group.slug);
    expect(await groupSlugs()).toEqual([ROOT_SLUG, 'grupo-de-prueba']);
    expect(await figures()).toEqual({ products: 2, groups: 2 });

    await setProductHidden(b.productId, true);
    expect(await groupSlugs()).toEqual([ROOT_SLUG]);
    expect(await figures()).toEqual({ products: 1, groups: 1 });
    await setProductHidden(b.productId, false);
    expect(await groupSlugs()).toEqual([ROOT_SLUG, 'grupo-de-prueba']);
    expect(await figures()).toEqual({ products: 2, groups: 2 });

    await setOfferHidden(b.offerId, true);
    expect(await groupSlugs()).toEqual([ROOT_SLUG]);
    expect(await figures()).toEqual({ products: 1, groups: 1 });
    await setOfferHidden(b.offerId, false);
    expect(await figures()).toEqual({ products: 2, groups: 2 });
  });

  it('shows a new product on the next read', async () => {
    const root = await rootCategory();
    await listing('producto-a', root.id);
    expect(await figures()).toEqual({ products: 1, groups: 1 });
    await listing('producto-b', root.id);
    expect(await figures()).toEqual({ products: 2, groups: 1 });
  });
});

describe('the cost of the figures (S17.4 AC 34, D-16; S19.3 AC 51, Q-14)', () => {
  // Changed by design in S19.3: the shops count left the home read, so the read is the tree read alone.
  it('is no database read beyond the category tree, with two shops and two groups', async () => {
    const root = await rootCategory();
    const { nueva } = await moreGroups();
    await insertListedProduct({ slug: 'uno', prices: [100, 200], categoryId: root.id });
    await insertListedProduct({ slug: 'dos', prices: [300], categoryId: nueva.id });

    const tree = await captureQueries(getPublicCategoryTree);
    const home = await captureQueries(getHomeCatalogue);

    expect(tree.queries.length).toBeGreaterThan(0);
    expect(home.queries).toHaveLength(tree.queries.length);
    expect(home.result.tree).toEqual(tree.result);
    expect(home.result.figures).toEqual({ products: 2, groups: 2 });
  });
});

// S19.8 (T19.8.1, ACs 2 to 6, 11, 20, 32): the home's oil-change reader over small worlds of the five starting
// categories. Every expected pick and price is read off the world by hand; the category page with the car is the
// independent oracle (its first `fits` card).
describe('the oil-change reader (S19.8 getOilChange)', () => {
  const [CAR, OTHER] = VEHICLE_CATALOGUE;

  type Fit = 'car' | 'other' | 'none';

  /** A public product in `categoryId`, one offer per price (own shop each unless `shopNames`), fitting as `fit` says. */
  async function part(
    slug: string,
    categoryId: number,
    prices: number[],
    fit: Fit,
    o: { product?: Partial<typeof products.$inferInsert>; shopNames?: string[] } = {},
  ) {
    const product = await insertProduct({ slug, categoryId, ...o.product });
    const offerIds: number[] = [];
    let firstFeed = 0;
    for (const [i, priceCents] of prices.entries()) {
      const shop = await insertShop(o.shopNames?.[i] === undefined ? {} : { name: o.shopNames[i] });
      const feedId = await insertFeed(shop.id);
      if (i === 0) firstFeed = feedId;
      offerIds.push(await insertOffer({ productId: product.id, feedId, priceCents }));
    }
    if (fit !== 'none') await insertFitment(product.id, await vehicleIdBySlug(fit === 'car' ? CAR.slug : OTHER.slug), firstFeed);
    return { productId: product.id, feedId: firstFeed, offerIds };
  }

  const tree = async () => (await getHomeCatalogue()).tree;
  const carId = () => vehicleIdBySlug(CAR.slug);
  /** What the reader picked, part by part, as [key, slug, priceCents, shopName] or [key, null]. */
  const picks = (block: OilChangeBlock | null) =>
    block?.parts.map((p) => (p.product === null ? [p.key, null] : [p.key, p.product.slug, p.product.offer.priceCents, p.product.offer.shopName]));

  /** The oracle: the first card of the part's category page under the car, when it fits. */
  async function oracle(slug: string, vehicleId: number) {
    const card = (await getPublicCategoryPage(slug, 1, null, 'price-asc', vehicleId))?.products[0];
    if (card === undefined || card.fitGroup !== 'fits') return null;
    return { slug: card.slug, priceCents: card.lowestPriceCents, offerId: card.compare.lowestOffer.offerId };
  }

  it('picks the cheapest fitting product of each part, under every visibility rule, and sums the five (ACs 2 to 6, 12)', async () => {
    const [aceite, filtroAceite, aire, combustible, habitaculo] = await fiveTargets();
    // Oil: a cheaper unknown and a cheaper product for another car are not chosen.
    await part('o-sin-datos', aceite.id, [100], 'none');
    await part('o-otro-coche', aceite.id, [150], 'other');
    await part('o-encaja', aceite.id, [2000], 'car', { product: { attrVolumeMl: 4000 } });
    await part('o-encaja-cara', aceite.id, [3000], 'car');
    // Oil filter: a hidden product, a product whose only offer is hidden, one whose only offer is removed; the
    // pick's own cheaper offer is hidden, so its next lowest offer is the one shown.
    await part('f-oculto', filtroAceite.id, [100], 'car', { product: { isHidden: true } });
    const offerHidden = await part('f-oferta-oculta', filtroAceite.id, [200], 'car');
    await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, offerHidden.offerIds[0]));
    const offerRemoved = await part('f-oferta-retirada', filtroAceite.id, [250], 'car');
    await getDb().update(offers).set({ isRemoved: true }).where(eq(offers.id, offerRemoved.offerIds[0]));
    const filter = await part('f-encaja', filtroAceite.id, [300, 900], 'car');
    await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, filter.offerIds[0]));
    // Air filter: a product tie goes to the lower id; its offer tie to the shop name. The volume is not read
    // off the engine-oil filter set.
    await part('a-primero', aire.id, [500, 500], 'car', { shopNames: ['Tienda Zeta', 'Tienda Alfa'], product: { attrVolumeMl: 1000 } });
    await part('a-segundo', aire.id, [500], 'car');
    // Fuel filter: fitments from an unapproved feed, an unapproved shop and a collected feed do not count.
    const viaFeed = await part('c-feed-no', combustible.id, [100], 'none');
    const shopOk = await insertShop();
    const feedNo = await insertFeed(shopOk.id, { isApproved: false });
    await insertFitment(viaFeed.productId, await carId(), feedNo);
    const viaShop = await part('c-tienda-no', combustible.id, [110], 'none');
    const shopNo = await insertShop({ isApproved: false });
    await insertFitment(viaShop.productId, await carId(), await insertFeed(shopNo.id));
    const viaCollected = await part('c-recolectado', combustible.id, [120], 'none');
    await insertFitment(viaCollected.productId, await carId(), (await insertCollectedFeed()).feedId);
    await part('c-encaja', combustible.id, [800], 'car');
    // Cabin filter: a collected product, its fitment from its own collected feed, is absent with the flag on and off.
    const collected = await insertCollectedFeed();
    const marked = await insertProduct({ slug: 'h-recolectado', categoryId: habitaculo.id, isCollected: true });
    await insertOffer({ productId: marked.id, feedId: collected.feedId, priceCents: 100 });
    await insertFitment(marked.id, await carId(), collected.feedId);
    await part('h-encaja', habitaculo.id, [700], 'car');

    const vehicleId = await carId();
    const expected = [
      ['oil', 'o-encaja', 2000, expect.any(String)],
      ['oil-filter', 'f-encaja', 900, expect.any(String)],
      ['air-filter', 'a-primero', 500, 'Tienda Alfa'],
      ['fuel-filter', 'c-encaja', 800, expect.any(String)],
      ['cabin-filter', 'h-encaja', 700, expect.any(String)],
    ];
    for (const mode of ['off', 'on'] as const) {
      stubLocalFlag(mode);
      const block = await getOilChange(vehicleId, await tree());
      expect(picks(block), mode).toEqual(expected);
      expect(block?.sum, mode).toEqual({ state: 'sum', sumCents: 2000 + 900 + 500 + 800 + 700, shopCount: 5 });
      expect(block?.parts.map((p) => p.product?.volumeMl ?? null)).toEqual([4000, null, null, null, null]);
      expect(block?.parts.every((p) => p.hasPublicPage)).toBe(true);
      for (const p of block?.parts ?? []) {
        expect(await oracle(p.categorySlug, vehicleId), p.key).toEqual(
          p.product === null ? null : { slug: p.product.slug, priceCents: p.product.offer.priceCents, offerId: p.product.offer.offerId },
        );
      }
    }
  });

  it('follows admin edits of the tree, reads the public page from the home tree, and gives missing (ACs 11, 13, 20, D3 to D5)', async () => {
    const [aceite, filtroAceite, , combustible, habitaculo] = await fiveTargets();
    const oil = await part('o-encaja', aceite.id, [2500], 'car');
    await part('f-encaja', filtroAceite.id, [600], 'car');
    // aire: empty. habitaculo: public, but nothing fits the car.
    await part('h-otro', habitaculo.id, [700], 'other');
    const fuel = await part('c-encaja', combustible.id, [800], 'car');
    const vehicleId = await carId();

    const pageAnswers = async (block: OilChangeBlock | null) => {
      for (const p of block?.parts ?? []) {
        expect(p.hasPublicPage, p.key).toBe((await getPublicCategoryPage(p.categorySlug, 1, null, 'price-asc')) !== null);
      }
    };

    let block = await getOilChange(vehicleId, await tree());
    expect(picks(block)).toEqual([
      ['oil', 'o-encaja', 2500, expect.any(String)],
      ['oil-filter', 'f-encaja', 600, expect.any(String)],
      ['air-filter', null],
      ['fuel-filter', 'c-encaja', 800, expect.any(String)],
      ['cabin-filter', null],
    ]);
    expect(block?.parts.map((p) => p.hasPublicPage)).toEqual([true, true, false, true, true]);
    expect(block?.sum).toEqual({ state: 'missing' });
    expect(block?.parts[0].product?.volumeMl).toBeNull();
    await pageAnswers(block);

    // Volume: held on the engine-oil set, null once the admin sets the oil category's filter set to none.
    await getDb().update(products).set({ attrVolumeMl: 5000 }).where(eq(products.id, oil.productId));
    expect((await getOilChange(vehicleId, await tree()))?.parts[0].product?.volumeMl).toBe(5000);
    await getDb().update(categories).set({ filterSet: 'none' }).where(eq(categories.id, aceite.id));
    expect((await getOilChange(vehicleId, await tree()))?.parts[0].product?.volumeMl).toBeNull();

    // A renamed category is still read; a removed one leaves its part empty and the other four as they were;
    // a group the admin gives the removed part's address is not read as the part.
    await getDb().update(categories).set({ name: 'Otro nombre' }).where(eq(categories.id, filtroAceite.id));
    await getDb().update(products).set({ categoryId: null }).where(eq(products.id, fuel.productId));
    await getDb().delete(categories).where(eq(categories.id, combustible.id));
    const group = await insertCategory({ slug: combustible.slug, name: 'Grupo', parentId: null, position: 5 });
    await part('g-encaja', group.id, [10], 'car');
    block = await getOilChange(vehicleId, await tree());
    expect(picks(block)).toEqual([
      ['oil', 'o-encaja', 2500, expect.any(String)],
      ['oil-filter', 'f-encaja', 600, expect.any(String)],
      ['air-filter', null],
      ['fuel-filter', null],
      ['cabin-filter', null],
    ]);
    expect(block?.parts.map((p) => p.hasPublicPage)).toEqual([true, true, false, false, true]);
  });

  // D-41 (guardrail 1): the offer the public may not see decides neither the price nor which product wins its part.
  it.each(CAUSES.filter(({ name }) => ['a hidden offer', 'an unapproved feed', 'an unapproved shop'].includes(name)))(
    'does not let a product win its part through $name: the other fitting product is picked, with its own price and shop',
    async ({ apply }) => {
      const [, filtroAceite] = await fiveTargets();
      // The rival's first offer is its visible one, and carries its fitment and its text, so only the cheap offer changes.
      const rival = await part('f-rival', filtroAceite.id, [900], 'car', { shopNames: ['Tienda Rival'] });
      const cheap = await secondShopOn(rival.productId, { offer: { priceCents: 100 } });
      const other = await part('f-elegido', filtroAceite.id, [800], 'car', { shopNames: ['Tienda Elegida'] });
      const vehicleId = await carId();
      const filterPart = async () => (await getOilChange(vehicleId, await tree()))?.parts[1].product;
      // While the cheap offer is public, the rival wins through it.
      expect(await filterPart()).toMatchObject({ slug: 'f-rival', offer: { offerId: cheap.offerId, priceCents: 100 } });

      await apply(cheap);

      expect(await filterPart()).toMatchObject({
        slug: 'f-elegido',
        offer: { offerId: other.offerIds[0], priceCents: 800, shopName: 'Tienda Elegida' },
      });
    },
  );

  it('is null when nothing fits the car', async () => {
    const [aceite] = await fiveTargets();
    await part('o-otro', aceite.id, [2500], 'other');
    await part('o-sin-datos', aceite.id, [2000], 'none');
    expect(await getOilChange(await carId(), await tree())).toBeNull();
  });

  it('answers null and one fixed log line when the read fails, naming no car (AC 32, D-28)', async () => {
    const [aceite] = await fiveTargets();
    await part('o-encaja', aceite.id, [2500], 'car');
    const vehicleId = await carId();
    const groups = await tree();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const port = await unusedPort();
      await closeDb();
      vi.stubEnv('DATABASE_URL', `postgres://nobody:pw@127.0.0.1:${port}/nothing`);
      await expect(getOilChange(vehicleId, groups)).resolves.toBeNull();
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]).toHaveLength(1);
      const line = String(log.mock.calls[0][0]);
      expect(line).toMatch(/^oil-change: failed \([A-Za-z0-9_]+\)$/);
      expect(line).not.toContain(String(vehicleId));
      expect(line).not.toMatch(/aceite|nobody|127\.0\.0\.1|postgres/);
    } finally {
      log.mockRestore();
      vi.unstubAllEnvs();
      await closeDb();
    }
    expect(picks(await getOilChange(vehicleId, await tree()))?.[0]).toEqual(['oil', 'o-encaja', 2500, expect.any(String)]);
  });
});

describe('a failing tree read (S17.4 AC 36, S19.3 B4)', () => {
  it('rejects the home catalogue call, so the page gives its error page and not a wrong figure', async () => {
    const root = await rootCategory();
    await insertListedProduct({ slug: 'uno', prices: [100, 200], categoryId: root.id });
    expect(await figures()).toEqual({ products: 1, groups: 1 });

    hoisted.treeFailure = new Error('tree read failed');
    await expect(getHomeCatalogue()).rejects.toThrow('tree read failed');
    startRequest();
    const { default: HomePage } = await import('@/app/(public)/page');
    await expect(HomePage()).rejects.toThrow('tree read failed');
  });

  it('writes no log line of its own when the read fails (AC 53)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      hoisted.treeFailure = new Error('tree read failed');
      await expect(getHomeCatalogue()).rejects.toThrow();
      expect(error).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      log.mockRestore();
    }
  });
});
