import { eq, sql } from 'drizzle-orm';

import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { getDb } from '@/db/client';
import { clicks, feedCategoryMappings, feeds, networks, offers } from '@/db/schema';

import {
  addressOf,
  defaultCategoryId,
  insertCategoryMapping,
  insertFitment,
  insertOffer,
  insertProduct,
  insertShop,
  storedAddress,
  vehicleIdBySlug,
} from './catalogue';
import { assertTestDatabase } from './db';
import { allRows } from './hide';

// Support for the S3.9 feed-delete tests (T3.9.3): a feed with every kind of row a delete removes, the rows
// it must leave, and the whole-table snapshot the two are compared by. Every name, address and key is invented.

/** A recognisable key planted in the address of every affiliate feed this support builds (guardrail 5). */
export const DELETE_KEY = 'KEY-SENTINEL-d3l3t3';

export type FeedKind = 'affiliate_network' | 'shop_upload' | 'catalogue_file' | 'collected_file';

let serial = 0;
const next = (): number => {
  serial += 1;
  return serial;
};

export async function insertNetwork(name = `Red de prueba ${next()}`): Promise<number> {
  await assertTestDatabase();
  const [row] = await getDb().insert(networks).values({ name, slug: `red-de-prueba-${next()}` }).returning({ id: networks.id });
  return row.id;
}

/**
 * A feed of any source kind with the one flag a test is about; unapproved and not demo unless it says so. An
 * affiliate feed gets a network of its own and an address carrying `DELETE_KEY`, a file feed a bare file name.
 * The address is stored as the app stores it (US-10.3) and returned as typed. A collected feed is never demo
 * (the table's own check).
 */
export async function insertFeedOfKind(
  shopId: number,
  kind: FeedKind,
  o: { approved?: boolean; demo?: boolean; url?: string; networkId?: number } = {},
): Promise<{ feedId: number; networkId: number | null; url: string }> {
  await assertTestDatabase();
  const n = next();
  const networkId = kind === 'affiliate_network' ? (o.networkId ?? (await insertNetwork())) : null;
  const url =
    o.url ??
    (kind === 'affiliate_network'
      ? `https://feeds-${n}.example:8443/privado/${DELETE_KEY}/catalogo.csv?apikey=${DELETE_KEY}`
      : kind === 'shop_upload'
        ? `subida-${n}.csv`
        : `archivo-${n}.csv`);
  const [row] = await getDb()
    .insert(feeds)
    .values({
      shopId,
      networkId,
      sourceType: kind,
      ...(await storedAddress(shopId, url)),
      isApproved: o.approved ?? false,
      isDemo: o.demo ?? false,
    })
    .returning({ id: feeds.id });
  return { feedId: row.id, networkId, url };
}

/** One click row on an offer, written the way the click log holds it: the offer's own shop and product. */
export async function insertClickOn(offerId: number): Promise<number> {
  await assertTestDatabase();
  const db = getDb();
  const [offer] = await db.select({ productId: offers.productId, feedId: offers.feedId }).from(offers).where(eq(offers.id, offerId));
  const [feed] = await db.select({ shopId: feeds.shopId }).from(feeds).where(eq(feeds.id, offer.feedId));
  const [row] = await db
    .insert(clicks)
    .values({ offerId, shopId: feed.shopId, productId: offer.productId })
    .returning({ id: clicks.id });
  return row.id;
}

/** What `deletableWorld` removes from the feed, as the writer must count it. */
export const WORLD_COUNTS = { offers: 4, mappings: 2, fitments: 3 } as const;

export type DeletableWorld = {
  shopId: number;
  shopName: string;
  feedId: number;
  networkId: number | null;
  /** The address the feed stands for, as typed: never printed anywhere. */
  url: string;
  /** The four offer rows of the feed, one of each state. */
  offerIds: { live: number; hidden: number; inReview: number; removed: number };
  /** The products of those offers, and one of another feed that shares the first. */
  productIds: { oil: number; collected: number; plain: number; onlyRemoved: number; elsewhere: number };
  /** The `feed_category` of the two mapping rows: one mapped, one outside scope. */
  mappingKeys: { mapped: string; outside: string };
  other: { shopId: number; feedId: number; networkId: number; offerIds: number[]; clickId: number };
};

/**
 * A feed the delete would succeed on, holding every kind of row it removes, beside rows it must leave:
 * four offers (live, hidden, in review, removed), two mappings (one mapped, one outside scope) and three
 * fitments; products that are hidden, collected, categorised and carry the five oil attributes; a second
 * shop with an approved feed that shares one product, has a mapping and a fitment of its own, and holds a
 * click; and a second network. The counts are `WORLD_COUNTS`.
 */
export async function deletableWorld(
  o: { kind?: FeedKind; shopApproved?: boolean; shopName?: string } = {},
): Promise<DeletableWorld> {
  const db = getDb();
  const kind = o.kind ?? 'affiliate_network';
  const shop = await insertShop({ isApproved: o.shopApproved ?? false, name: o.shopName });
  const { feedId, networkId, url } = await insertFeedOfKind(shop.id, kind);

  const category = await defaultCategoryId();
  const oil = await insertProduct({
    slug: `borrar-aceite-${next()}`,
    isHidden: true,
    brand: 'Marca Borrar',
    brandNormalised: 'MARCA BORRAR',
    partNumber: 'BB 1',
    partNumberNormalised: 'BB1',
    ean: '2000000000046',
    eanNormalised: '2000000000046',
    attrViscosity: '5W-30',
    attrVolumeMl: 5000,
    attrAcea: ['C3'],
    attrOilType: 'synthetic',
    attrApprovals: ['MB 229.51'],
  });
  const collected = await insertProduct({ slug: `borrar-recopilado-${next()}`, isCollected: true, categoryId: null });
  const plain = await insertProduct({ slug: `borrar-simple-${next()}`, categoryId: category });
  const onlyRemoved = await insertProduct({ slug: `borrar-quitado-${next()}`, categoryId: category });

  const offerIds = {
    live: await insertOffer({ productId: oil.id, feedId, feedCategory: 'Aceites' }),
    hidden: await insertOffer({ productId: collected.id, feedId, isHidden: true }),
    inReview: await insertOffer({ productId: plain.id, feedId, inReview: true }),
    removed: await insertOffer({ productId: onlyRemoved.id, feedId, isRemoved: true }),
  };

  const mappingKeys = { mapped: 'Aceites', outside: 'Fuera de alcance' };
  await insertCategoryMapping(feedId, mappingKeys.mapped, category);
  await db.insert(feedCategoryMappings).values({ feedId, feedCategory: mappingKeys.outside, categoryId: null });

  const [first, second] = [await vehicleIdBySlug(VEHICLE_CATALOGUE[0].slug), await vehicleIdBySlug(VEHICLE_CATALOGUE[1].slug)];
  await insertFitment(oil.id, first, feedId);
  await insertFitment(oil.id, second, feedId);
  await insertFitment(plain.id, first, feedId);

  // What the delete must leave: another shop's approved feed with an offer on the shared product and one of
  // its own, a mapping, a fitment, a click; and a network no deleted feed uses.
  const otherShop = await insertShop({ isApproved: true, name: 'Otra tienda conservada' });
  const otherFeed = await insertFeedOfKind(otherShop.id, 'affiliate_network', { approved: true });
  const elsewhere = await insertProduct({ slug: `borrar-ajeno-${next()}`, categoryId: category });
  const otherOffers = [
    await insertOffer({ productId: oil.id, feedId: otherFeed.feedId, feedCategory: 'Aceites' }),
    await insertOffer({ productId: elsewhere.id, feedId: otherFeed.feedId, feedCategory: 'Aceites' }),
  ];
  await insertCategoryMapping(otherFeed.feedId, 'Aceites', category);
  await insertFitment(elsewhere.id, first, otherFeed.feedId);
  const clickId = await insertClickOn(otherOffers[0]);
  await insertNetwork('Red sin feeds');

  return {
    shopId: shop.id,
    shopName: shop.name,
    feedId,
    networkId,
    url,
    offerIds,
    productIds: { oil: oil.id, collected: collected.id, plain: plain.id, onlyRemoved: onlyRemoved.id, elsewhere: elsewhere.id },
    mappingKeys,
    other: { shopId: otherShop.id, feedId: otherFeed.feedId, networkId: otherFeed.networkId as number, offerIds: otherOffers, clickId },
  };
}

/** Every row of every table a delete must or must not change, whole and in id order, networks included. */
export async function fullSnapshot() {
  await assertTestDatabase();
  return { ...(await allRows()), networks: await getDb().select().from(networks).orderBy(networks.id) };
}

export type Snapshot = Awaited<ReturnType<typeof fullSnapshot>>;

/**
 * The snapshot a delete of `feedId` must leave behind: the feed, its offer rows, its mappings and its fitments
 * gone, and every other row of every table exactly as it was (products, shops, networks, categories, clicks).
 */
export function afterDeleting(before: Snapshot, feedId: number): Snapshot {
  return {
    ...before,
    feeds: before.feeds.filter((row) => row.id !== feedId),
    offers: before.offers.filter((row) => row.feedId !== feedId),
    mappings: before.mappings.filter((row) => row.feedId !== feedId),
    fitments: before.fitments.filter((row) => row.feedId !== feedId),
  };
}

/**
 * Runs `run` while every delete on `table` raises SQLSTATE P0001 with a message that carries every feed
 * address and what is stored for it, so a leak of the failure text into a log or a state shows up. The
 * database cannot open a sealed address, so the addresses go into the trigger as text. It is dropped in `finally`.
 */
export async function withFailingDelete<T>(table: 'offers' | 'feed_category_mappings' | 'fitments' | 'feeds', run: () => Promise<T>): Promise<T> {
  await assertTestDatabase();
  const db = getDb();
  const addresses = (await Promise.all((await db.select().from(feeds)).map(addressOf))).join(',').replaceAll("'", "''");
  await db.execute(
    sql.raw(
      `create function fail_feed_delete() returns trigger language plpgsql as $$ begin raise exception 'boom % %', '${addresses}', (select string_agg(concat_ws(',', url, sealed_url), ',') from feeds) using errcode = 'P0001'; end $$`,
    ),
  );
  await db.execute(sql.raw(`create trigger fail_feed_delete before delete on ${table} for each row execute function fail_feed_delete()`));
  try {
    return await run();
  } finally {
    await db.execute(sql.raw(`drop trigger if exists fail_feed_delete on ${table}`));
    await db.execute(sql.raw('drop function if exists fail_feed_delete()'));
  }
}
