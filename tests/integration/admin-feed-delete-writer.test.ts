import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { categories, feeds, offers, products } from '@/db/schema';
import { listProductsForAdmin, readProductForAdmin } from '@/server/admin/products';
import { createFeed, deleteFeed, listSourcesForAdmin, setFeedApproval, type FeedDeleteResult } from '@/server/admin/sources';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';
import { getSitemapCategorySlugs } from '@/server/catalogue/sitemap';
import { FeedNotRegisteredError, formatImportReport, importExitCode } from '@/server/importer';

import { defaultCategoryId, insertFeed, insertOffer, insertProduct, insertShop, setOfferRemoved } from '../support/catalogue';
import { catalogueCsv, importFromFolder, insertFileFeed, tempCatalogueFolder } from '../support/catalogue-files';
import { sitemapProducts } from '../support/categories';
import { resetDatabase } from '../support/db';
import {
  WORLD_COUNTS,
  afterDeleting,
  deletableWorld,
  fullSnapshot,
  insertClickOn,
  insertFeedOfKind,
  insertNetwork,
  withFailingDelete,
  type FeedKind,
} from '../support/feed-delete';
import { callGo } from '../support/go';
import { untilLockWait, withSecondConnection } from '../support/lock-race';
import { stubLocalFlag } from '../support/local-flag';
import { MAPPED, keyRow } from '../support/matching';
import { stubNetworkOff } from '../support/network-off';
import { pgErrorOf } from '../support/pg-error';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// US-3.9 / T3.9.3, ACs 6 to 10, 12 to 20, 24, 27, 28, 34, 36 to 39: `deleteFeed` against the test database, with
// every row compared as a whole before and after. The role check, the origin, the form and the log are
// admin-feed-delete-action.test.ts. The two lock-wait tests use a second connection held open inside a
// transaction and poll `pg_stat_activity` (tests/support/lock-race.ts): no sleep, no mock.

beforeEach(async () => {
  await resetDatabase();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await closeDb();
});

const deleted = (feedId: number, o: Partial<{ offers: number; mappings: number; fitments: number }> = {}): FeedDeleteResult => ({
  status: 'deleted',
  feedId,
  offers: 0,
  mappings: 0,
  fitments: 0,
  ...o,
});
const refused = (feedId: number, reason: 'demo' | 'clicks' | 'approved' | 'gone'): FeedDeleteResult => ({ status: 'refused', feedId, reason });

const KINDS: FeedKind[] = ['affiliate_network', 'shop_upload', 'catalogue_file', 'collected_file'];

describe('a deletable feed is deleted whatever its kind and its shop, and the result counts what went (AC 6)', () => {
  it.each(KINDS.flatMap((kind) => [true, false].map((shopApproved) => [kind, shopApproved] as const)))(
    'a %s feed of an approved=%s shop: deleted with the counts of its rows, everything else as it was',
    async (kind, shopApproved) => {
      const world = await deletableWorld({ kind, shopApproved });
      const before = await fullSnapshot();

      expect(await deleteFeed(world.feedId)).toEqual(deleted(world.feedId, WORLD_COUNTS));

      expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
    },
  );

  it.each(KINDS)('a %s feed with no offer, no mapping and no fitment is deleted and says zero for each', async (kind) => {
    const shop = await insertShop();
    const { feedId } = await insertFeedOfKind(shop.id, kind);
    const before = await fullSnapshot();

    expect(await deleteFeed(feedId)).toEqual(deleted(feedId, { offers: 0, mappings: 0, fitments: 0 }));

    expect(await fullSnapshot()).toEqual(afterDeleting(before, feedId));
  });
});

describe('a feed that may not be deleted is refused with its reason and nothing changes (AC 7 to 10)', () => {
  type Case = { name: string; demo?: boolean; approved?: boolean; click?: 'live' | 'removed'; reason: 'demo' | 'clicks' | 'approved' };
  const CASES: Case[] = [
    { name: 'approved', approved: true, reason: 'approved' },
    { name: 'demo, not approved', demo: true, reason: 'demo' },
    { name: 'demo and approved', demo: true, approved: true, reason: 'demo' },
    { name: 'a click on a live offer', click: 'live', reason: 'clicks' },
    { name: 'a click on a removed offer only', click: 'removed', reason: 'clicks' },
    { name: 'a click and approved (clicks first)', click: 'live', approved: true, reason: 'clicks' },
    { name: 'a click and demo (demo first)', click: 'live', demo: true, reason: 'demo' },
    { name: 'demo, a click and approved (demo first)', demo: true, click: 'live', approved: true, reason: 'demo' },
  ];

  it.each(CASES)('$name: refused as $reason, every row of every table unchanged, clicks included', async (spec) => {
    const world = await deletableWorld();
    await getDb()
      .update(feeds)
      .set({ isApproved: spec.approved ?? false, isDemo: spec.demo ?? false })
      .where(eq(feeds.id, world.feedId));
    if (spec.click) await insertClickOn(spec.click === 'live' ? world.offerIds.live : world.offerIds.removed);
    const before = await fullSnapshot();

    expect(await deleteFeed(world.feedId)).toEqual(refused(world.feedId, spec.reason));

    expect(await fullSnapshot()).toEqual(before);
    expect(before.clicks.length).toBe(spec.click ? 2 : 1);
  });

  it('a feed with a click on only one of many offers is refused, and the click is the same row after', async () => {
    const world = await deletableWorld();
    const clickId = await insertClickOn(world.offerIds.inReview);
    const before = await fullSnapshot();

    expect((await deleteFeed(world.feedId)).status).toBe('refused');

    const after = await fullSnapshot();
    expect(after.clicks.find((row) => row.id === clickId)).toEqual(before.clicks.find((row) => row.id === clickId));
    expect(after).toEqual(before);
  });

  it('no feed at all is refused as gone, and so is a feed already deleted', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    expect(await deleteFeed(2_000_000_000)).toEqual(refused(2_000_000_000, 'gone'));
    expect(await fullSnapshot()).toEqual(before);

    expect((await deleteFeed(world.feedId)).status).toBe('deleted');
    expect(await deleteFeed(world.feedId)).toEqual(refused(world.feedId, 'gone'));
    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
  });

  it('two deletes at once: one deleted, the other refused as gone, rows removed once', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    const answers = await Promise.all([deleteFeed(world.feedId), deleteFeed(world.feedId)]);

    expect(answers.map((answer) => answer.status).sort()).toEqual(['deleted', 'refused']);
    expect(answers).toContainEqual(deleted(world.feedId, WORLD_COUNTS));
    expect(answers).toContainEqual(refused(world.feedId, 'gone'));
    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
  });
});

describe('what goes and what stays (AC 12 to 17)', () => {
  it('removes the feed, every offer row including the removed one, both kinds of mapping and every fitment', async () => {
    const world = await deletableWorld();
    const db = getDb();

    await deleteFeed(world.feedId);

    expect(await db.select().from(feeds).where(eq(feeds.id, world.feedId))).toEqual([]);
    const left = await fullSnapshot();
    expect(left.offers.filter((row) => row.feedId === world.feedId)).toEqual([]);
    expect(left.mappings.filter((row) => row.feedId === world.feedId)).toEqual([]);
    expect(left.fitments.filter((row) => row.feedId === world.feedId)).toEqual([]);
    expect(left.offers.some((row) => row.id === world.offerIds.removed)).toBe(false);
  });

  it('leaves every product whole: hidden, collected, categorised, with its EAN and its five oil attributes (AC 13)', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    await deleteFeed(world.feedId);

    const after = await fullSnapshot();
    expect(after.products).toEqual(before.products);
    expect(after.products).toHaveLength(5);
    expect(after.products.find((row) => row.id === world.productIds.oil)).toMatchObject({
      isHidden: true,
      ean: '2000000000046',
      attrViscosity: '5W-30',
      attrVolumeMl: 5000,
      attrAcea: ['C3'],
      attrOilType: 'synthetic',
      attrApprovals: ['MB 229.51'],
    });
    expect(after.products.find((row) => row.id === world.productIds.collected)).toMatchObject({ isCollected: true, categoryId: null });
  });

  it("leaves another feed's offers, mappings and fitments, every shop, every network and every click as full rows (AC 14)", async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    await deleteFeed(world.feedId);

    const after = await fullSnapshot();
    expect(after.offers.filter((row) => row.feedId === world.other.feedId)).toEqual(before.offers.filter((row) => row.feedId === world.other.feedId));
    expect(after.offers.filter((row) => row.feedId === world.other.feedId)).toHaveLength(2);
    expect(after.mappings.filter((row) => row.feedId === world.other.feedId)).toHaveLength(1);
    expect(after.fitments.filter((row) => row.feedId === world.other.feedId)).toHaveLength(1);
    expect(after.shops).toEqual(before.shops);
    expect(after.networks).toEqual(before.networks);
    expect(after.clicks).toEqual(before.clicks);
    expect(after.clicks.map((row) => row.id)).toEqual([world.other.clickId]);
  });

  it('a product left with no offer stays in the admin product list and on its admin page, and is on no public reader (AC 15)', async () => {
    const world = await deletableWorld();
    const [plain] = await getDb().select().from(products).where(eq(products.id, world.productIds.plain));
    expect((await readProductForAdmin(world.productIds.plain))?.offers).toHaveLength(1);

    await deleteFeed(world.feedId);

    const detail = await readProductForAdmin(world.productIds.plain);
    expect(detail).toMatchObject({ id: plain.id, slug: plain.slug, hidden: false, publicNow: false, offers: [] });
    const listed = await listProductsForAdmin({ term: '', hiddenOnly: false, page: 1 });
    expect(listed.rows.map((row) => row.id)).toEqual(expect.arrayContaining(Object.values(world.productIds)));
    expect(await getPublicProductBySlug(plain.slug)).toBeNull();
    expect(await sitemapProducts()).not.toContain(plain.slug);
  });

  it("keeps the shop, its other feeds and its approval, and re-derives its demo marker from the feeds left (AC 16)", async () => {
    const shop = await insertShop({ isApproved: true });
    const demo = await insertFeedOfKind(shop.id, 'affiliate_network', { demo: true, approved: true });
    const real = await insertFeedOfKind(shop.id, 'catalogue_file');
    const shopOf = async () => (await listSourcesForAdmin()).find((row) => row.id === shop.id);
    expect(await shopOf()).toMatchObject({ demo: false, approved: true });

    expect(await deleteFeed(real.feedId)).toEqual(deleted(real.feedId));

    const after = await shopOf();
    expect(after).toMatchObject({ demo: true, approved: true });
    expect(after?.feeds.map((feed) => feed.id)).toEqual([demo.feedId]);
  });

  it('the last feed of a shop deleted: the shop is listed with no feed, still approved, and not demo (AC 16)', async () => {
    const shop = await insertShop({ isApproved: true });
    const { feedId } = await insertFeedOfKind(shop.id, 'shop_upload');

    await deleteFeed(feedId);

    const after = (await listSourcesForAdmin()).find((row) => row.id === shop.id);
    expect(after).toMatchObject({ feeds: [], approved: true, demo: false, offerCount: 0, onSiteOfferCount: 0 });
  });

  it('the same address, and the same file name, can be registered again, so the mistake can be corrected (AC 17)', async () => {
    const shop = await insertShop();
    const networkId = await insertNetwork();
    const address = 'https://feeds.example/uno.csv';
    const affiliate = await insertFeedOfKind(shop.id, 'affiliate_network', { url: address, networkId });
    const catalogue = await insertFeedOfKind(shop.id, 'catalogue_file', { url: 'mi-catalogo.csv' });
    const collected = await insertFeedOfKind(shop.id, 'collected_file', { url: 'recopilado.csv' });
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      return data;
    };

    for (const feedId of [affiliate.feedId, catalogue.feedId, collected.feedId]) expect((await deleteFeed(feedId)).status).toBe('deleted');

    const shopId = String(shop.id);
    expect(await createFeed(form({ shopId, networkId: String(networkId), url: address }))).toMatchObject({ status: 'written' });
    expect(await createFeed(form({ source: 'catalogue_file', shopId, fileName: 'mi-catalogo.csv' }))).toMatchObject({ status: 'written' });
    expect(await createFeed(form({ source: 'collected_file', shopId, fileName: 'recopilado.csv' }))).toMatchObject({ status: 'written' });
  });
});

describe('the result counts the rows the delete removed, not the page (AC 24, 27, 28)', () => {
  it('an offer added after the page was read is in the result and not in the page', async () => {
    const world = await deletableWorld();
    const listed = (await listSourcesForAdmin()).flatMap((shop) => shop.feeds).find((feed) => feed.id === world.feedId);
    expect(listed?.offerRowCount).toBe(WORLD_COUNTS.offers);

    await insertOffer({ productId: world.productIds.elsewhere, feedId: world.feedId });
    const result = await deleteFeed(world.feedId);

    expect(result).toEqual(deleted(world.feedId, { offers: WORLD_COUNTS.offers + 1, mappings: WORLD_COUNTS.mappings, fitments: WORLD_COUNTS.fitments }));
  });

  it('offerRowCount counts every offer row of the feed, removed, hidden, in-review and collected ones included, and never less than offerCount', async () => {
    const world = await deletableWorld();
    const bare = await insertFeedOfKind(world.shopId, 'shop_upload');
    const feedOf = async (feedId: number) => (await listSourcesForAdmin()).flatMap((shop) => shop.feeds).find((feed) => feed.id === feedId);

    // Four rows: live, hidden, in review, removed.
    expect(await feedOf(world.feedId)).toMatchObject({ offerRowCount: 4, offerCount: 3 });
    expect(await feedOf(bare.feedId)).toMatchObject({ offerRowCount: 0, offerCount: 0 });
    expect(await feedOf(world.other.feedId)).toMatchObject({ offerRowCount: 2, offerCount: 2 });

    // An import's removal moves the list's count and not this one; a restore moves it back.
    await setOfferRemoved(world.offerIds.live, true);
    expect(await feedOf(world.feedId)).toMatchObject({ offerRowCount: 4, offerCount: 2 });
    await setOfferRemoved(world.offerIds.live, false);
    await setOfferRemoved(world.offerIds.removed, false);
    expect(await feedOf(world.feedId)).toMatchObject({ offerRowCount: 4, offerCount: 4 });

    for (const feed of (await listSourcesForAdmin()).flatMap((shop) => shop.feeds)) {
      expect(feed.offerRowCount, `feed ${feed.id}`).toBeGreaterThanOrEqual(feed.offerCount);
      expect(Number.isInteger(feed.offerRowCount)).toBe(true);
    }
  });
});

describe('a click or an approval that lands mid-delete ends as the same refusal and loses nothing (AC 19, 20)', () => {
  it('a click inserted before the offers delete, committed while it waits, is refused as clicks: nothing removed, the click kept', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    const clickId = await withSecondConnection(async (client) => {
      await client.query('begin');
      // Uncommitted: the writer's own check cannot see it, and it holds a lock on the offer row.
      const inserted = await client.query<{ id: number }>(
        'insert into clicks (offer_id, shop_id, product_id) select o.id, f.shop_id, o.product_id from offers o join feeds f on f.id = o.feed_id where o.id = $1 returning id',
        [world.offerIds.live],
      );
      const pending = deleteFeed(world.feedId);
      // The writer is blocked on that row, so this is the in-flight path and not the pre-check.
      expect(await untilLockWait(pending), 'the delete did not wait on the offer the click holds').toBe(true);
      await client.query('commit');
      expect(await pending).toEqual(refused(world.feedId, 'clicks'));
      return inserted.rows[0].id;
    });

    const after = await fullSnapshot();
    expect(after.clicks.map((row) => row.id)).toEqual([...before.clicks.map((row) => row.id), clickId].sort((a, b) => a - b));
    expect(after.clicks.find((row) => row.id === clickId)).toMatchObject({ offerId: world.offerIds.live });
    expect({ ...after, clicks: before.clicks }).toEqual(before);
  });

  it('an approval committed while the delete waits for the feed row is refused as approved, nothing changed', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    await withSecondConnection(async (client) => {
      await client.query('begin');
      await client.query('update feeds set is_approved = true where id = $1', [world.feedId]);
      const pending = deleteFeed(world.feedId);
      expect(await untilLockWait(pending), 'the delete did not wait on the feed row the approval holds').toBe(true);
      await client.query('commit');
      expect(await pending).toEqual(refused(world.feedId, 'approved'));
    });

    const after = await fullSnapshot();
    expect(after).toEqual({ ...before, feeds: before.feeds.map((row) => (row.id === world.feedId ? { ...row, isApproved: true } : row)) });
  });

  it('an approval that arrives after the delete began waits on the feed row, then finds no feed: the delete stands and the approval answers its own failed', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    const [result, approval] = await withSecondConnection(async (client) => {
      // Holds one offer row of the feed, so the delete (feed row already locked) stops at its offers statement.
      await client.query('begin');
      await client.query('select id from offers where id = $1 for update', [world.offerIds.live]);
      const pending = deleteFeed(world.feedId);
      expect(await untilLockWait(pending), 'the delete did not wait on the held offer').toBe(true);
      const approving = setFeedApproval(world.feedId, true);
      // Two backends wait now: the delete on the offer, the approval on the feed row the delete holds.
      expect(await untilLockWait(Promise.race([pending, approving]), 2), 'the approval did not wait on the feed row').toBe(true);
      await client.query('rollback');
      return Promise.all([pending, approving]);
    });

    expect(result).toEqual(deleted(world.feedId, WORLD_COUNTS));
    expect(approval).toBeNull();
    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
  });
});

describe('a failure part-way changes nothing and is thrown, never answered as a refusal (AC 18)', () => {
  it.each(['offers', 'feed_category_mappings', 'fitments', 'feeds'] as const)('a delete on %s that fails: the writer rejects with the database code and every row is still there', async (table) => {
    const world = await deletableWorld();
    const before = await fullSnapshot();

    const error = await withFailingDelete(table, () => pgErrorOf(deleteFeed(world.feedId)));

    expect(error.code).toBe('P0001');
    expect(await fullSnapshot()).toEqual(before);
  });
});

describe('the delete makes nothing public and approves and un-hides nothing (AC 38, 39)', () => {
  /** What the public readers say now: product pages, a category, search, the sitemap and the status of /go (HEAD: never counted). */
  async function publicState(offerIds: number[]) {
    const db = getDb();
    const everyProduct = await db.select({ id: products.id, slug: products.slug }).from(products).orderBy(products.id);
    const [category] = await db.select({ slug: categories.slug }).from(categories).where(eq(categories.id, await defaultCategoryId()));
    return {
      pages: Object.fromEntries(await Promise.all(everyProduct.map(async (row) => [row.slug, (await getPublicProductBySlug(row.slug)) !== null]))),
      category: (await getPublicCategoryPage(category.slug, 1, null, 'price-asc'))?.productCount ?? null,
      search: await getPublicSearchPage(parseSearchTerm('borrar'), 1),
      sitemapProducts: await sitemapProducts(),
      sitemapCategories: await getSitemapCategorySlugs(),
      go: Object.fromEntries(await Promise.all(offerIds.map(async (id) => [id, (await callGo(id, { method: 'HEAD' })).status]))),
    };
  }

  it.each(['off', 'on'] as const)('every public reader answers the same before and after, with the local flag %s', async (mode) => {
    stubLocalFlag(mode);
    const world = await deletableWorld({ kind: 'collected_file' });
    // Every offer id the world has, probed again after the delete: a deleted offer answers 404 as it did before.
    const probed = (await fullSnapshot()).offers.map((row) => row.id);
    const before = await publicState(probed);

    await deleteFeed(world.feedId);

    expect(await publicState(probed)).toEqual(before);
    // Not vacuous: one kept offer is on the site and the deleted feed's offers are not.
    expect(Object.values(before.pages)).toContain(true);
    expect(before.go[world.other.offerIds[1]]).toBe(302);
    for (const id of Object.values(world.offerIds)) expect(before.go[id]).toBe(404);
  });

  it('every approval and hidden flag of every feed, shop, product and offer left is as it was', async () => {
    const world = await deletableWorld();
    const flags = (rows: Awaited<ReturnType<typeof fullSnapshot>>) => ({
      feeds: rows.feeds.map((row) => [row.id, row.isApproved, row.isDemo]),
      shops: rows.shops.map((row) => [row.id, row.isApproved]),
      products: rows.products.map((row) => [row.id, row.isHidden, row.isCollected]),
      offers: rows.offers.map((row) => [row.id, row.isHidden, row.inReview, row.isRemoved]),
    });
    const before = flags(await fullSnapshot());

    await deleteFeed(world.feedId);

    const after = flags(await fullSnapshot());
    expect(after.shops).toEqual(before.shops);
    expect(after.products).toEqual(before.products);
    expect(after.feeds).toEqual(before.feeds.filter(([id]) => id !== world.feedId));
    expect(after.offers).toEqual(before.offers.filter(([id]) => !Object.values(world.offerIds).includes(id as number)));
  });
});

describe('a collected feed and a file feed follow the same rule and touch no file (AC 36, 37)', () => {
  it.each(['off', 'on'] as const)('a collected feed is deleted with the local flag %s, and its products keep their collected marker', async (mode) => {
    stubLocalFlag(mode);
    const world = await deletableWorld({ kind: 'collected_file' });
    await getDb().update(products).set({ isCollected: true });
    const before = await fullSnapshot();

    expect(await deleteFeed(world.feedId)).toEqual(deleted(world.feedId, WORLD_COUNTS));

    const after = await fullSnapshot();
    expect(after).toEqual(afterDeleting(before, world.feedId));
    expect(after.products.every((row) => row.isCollected)).toBe(true);
  });

  it.each(['catalogue_file', 'collected_file'] as const)('a %s feed deleted leaves a file of its name in a folder with the same bytes and the same mtime', async (kind) => {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'los-tres-delete-'));
    try {
      const shop = await insertShop();
      const { feedId, url } = await insertFeedOfKind(shop.id, kind);
      const file = path.join(folder, url);
      await writeFile(file, catalogueCsv([keyRow('a', { category: MAPPED })]));
      await utimes(file, new Date(86_400_000), new Date(86_400_000));
      const bytes = await readFile(file);
      const mtime = (await stat(file)).mtimeMs;

      expect((await deleteFeed(feedId)).status).toBe('deleted');

      expect(await readFile(file)).toEqual(bytes);
      expect((await stat(file)).mtimeMs).toBe(mtime);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});

describe('an import after a delete knows nothing of the feed (AC 34)', () => {
  beforeEach(() => {
    stubNetworkOff();
  });

  it('prints no line for the deleted feed, keeps the remaining feeds exit code, and --feed <id> now finds no such feed', async () => {
    const { dir, remove } = await tempCatalogueFolder();
    try {
      const shop = await insertShop();
      const kept = await insertFileFeed(shop.id, 'conservado.csv');
      const mistake = await insertFileFeed(shop.id, 'equivocado.csv', { isApproved: false });
      await writeFile(path.join(dir, 'conservado.csv'), catalogueCsv([keyRow('a')]));
      await writeFile(path.join(dir, 'equivocado.csv'), catalogueCsv([keyRow('b')]));
      // Before: the not approved feed is named by --feed, and skipped.
      expect(formatImportReport(await importFromFolder(dir, { feedId: mistake }))).toContain(`feed ${mistake} `);
      expect((await deleteFeed(mistake)).status).toBe('deleted');

      const report = await importFromFolder(dir);

      expect(report.feeds.map((feed) => feed.feedId)).toEqual([kept]);
      expect(formatImportReport(report)).not.toContain(`feed ${mistake} `);
      expect(importExitCode(report)).toBe(0);
      await expect(importFromFolder(dir, { feedId: mistake })).rejects.toBeInstanceOf(FeedNotRegisteredError);
    } finally {
      await remove();
    }
  });
});

describe('a product shared with another feed (AC 13, 14)', () => {
  it('keeps the product and the other feed offer, and loses only the offer of the deleted feed', async () => {
    const shop = await insertShop();
    const mine = await insertFeed(shop.id, { isApproved: false });
    const theirs = await insertFeed((await insertShop()).id);
    const shared = await insertProduct();
    const mineOffer = await insertOffer({ productId: shared.id, feedId: mine });
    const theirOffer = await insertOffer({ productId: shared.id, feedId: theirs });

    expect(await deleteFeed(mine)).toEqual(deleted(mine, { offers: 1 }));

    const left = await getDb().select({ id: offers.id }).from(offers);
    expect(left.map((row) => row.id)).toEqual([theirOffer]);
    expect(left.map((row) => row.id)).not.toContain(mineOffer);
    expect((await getPublicProductBySlug(shared.slug))?.offers).toHaveLength(1);
  });
});
