import 'server-only';

import { asc, eq, isNotNull, sql } from 'drizzle-orm';

// Relative on purpose: files in src/server import each other relatively.
import { getDb, type Executor } from '../../db/client';
import {
  clicks,
  feedCategoryMappings,
  feeds,
  fitments,
  networks,
  offers,
  products,
  shops,
} from '../../db/schema';
import { readFeedAddress, sealFeedAddress, type FeedAddressRead } from '../auth/feed-address';
import {
  checkCatalogueFileName,
  displayableFileName,
  type CatalogueFileNameError,
} from '../catalogue-file-name';
import { currentOfferWhere, offerOnSiteWhere } from '../visibility';
import { feedHost } from './feed-host';
import {
  FEED_URL_MAX,
  checkName,
  checkSlug,
  parseId,
  textField,
  type NameError,
  type SlugError,
} from './source-rules';

// The admin's view of networks, shops and feeds, and the only code that writes
// them outside the seed (guardrail 1, S2.3 and S3.1): it creates and edits all
// three tables and sets `shops.is_approved` and `feeds.is_approved`. With
// `feed-host.ts` it is the only admin code that names a feed's address, which
// may embed a network API key (guardrail 5): the address enters here from a
// form and leaves only through `feedHost`, as the `host` of a read. No type
// below has a field for the address itself, and no error object, message or
// form value leaves a writer: it returns fixed codes or throws.
//
// US-10.3: an https address is stored sealed. Both writers of one take its columns
// from `sealFeedAddress`, and the two reads open it only to take its host. A
// feed whose address does not open has no host; approving, deleting and changing
// the network open nothing, so they work for it too.
//
// S3.7: a catalogue-file feed stores a bare file name in the same column. The
// name enters from a form, is checked by `checkCatalogueFileName` before it is
// stored, and leaves only through `displayableFileName` as the `fileName` of a
// read (null for a stored value that is not a name). Registering or editing one
// reads no file and approves nothing: the importer is the only reader of the
// folder, and a file feed is created and edited unapproved (guardrail 1).
//
// S12.2: a collected-file feed is the second file kind. It is created and edited
// by the same two file writers, parameterised by kind. Its kind is set by the
// insert and never by an update: no `.set()` below names the source.
//
// S3.9: `deleteFeed` is the one delete here, and the only code that deletes a
// feed: one feed that is not demo, not approved and never clicked, with its
// offer rows, category mappings and fitment rows, in one transaction. It
// deletes no shop, network, product or click, and records nothing of the delete.

export type AdminFeedSource = 'affiliate_network' | 'shop_upload' | 'catalogue_file' | 'collected_file';

/** The two file kinds: the stored value is a bare file name, never an address (S3.7, S12.2). */
type FileFeedSource = Extract<AdminFeedSource, 'catalogue_file' | 'collected_file'>;

function isFileSource(source: AdminFeedSource): source is FileFeedSource {
  return source === 'catalogue_file' || source === 'collected_file';
}

export type AdminFeed = {
  id: number;
  approved: boolean;
  demo: boolean;
  source: AdminFeedSource;
  /** `networks.id`; null for a shop upload and for a catalogue or collected file. */
  networkId: number | null;
  /** `networks.name`; null when the feed has no network (a shop upload, a catalogue or collected file). */
  networkName: string | null;
  /**
   * The offers this feed has now: every stored offer row except those the last
   * import removed (decision 0018). Hidden, in-review and collected offers are
   * counted, and shop and feed approval are not read (S2.6 D-2). Not "any offer
   * row": /admin/categorias reads its own (category-mappings.ts, D-5).
   */
  offerCount: number;
  /**
   * Of `offerCount`, the offers on the site now: those the public product page
   * lists (`offerOnSiteWhere`, S2.5 meaning), with the local flag read as the
   * public rule reads it. Never above `offerCount`.
   */
  onSiteOfferCount: number;
  /**
   * Every offer row of this feed, those the last import removed included
   * (decision 0018): what a delete would remove (S3.9, AC 24). Never below
   * `offerCount`. Read with the list; no separate request.
   */
  offerRowCount: number;
  /** The host of the stored address, or null when it does not open or cannot be read as one (a demo feed, a file name); always null for a catalogue or collected file, which is never read as an address. */
  host: string | null;
  /** A catalogue or collected file only: the stored file name when it is one by the rule, else null; null for every other source. */
  fileName: string | null;
};

export type AdminShop = {
  id: number;
  name: string;
  slug: string;
  approved: boolean;
  /** Derived (D-8): at least one feed and every feed a demo feed. */
  demo: boolean;
  /** The sum of its feeds' `offerCount`; 0 with no feeds. */
  offerCount: number;
  /** The sum of its feeds' `onSiteOfferCount`; 0 with no feeds. */
  onSiteOfferCount: number;
  /** By id ascending. */
  feeds: AdminFeed[];
};

export type AdminNetwork = {
  id: number;
  name: string;
  slug: string;
  /** Derived (D-8): at least one feed with this network and every one a demo feed. */
  demo: boolean;
};

export type AdminNameSlug = { id: number; name: string; slug: string };

export type AdminFeedEdit =
  | {
      source: 'affiliate_network';
      id: number;
      shopId: number;
      shopName: string;
      /** Affiliate feeds only, so never null here. */
      networkId: number;
      approved: boolean;
      demo: boolean;
      host: string | null;
    }
  | {
      source: FileFeedSource;
      id: number;
      shopId: number;
      shopName: string;
      approved: boolean;
      demo: boolean;
      /** The stored file name when it is one by the rule, else null (shown as unavailable). */
      fileName: string | null;
    };

export type ShopApprovalStored = { shopId: number; approved: boolean };
export type FeedApprovalStored = { feedId: number; approved: boolean; shopApproved: boolean };

export type SourceFieldErrors = {
  name?: NameError;
  slug?: SlugError | 'taken';
  /** None chosen, malformed, or no such shop. */
  shop?: 'required';
  /** None chosen, malformed, or no such network. */
  network?: 'required';
  url?: 'required' | 'invalid' | 'credentials' | 'too_long' | 'duplicate';
  /** A create form with a source that is none of affiliate_network, catalogue_file and collected_file. */
  source?: 'invalid';
  /** Catalogue-file feeds only (S3.7). */
  fileName?: CatalogueFileNameError | 'duplicate';
};

export type SourceWrite =
  /** `unapproved` is true only when updateFeed turned an approved feed unapproved. */
  | { status: 'written'; id: number; unapproved: boolean }
  | { status: 'refused'; errors: SourceFieldErrors }
  /** An edit of an id that does not exist, or of a shop upload feed. */
  | { status: 'missing' };

/** The host of an opened address, or null when it did not open. */
const hostOf = (address: FeedAddressRead): string | null => (address.ok ? feedHost(address.value) : null);

/** One fixed line when a read met an address that does not open: never which feed, and no value (US-10.3, A-14). */
function logUnreadable(address: FeedAddressRead | undefined): void {
  if (!address || address.ok) return;
  const code = address.reason === 'key_setting' ? 'KEY_SETTING' : 'ADDRESS_UNREADABLE';
  console.error(`admin-sources: host unavailable (${code})`);
}

/**
 * Every shop with its feeds and offer counts, shops by name then id. Named
 * columns only. The stored address is selected, opened and turned into its host
 * inside the row loop, and never returned. Addresses that do not open write one
 * log line in all.
 */
export async function listSourcesForAdmin(): Promise<AdminShop[]> {
  const db = getDb();

  const shopRows = await db
    .select({ id: shops.id, name: shops.name, slug: shops.slug, approved: shops.isApproved })
    .from(shops)
    .orderBy(asc(shops.name), asc(shops.id));

  const feedRows = await db
    .select({
      id: feeds.id,
      shopId: feeds.shopId,
      approved: feeds.isApproved,
      demo: feeds.isDemo,
      source: feeds.sourceType,
      networkId: feeds.networkId,
      networkName: networks.name,
      stored: feeds.url,
      sealed: feeds.sealedUrl,
      // Both conditions come from the visibility scope, read on every call
      // (the local flag included); this file names no removed flag (S2.6).
      offerCount: sql<number>`(count(${offers.id}) filter (where ${currentOfferWhere()}))::int`,
      onSiteOfferCount: sql<number>`(count(${offers.id}) filter (where ${offerOnSiteWhere()}))::int`,
      // Every offer row, with no condition: what a delete of the feed removes (S3.9).
      offerRowCount: sql<number>`count(${offers.id})::int`,
    })
    .from(feeds)
    .leftJoin(networks, eq(feeds.networkId, networks.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .leftJoin(offers, eq(offers.feedId, feeds.id))
    .leftJoin(products, eq(offers.productId, products.id))
    .groupBy(feeds.id, networks.name)
    .orderBy(asc(feeds.id));

  const feedsByShop = new Map<number, AdminFeed[]>();
  let unreadable: FeedAddressRead | undefined;
  for (const row of feedRows) {
    // A file feed's stored value is a file name, never an address: it is not opened, and feedHost is not called for it.
    const isFile = isFileSource(row.source);
    const address = isFile
      ? null
      : await readFeedAddress({ shopId: row.shopId, url: row.stored, sealedUrl: row.sealed });
    if (address && !address.ok) unreadable ??= address;
    const feed: AdminFeed = {
      id: row.id,
      approved: row.approved,
      demo: row.demo,
      source: row.source,
      networkId: row.networkId,
      networkName: row.networkName,
      offerCount: Number(row.offerCount),
      onSiteOfferCount: Number(row.onSiteOfferCount),
      offerRowCount: Number(row.offerRowCount),
      host: address && hostOf(address),
      fileName: isFile ? displayableFileName(row.stored) : null,
    };
    const list = feedsByShop.get(row.shopId);
    if (list) list.push(feed);
    else feedsByShop.set(row.shopId, [feed]);
  }
  logUnreadable(unreadable);

  return shopRows.map((shop) => {
    const shopFeeds = feedsByShop.get(shop.id) ?? [];
    return {
      id: shop.id,
      name: shop.name,
      slug: shop.slug,
      approved: shop.approved,
      demo: shopFeeds.length > 0 && shopFeeds.every((feed) => feed.demo),
      offerCount: shopFeeds.reduce((sum, feed) => sum + feed.offerCount, 0),
      onSiteOfferCount: shopFeeds.reduce((sum, feed) => sum + feed.onSiteOfferCount, 0),
      feeds: shopFeeds,
    };
  });
}

/** Every network, by name then id, with the derived demo marker. */
export async function listNetworksForAdmin(): Promise<AdminNetwork[]> {
  const db = getDb();

  const networkRows = await db
    .select({ id: networks.id, name: networks.name, slug: networks.slug })
    .from(networks)
    .orderBy(asc(networks.name), asc(networks.id));

  const feedGroups = await db
    .select({
      networkId: feeds.networkId,
      allDemo: sql<boolean>`bool_and(${feeds.isDemo})`,
    })
    .from(feeds)
    .where(isNotNull(feeds.networkId))
    .groupBy(feeds.networkId);

  const demoByNetwork = new Map<number, boolean>();
  for (const group of feedGroups) {
    if (group.networkId !== null) demoByNetwork.set(group.networkId, group.allDemo === true);
  }

  return networkRows.map((network) => ({
    id: network.id,
    name: network.name,
    slug: network.slug,
    demo: demoByNetwork.get(network.id) ?? false,
  }));
}

export async function getNetworkForEdit(id: number): Promise<AdminNameSlug | null> {
  const rows = await getDb()
    .select({ id: networks.id, name: networks.name, slug: networks.slug })
    .from(networks)
    .where(eq(networks.id, id));
  return rows[0] ?? null;
}

export async function getShopForEdit(id: number): Promise<AdminNameSlug | null> {
  const rows = await getDb()
    .select({ id: shops.id, name: shops.name, slug: shops.slug })
    .from(shops)
    .where(eq(shops.id, id));
  return rows[0] ?? null;
}

/** One affiliate, catalogue-file or collected-file feed for its edit form, or null when the id is unknown or the feed is a shop upload. */
export async function getFeedForEdit(id: number): Promise<AdminFeedEdit | null> {
  const rows = await getDb()
    .select({
      id: feeds.id,
      shopId: feeds.shopId,
      shopName: shops.name,
      networkId: feeds.networkId,
      approved: feeds.isApproved,
      demo: feeds.isDemo,
      source: feeds.sourceType,
      stored: feeds.url,
      sealed: feeds.sealedUrl,
    })
    .from(feeds)
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .where(eq(feeds.id, id));
  const row = rows[0];
  if (!row) return null;
  if (isFileSource(row.source)) {
    return {
      source: row.source,
      id: row.id,
      shopId: row.shopId,
      shopName: row.shopName,
      approved: row.approved,
      demo: row.demo,
      fileName: displayableFileName(row.stored),
    };
  }
  if (row.source !== 'affiliate_network' || row.networkId === null) return null;
  const address = await readFeedAddress({ shopId: row.shopId, url: row.stored, sealedUrl: row.sealed });
  logUnreadable(address);
  return {
    source: 'affiliate_network',
    id: row.id,
    shopId: row.shopId,
    shopName: row.shopName,
    networkId: row.networkId,
    approved: row.approved,
    demo: row.demo,
    host: hostOf(address),
  };
}

// ---------------------------------------------------------------- address

type UrlError = 'required' | 'invalid' | 'credentials' | 'too_long';

/** Any character at or below U+0020, or DEL: blank space and control characters. */
const BLANK_OR_CONTROL = /[\u0000- \u007f]/;

/**
 * The rule of a feed address (AC 16, D-T7), applied to the trimmed input: https
 * only, a host, no user name or password, at most 2048 characters. The address
 * is sealed as typed, never as `url.href`, so a signed query string is not
 * re-encoded. Returns a fixed code, never the value.
 */
function checkFeedUrl(trimmed: string): UrlError | null {
  if (trimmed === '') return 'required';
  if (trimmed.length > FEED_URL_MAX) return 'too_long';
  if (BLANK_OR_CONTROL.test(trimmed)) return 'invalid';
  if (!/^https:\/\//i.test(trimmed)) return 'invalid';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'invalid';
  }
  if (url.protocol !== 'https:' || url.hostname === '') return 'invalid';
  if (url.username !== '' || url.password !== '') return 'credentials';
  return null;
}

/** Whether a driver error (under a Drizzle wrapper or not) is `code` on `constraint`, read from those two fields only. */
function isViolation(error: unknown, expectedCode: string, expectedConstraint: string): boolean {
  const cause = typeof error === 'object' && error !== null ? (error as { cause?: unknown }).cause : undefined;
  const source = cause ?? error;
  if (typeof source !== 'object' || source === null) return false;
  const { code, constraint } = source as { code?: unknown; constraint?: unknown };
  return code === expectedCode && constraint === expectedConstraint;
}

/** A unique violation of the shop-and-address pair: for a sealed address, the same fingerprint (US-10.3). */
function isFeedUrlConflict(error: unknown): boolean {
  return isViolation(error, '23505', 'feeds_shop_id_url_unique');
}

/** The click log's restrict on an offer it references: a click landed on an offer of the feed mid-delete (S3.9, AC 19). */
function isClickRestrict(error: unknown): boolean {
  return isViolation(error, '23503', 'clicks_offer_id_offers_id_fk');
}

async function networkExists(db: Executor, id: number | null): Promise<boolean> {
  if (id === null) return false;
  const rows = await db.select({ id: networks.id }).from(networks).where(eq(networks.id, id));
  return rows.length > 0;
}

async function shopExists(db: Executor, id: number | null): Promise<boolean> {
  if (id === null) return false;
  const rows = await db.select({ id: shops.id }).from(shops).where(eq(shops.id, id));
  return rows.length > 0;
}

// ---------------------------------------------------------------- writers

const written = (id: number, unapproved = false): SourceWrite => ({ status: 'written', id, unapproved });
const refused = (errors: SourceFieldErrors): SourceWrite => ({ status: 'refused', errors });
const MISSING: SourceWrite = { status: 'missing' };

/** Creates a network from `name` and `slug`. Reads no other field. */
export async function createNetwork(form: FormData): Promise<SourceWrite> {
  const name = checkName(textField(form, 'name'));
  const slug = checkSlug(textField(form, 'slug'), 'network');
  const errors: SourceFieldErrors = {};
  if (name.error) errors.name = name.error;
  if (slug.error) errors.slug = slug.error;
  if (Object.keys(errors).length > 0) return refused(errors);

  const rows = await getDb()
    .insert(networks)
    .values({ name: name.value, slug: slug.value })
    .onConflictDoNothing({ target: networks.slug })
    .returning({ id: networks.id });
  return rows[0] ? written(rows[0].id) : refused({ slug: 'taken' });
}

/** Renames a network by `id`. The slug is never read: it is fixed once created. */
export async function updateNetwork(form: FormData): Promise<SourceWrite> {
  const id = parseId(form.get('id'));
  if (id === null) return MISSING;
  const name = checkName(textField(form, 'name'));
  if (name.error) return refused({ name: name.error });

  const rows = await getDb()
    .update(networks)
    .set({ name: name.value })
    .where(eq(networks.id, id))
    .returning({ id: networks.id });
  return rows[0] ? written(rows[0].id) : MISSING;
}

/** Creates an unapproved shop from `name` and `slug`. Reads no other field. */
export async function createShop(form: FormData): Promise<SourceWrite> {
  const name = checkName(textField(form, 'name'));
  const slug = checkSlug(textField(form, 'slug'), 'shop');
  const errors: SourceFieldErrors = {};
  if (name.error) errors.name = name.error;
  if (slug.error) errors.slug = slug.error;
  if (Object.keys(errors).length > 0) return refused(errors);

  const rows = await getDb()
    .insert(shops)
    .values({ name: name.value, slug: slug.value, isApproved: false })
    .onConflictDoNothing({ target: shops.slug })
    .returning({ id: shops.id });
  return rows[0] ? written(rows[0].id) : refused({ slug: 'taken' });
}

/** Renames a shop by `id`. Neither the slug nor the approval is read or touched. */
export async function updateShop(form: FormData): Promise<SourceWrite> {
  const id = parseId(form.get('id'));
  if (id === null) return MISSING;
  const name = checkName(textField(form, 'name'));
  if (name.error) return refused({ name: name.error });

  const rows = await getDb()
    .update(shops)
    .set({ name: name.value })
    .where(eq(shops.id, id))
    .returning({ id: shops.id });
  return rows[0] ? written(rows[0].id) : MISSING;
}

/**
 * Creates an unapproved, non-demo feed. The `source` field picks the kind: absent
 * or empty is an affiliate feed (the S3.1 form posts none), `affiliate_network`,
 * `catalogue_file` and `collected_file` are the three kinds, and any other value
 * is refused with no write. No other field decides anything: approval and demo
 * are never read.
 */
export async function createFeed(form: FormData): Promise<SourceWrite> {
  const raw = form.get('source');
  if (raw === null || raw === '') return createAffiliateFeed(form);
  if (raw === 'affiliate_network') return createAffiliateFeed(form);
  if (raw === 'catalogue_file') return createFileFeed(form, 'catalogue_file');
  if (raw === 'collected_file') return createFileFeed(form, 'collected_file');
  return refused({ source: 'invalid' });
}

/**
 * Creates an unapproved, non-demo file feed of `kind` (catalogue or collected)
 * from `shopId` and `fileName`; `networkId` and `url` are not read. The name is checked by the
 * shared rule and stored as accepted; nothing on disk is looked at (AC 9). A
 * second row for the same shop and name is refused by the unique constraint, so
 * two simultaneous requests make one row.
 */
async function createFileFeed(form: FormData, kind: FileFeedSource): Promise<SourceWrite> {
  const shopId = parseId(form.get('shopId'));
  const name = checkCatalogueFileName(textField(form, 'fileName'));

  return getDb().transaction(async (tx): Promise<SourceWrite> => {
    const errors: SourceFieldErrors = {};
    if (!(await shopExists(tx, shopId))) errors.shop = 'required';
    if (name.error) errors.fileName = name.error;
    if (Object.keys(errors).length > 0 || shopId === null) return refused(errors);

    const rows = await tx
      .insert(feeds)
      .values({
        shopId,
        networkId: null,
        sourceType: kind,
        url: name.value,
        isApproved: false,
        isDemo: false,
      })
      .onConflictDoNothing({ target: [feeds.shopId, feeds.url] })
      .returning({ id: feeds.id });
    return rows[0] ? written(rows[0].id) : refused({ fileName: 'duplicate' });
  });
}

/**
 * Creates an unapproved, non-demo affiliate feed from `shopId`, `networkId` and
 * `url`. Every field is checked before the write and all errors come back at
 * once.
 */
async function createAffiliateFeed(form: FormData): Promise<SourceWrite> {
  const shopId = parseId(form.get('shopId'));
  const networkId = parseId(form.get('networkId'));
  const address = textField(form, 'url').trim();
  const addressError = checkFeedUrl(address);

  return getDb().transaction(async (tx): Promise<SourceWrite> => {
    const errors: SourceFieldErrors = {};
    if (!(await shopExists(tx, shopId))) errors.shop = 'required';
    if (!(await networkExists(tx, networkId))) errors.network = 'required';
    if (addressError) errors.url = addressError;
    if (Object.keys(errors).length > 0 || shopId === null || networkId === null) return refused(errors);

    const rows = await tx
      .insert(feeds)
      .values({
        shopId,
        networkId,
        sourceType: 'affiliate_network',
        ...(await sealFeedAddress(shopId, address)),
        isApproved: false,
        isDemo: false,
      })
      .onConflictDoNothing({ target: [feeds.shopId, feeds.url] })
      .returning({ id: feeds.id });
    return rows[0] ? written(rows[0].id) : refused({ url: 'duplicate' });
  });
}

/**
 * Edits an affiliate feed by `id`: its network, and its address when the feed is
 * not a demo feed and `url` is not empty. Never reads `shopId`. Replacing the
 * address sets it and returns the feed to unapproved in one UPDATE, so no moment
 * exists in which the new address is approved (AC 20). The row is locked first,
 * so `unapproved` is read from the state the UPDATE then changes.
 *
 * The branch is the stored source of the locked row, never a form field. A
 * catalogue-file feed (S3.7) or a collected-file feed (S12.2) reads `fileName`
 * only: the same name, exactly after the trim, writes nothing; a new name is
 * stored and returns the feed to unapproved in one UPDATE (D-7). No branch writes
 * the source, so a feed keeps its kind for as long as it exists (S12.2 AC 5). A
 * shop upload or an unknown id is `missing`.
 */
export async function updateFeed(form: FormData): Promise<SourceWrite> {
  const id = parseId(form.get('id'));
  if (id === null) return MISSING;
  const networkId = parseId(form.get('networkId'));
  // Which field a unique violation is reported on: set from the stored source once the row is locked.
  let conflictField = 'url' as 'url' | 'fileName';

  try {
    return await getDb().transaction(async (tx): Promise<SourceWrite> => {
      const rows = await tx
        .select({
          id: feeds.id,
          shopId: feeds.shopId,
          demo: feeds.isDemo,
          approved: feeds.isApproved,
          source: feeds.sourceType,
          stored: feeds.url,
        })
        .from(feeds)
        .where(eq(feeds.id, id))
        .for('update');
      const feed = rows[0];
      if (!feed) return MISSING;

      if (isFileSource(feed.source)) {
        conflictField = 'fileName';
        const name = checkCatalogueFileName(textField(form, 'fileName'));
        if (name.error) return refused({ fileName: name.error });
        // The same name again changes nothing, and so leaves an approved feed approved.
        if (name.value === feed.stored) return written(id, false);
        // A hand-written https value of a file feed may have been sealed: the name leaves no sealed text behind.
        await tx
          .update(feeds)
          .set({ url: name.value, sealedUrl: null, isApproved: false })
          .where(eq(feeds.id, id));
        return written(id, feed.approved);
      }
      if (feed.source !== 'affiliate_network') return MISSING;

      const errors: SourceFieldErrors = {};
      if (!(await networkExists(tx, networkId))) errors.network = 'required';

      // A demo feed's address is read-only: a crafted field is not even read (AC 22).
      let replacement: string | null = null;
      if (!feed.demo) {
        const address = textField(form, 'url').trim();
        if (address !== '') {
          const addressError = checkFeedUrl(address);
          if (addressError) errors.url = addressError;
          else replacement = address;
        }
      }
      if (Object.keys(errors).length > 0 || networkId === null) return refused(errors);

      await tx
        .update(feeds)
        .set(
          replacement === null
            ? { networkId }
            : { networkId, ...(await sealFeedAddress(feed.shopId, replacement)), isApproved: false },
        )
        .where(eq(feeds.id, id));
      return written(id, feed.approved && replacement !== null);
    });
  } catch (error) {
    if (isFeedUrlConflict(error)) {
      return refused(conflictField === 'fileName' ? { fileName: 'duplicate' } : { url: 'duplicate' });
    }
    throw error;
  }
}

// ---------------------------------------------------------------- approval

/**
 * Sets one shop's approval to `approved` and returns the stored value, or null
 * when no such shop exists. Touches no feed and no other column. Idempotent.
 */
export async function setShopApproval(
  shopId: number,
  approved: boolean,
): Promise<ShopApprovalStored | null> {
  const rows = await getDb()
    .update(shops)
    .set({ isApproved: approved })
    .where(eq(shops.id, shopId))
    .returning({ shopId: shops.id, approved: shops.isApproved });
  return rows[0] ?? null;
}

/**
 * Sets one feed's approval to `approved` and returns the stored value with its
 * shop's stored approval, or null when no such feed exists. One statement;
 * touches no shop and no other column. Idempotent.
 */
export async function setFeedApproval(
  feedId: number,
  approved: boolean,
): Promise<FeedApprovalStored | null> {
  const rows = await getDb()
    .update(feeds)
    .set({ isApproved: approved })
    .from(shops)
    .where(sql`${feeds.id} = ${feedId} and ${feeds.shopId} = ${shops.id}`)
    .returning({ feedId: feeds.id, approved: feeds.isApproved, shopApproved: shops.isApproved });
  return rows[0] ?? null;
}

// ---------------------------------------------------------------- delete

/** Why a feed was not deleted. Order of precedence when several apply: demo, clicks, approved. */
export type FeedDeleteRefusal = 'demo' | 'clicks' | 'approved' | 'gone';

export type FeedDeleteResult =
  | { status: 'deleted'; feedId: number; offers: number; mappings: number; fitments: number }
  | { status: 'refused'; feedId: number; reason: FeedDeleteRefusal };

/**
 * Deletes one feed that is not demo, not approved and has no click on any of
 * its offers, with every offer row (removed included), category mapping and
 * fitment row of it, in one transaction. Touches no product, shop, network or
 * click. Throws on any other database failure (nothing is changed).
 *
 * The feed row is locked first, so an approval, an edit, a mapping save or an
 * import of the feed waits for this to end or ends before it reads (S3.9,
 * 05-design § Transaction). A refusal commits a transaction that wrote
 * nothing. The counts are the rows each delete returned, not the page's.
 */
export async function deleteFeed(feedId: number): Promise<FeedDeleteResult> {
  const refusal = (reason: FeedDeleteRefusal): FeedDeleteResult => ({ status: 'refused', feedId, reason });

  try {
    return await getDb().transaction(async (tx): Promise<FeedDeleteResult> => {
      const rows = await tx
        .select({ id: feeds.id, demo: feeds.isDemo, approved: feeds.isApproved })
        .from(feeds)
        .where(eq(feeds.id, feedId))
        .for('update');
      const feed = rows[0];
      if (!feed) return refusal('gone');
      if (feed.demo) return refusal('demo');

      const clicked = await tx
        .select({ id: clicks.id })
        .from(clicks)
        .innerJoin(offers, eq(clicks.offerId, offers.id))
        .where(eq(offers.feedId, feedId))
        .limit(1);
      if (clicked.length > 0) return refusal('clicks');
      if (feed.approved) return refusal('approved');

      const removedOffers = await tx
        .delete(offers)
        .where(eq(offers.feedId, feedId))
        .returning({ id: offers.id });
      const removedMappings = await tx
        .delete(feedCategoryMappings)
        .where(eq(feedCategoryMappings.feedId, feedId))
        .returning({ id: feedCategoryMappings.id });
      const removedFitments = await tx
        .delete(fitments)
        .where(eq(fitments.feedId, feedId))
        .returning({ id: fitments.id });
      await tx.delete(feeds).where(eq(feeds.id, feedId)).returning({ id: feeds.id });

      return {
        status: 'deleted',
        feedId,
        offers: removedOffers.length,
        mappings: removedMappings.length,
        fitments: removedFitments.length,
      };
    });
  } catch (error) {
    // A click inserted on one of the offers before the offers delete committed:
    // the restrict rolled everything back, and the answer is the AC 9 refusal.
    if (isClickRestrict(error)) return refusal('clicks');
    throw error;
  }
}
