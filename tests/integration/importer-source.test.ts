import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { feeds } from '@/db/schema';
import { FeedNotRegisteredError, formatImportReport, importExitCode, importFeeds } from '@/server/importer';
import { sealFeedAddress } from '@/server/auth/feed-address';

import { allOffers, allProducts, insertCollectedFeed, insertFeed, insertOffer, insertProduct, insertShop } from '../support/catalogue';
import { insertFileFeed } from '../support/catalogue-files';
import { resetDatabase } from '../support/db';
import { bytesOf, readFeedFixture } from '../support/feeds';
import { stubNetworkOff } from '../support/network-off';

let fetchStub: ReturnType<typeof stubNetworkOff>;

beforeEach(async () => {
  await resetDatabase();
  fetchStub = stubNetworkOff();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

// Guardrail 2: data enters only through a registered feed. The importer takes
// feed ids, never a URL or a path, and a feed is read only once approved.

describe('registered source (guardrail 2, 0007)', () => {
  it('throws FeedNotRegisteredError for a feed id that is not a row and reads nothing', async () => {
    const readSource = vi.fn(async () => bytesOf(readFeedFixture('ean-first.csv')));
    await expect(importFeeds(getDb(), { feedId: 999_999, deps: { readSource } })).rejects.toBeInstanceOf(
      FeedNotRegisteredError,
    );
    expect(readSource).not.toHaveBeenCalled();
    expect(fetchStub).not.toHaveBeenCalled();
    expect(await allProducts()).toEqual([]);
  });

  it('reports an existing but unapproved feed as skipped not_approved without reading it', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id, { url: 'ean-first.csv', isApproved: false });
    const readSource = vi.fn(async () => bytesOf(readFeedFixture('ean-first.csv')));

    const report = await importFeeds(getDb(), { feedId, deps: { readSource } });

    expect(report.feeds).toHaveLength(1);
    expect(report.feeds[0]).toMatchObject({ feedId, outcome: 'skipped', skipReason: 'not_approved' });
    expect(formatImportReport(report)).toContain(`feed ${feedId} "${shop.name}": skipped not_approved`);
    expect(readSource).not.toHaveBeenCalled();
    expect(fetchStub).not.toHaveBeenCalled();
    expect(await allOffers()).toEqual([]);
  });

  it('leaves an unapproved feed out of a plain run entirely', async () => {
    const shop = await insertShop();
    const approved = await insertFeed(shop.id, { url: 'ean-first.csv', isApproved: true });
    const other = await insertShop();
    await insertFeed(other.id, { url: 'ean-second.csv', isApproved: false });
    const readSource = vi.fn(async (feed: { url: string }) => bytesOf(readFeedFixture(feed.url)));

    const report = await importFeeds(getDb(), { deps: { readSource } });

    expect(report.feeds.map((feed) => feed.feedId)).toEqual([approved]);
    expect(readSource).toHaveBeenCalledTimes(1);
  });

  it('serves an https feed through the injected reader, passing the feed row and not a free URL', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id, { url: 'https://feeds.example/f.csv' });
    const readSource = vi.fn(async () => bytesOf(readFeedFixture('ean-first.csv')));

    const report = await importFeeds(getDb(), { deps: { readSource } });

    expect(readSource).toHaveBeenCalledTimes(1);
    expect(readSource).toHaveBeenCalledWith({
      id: feedId,
      url: 'https://feeds.example/f.csv',
      isDemo: false,
      sourceType: 'shop_upload',
    });
    expect(report.feeds[0]).toMatchObject({ outcome: 'imported', offersCreated: 2 });
    expect(fetchStub).not.toHaveBeenCalled();
  });
});

// US-10.3 (T10.3.6), test target 9: the reader gets the address as typed (the case above), and a feed whose
// address cannot be opened fails alone, writes nothing and keeps its offers.
describe('a sealed address the importer cannot open (US-10.3)', () => {
  const ADDRESS = 'https://feeds.example/f.csv?apikey=KEY-SENTINEL-i1';
  const OTHER_KEY = 'otra-clave-de-prueba-0123456789abcdef0123456789';

  /** The feed of the test, with an offer, beside a file feed that needs no key. */
  async function world(columns?: (shopId: number) => Promise<{ url: string; sealedUrl: string | null }>) {
    const shop = await insertShop();
    const values = columns ? await columns(shop.id) : await sealFeedAddress(shop.id, ADDRESS);
    const [{ id: feedId }] = await getDb()
      .insert(feeds)
      .values({ shopId: shop.id, sourceType: 'shop_upload', isApproved: true, ...values })
      .returning({ id: feeds.id });
    await insertOffer({ productId: (await insertProduct()).id, feedId });
    const other = await insertFeed(shop.id, { url: 'ean-first.csv' });
    return { shop, feedId, other };
  }

  async function expectOnlyThatOneFails({ shop, feedId, other }: Awaited<ReturnType<typeof world>>, failure: string) {
    const offersOfIt = async () => (await allOffers()).filter((offer) => offer.feedId === feedId);
    const before = await offersOfIt();
    expect(before).toHaveLength(1);
    const readSource = vi.fn(async (feed: { url: string }) => bytesOf(readFeedFixture(feed.url)));

    const report = await importFeeds(getDb(), { deps: { readSource } });

    expect(readSource.mock.calls.map(([feed]) => feed.url)).toEqual(['ean-first.csv']);
    expect(formatImportReport(report)).toContain(`feed ${feedId} "${shop.name}": failed ${failure}\n`);
    expect(report.feeds.map((feed) => [feed.feedId, feed.outcome])).toEqual([[feedId, 'failed'], [other, 'imported']]);
    expect(importExitCode(report)).toBe(1);
    expect(await offersOfIt()).toEqual(before);
  }

  it.each([
    ['not set', undefined],
    ['too short', 'corta'],
    ['equal to AUTH_SECRET', process.env.AUTH_SECRET],
  ])('fails that feed as key_setting with the key %s, and the others import (AC 26)', async (_label, value) => {
    const feed = await world();
    vi.stubEnv('DATA_ENCRYPTION_KEY', value);
    await expectOnlyThatOneFails(feed, 'key_setting');
  });

  it('fails it as address_unreadable under another key (AC 27)', async () => {
    const feed = await world();
    vi.stubEnv('DATA_ENCRYPTION_KEY', OTHER_KEY);
    await expectOnlyThatOneFails(feed, 'address_unreadable');
  });

  it.each([
    ['a plain address nothing sealed', async () => ({ url: ADDRESS, sealedUrl: null })],
    ['the value of another shop', async (shopId: number) => sealFeedAddress(shopId + 1, ADDRESS)],
  ])('fails it as address_unreadable for %s (AC 27)', async (_label, columns) => {
    await expectOnlyThatOneFails(await world(columns), 'address_unreadable');
  });

  it('skips an unapproved feed before its address is opened, named by --feed or not (AC 28)', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id, { url: ADDRESS, isApproved: false });
    vi.stubEnv('DATA_ENCRYPTION_KEY', undefined);
    expect((await importFeeds(getDb(), { feedId })).feeds).toEqual([expect.objectContaining({ outcome: 'skipped', skipReason: 'not_approved' })]);
    expect((await importFeeds(getDb())).feeds).toEqual([]);
  });

  it('imports demo, catalogue-file and collected-file feeds with no key (AC 3, 28)', async () => {
    const shop = await insertShop();
    await insertFeed(shop.id, { url: 'demo-feed:uno.csv', isDemo: true });
    await insertFileFeed(shop.id, 'catalogo.csv');
    await insertCollectedFeed();
    vi.stubEnv('DATA_ENCRYPTION_KEY', undefined);
    const report = await importFeeds(getDb(), { deps: { readSource: async () => bytesOf(readFeedFixture('ean-first.csv')) } });
    expect(report.feeds.map((feed) => feed.outcome)).toEqual(['imported', 'imported', 'imported']);
  });
});

describe('the real reader refuses what is not a registered https or demo source', () => {
  async function importWithRealReader(url: string, isDemo = false) {
    const shop = await insertShop();
    await insertFeed(shop.id, { url, isDemo });
    return importFeeds(getDb());
  }

  it.each([
    'ftp://shop.example/f.csv',
    'file:///etc/hosts',
    'http://shop.example/f.csv',
    '/etc/hosts',
    'C:\\Windows\\win.ini',
  ])('fails %j as unsupported_url and calls no fetch', async (url) => {
    const report = await importWithRealReader(url, true);
    expect(report.feeds[0]).toMatchObject({ outcome: 'failed', failure: 'unsupported_url' });
    expect(fetchStub).not.toHaveBeenCalled();
    expect(await allOffers()).toEqual([]);
  });

  it('fails a demo-feed: url on a feed that is not marked demo', async () => {
    const report = await importWithRealReader('demo-feed:tienda-demo-uno.csv', false);
    expect(report.feeds[0]).toMatchObject({ outcome: 'failed', failure: 'unsupported_url' });
    expect(await allOffers()).toEqual([]);
  });

  it.each(['demo-feed:../package.json', 'demo-feed:../x.csv', 'demo-feed:sub/x.csv'])(
    'refuses the traversal %j even on a demo feed',
    async (url) => {
      const report = await importWithRealReader(url, true);
      expect(report.feeds[0]).toMatchObject({ outcome: 'failed', failure: 'unsupported_url' });
    },
  );

  it('fetches an https feed with the stubbed global fetch and imports the text it returns', async () => {
    fetchStub.mockResolvedValueOnce(new Response(readFeedFixture('ean-first.csv'), { status: 200 }));
    const report = await importWithRealReader('https://feeds.example/f.csv');
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(report.feeds[0]).toMatchObject({ outcome: 'imported', offersCreated: 2 });
  });

  it('fails a feed whose fetch errors as fetch_failed', async () => {
    const report = await importWithRealReader('https://feeds.example/f.csv');
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(report.feeds[0]).toMatchObject({ outcome: 'failed', failure: 'fetch_failed' });
  });
});
