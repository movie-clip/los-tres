import 'server-only';

import { and, asc, eq, inArray, isNotNull, isNull, not, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

// Relative on purpose: files in src/server import each other relatively.
import { getDb, type Executor } from '../../db/client';
import { categories, feedCategoryMappings, feeds, offers, products } from '../../db/schema';
import { driverErrorCode } from '../error-code';
import { markedFeedSql, markedProductSql } from '../visibility';
import {
  checkNewCategoryName,
  createCategoryInTransaction,
  type TreeNameRefusal,
  type TreeNodeKind,
} from './category-tree';
import { listSourcesForAdmin, type AdminFeedSource } from './sources';
import { parseId, textField } from './source-rules';

// The admin's view of feed category mappings, and the only admin writer of
// `feed_category_mappings` and of `products.category_id` (S4.2, guardrail 1;
// tests/unit/seams.test.ts fences both). A save writes one mapping record and
// re-applies it to the products of that feed category in one transaction. The
// only product column written is its category: no hidden, approval or review
// flag is named in this file, and publication stays the visibility scope's
// call. No feed address is read or returned (feed identity comes from
// `listSourcesForAdmin`, which masks it to a host), and no error object or
// message leaves a writer: a writer returns a fixed state or throws. The
// create-and-map save (S18.2) creates a category only by calling the tree
// file's `createCategoryInTransaction` inside its own transaction; this file
// writes no `categories` row itself.

/** Where one feed category stands. `outside` is a record with a null target. */
export type CategoryRowState =
  | { kind: 'not_reviewed' }
  | { kind: 'mapped'; targetId: number; targetName: string }
  | { kind: 'outside' };

/** A choosable category, in tree order, with its group (S18.1; S18.2 D-2): a category of the tree, never a group. */
export type CategoryTarget = { id: number; name: string; groupId: number; groupName: string };

/** Every group of the tree in the admin's order, including one with no category. */
export type CategoryGroup = { id: number; name: string };

export type AdminCategoryRow = {
  /** As stored on the offers or the record: trimmed, case kept. */
  feedCategory: string;
  /** Distinct products with an offer in this feed and string; 0 for a record no offer carries. */
  productCount: number;
  state: CategoryRowState;
};

export type AdminCategoryFeed = {
  id: number;
  shopName: string;
  shopApproved: boolean;
  approved: boolean;
  demo: boolean;
  /** Where the feed comes from, copied from `listSourcesForAdmin`. */
  source: AdminFeedSource;
  /** null when the feed has no network (a shop upload, a catalogue file). */
  networkName: string | null;
  /** The host of the stored address, never the address; always null for a catalogue file. */
  host: string | null;
  /** A catalogue file only: its file name when the stored value is one by the rule, else null. */
  fileName: string | null;
  /**
   * At least one offer row of this feed, in any state, removed included (D-5);
   * read from this file's own offer reads, not from `AdminFeed.offerCount`.
   */
  hasOffers: boolean;
  /** Distinct products of this feed with an empty category cell. */
  emptyCellProducts: number;
  /** Not reviewed first, then mapped and outside scope together; see `compareRows`. */
  rows: AdminCategoryRow[];
};

export type AdminCategoryPage = { targets: CategoryTarget[]; groups: CategoryGroup[]; feeds: AdminCategoryFeed[] };

export type CategoryRefusal = 'target_required' | 'target_invalid' | 'gone';

/** Why a create-and-map save refused its name or its group (S18.2); the name reasons are the tree's own. */
export type NewCategoryRefusal = TreeNameRefusal | 'group_required' | 'group_gone';

/** The category a create-and-map save made. */
export type CreatedCategory = { id: number; name: string; slug: string; groupId: number; groupName: string };

export type CategoryActionState =
  | { status: 'idle' }
  | {
      status: 'saved';
      feedId: number;
      feedCategory: string;
      previous: CategoryRowState;
      stored: CategoryRowState;
      /** null when the move cannot touch a product (not reviewed <-> outside scope). */
      productsChanged: number | null;
    }
  | {
      status: 'created';
      feedId: number;
      feedCategory: string;
      previous: CategoryRowState;
      /** The new category. */
      stored: Extract<CategoryRowState, { kind: 'mapped' }>;
      /** Products that took the new category; never null, a mapped store always runs the product statement. */
      productsChanged: number;
      category: CreatedCategory;
    }
  | {
      status: 'refused_new';
      reason: NewCategoryRefusal;
      feedId: number;
      feedCategory: string;
      /** The name field as submitted, untrimmed; '' when absent. */
      typedName: string;
      /** The group field as submitted; '' when absent or not a string. */
      typedGroupId: string;
      /** name_taken only: the address the name gives. null for every other reason. */
      slug: string | null;
      /** name_taken only: the node holding the address. null for other reasons and for a clash only the database saw. */
      holder: { name: string; kind: TreeNodeKind } | null;
    }
  | { status: 'unchanged'; feedId: number; feedCategory: string; stored: CategoryRowState }
  | { status: 'refused'; reason: CategoryRefusal; feedId: number | null; feedCategory: string | null }
  | { status: 'failed'; feedId: number | null; feedCategory: string | null };

/** What a writer returns; it throws only on a database failure. */
export type CategoryWrite = Exclude<CategoryActionState, { status: 'idle' } | { status: 'failed' }>;

// ---------------------------------------------------------------- reader

/** A category's group: the targets are the rows whose parent is a row with no parent (S18.1, R1). */
const targetGroup = alias(categories, 'target_group');

const NOT_REVIEWED: CategoryRowState = { kind: 'not_reviewed' };
const OUTSIDE: CategoryRowState = { kind: 'outside' };

function codeUnitOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Not reviewed before the rest; inside each group more products first, then
 * the Spanish base-letter order, then code-unit order, so "Filtros" and
 * "filtros" are never swapped between two loads.
 */
function compareRows(a: AdminCategoryRow, b: AdminCategoryRow): number {
  const rank = (row: AdminCategoryRow): number => (row.state.kind === 'not_reviewed' ? 0 : 1);
  return (
    rank(a) - rank(b) ||
    b.productCount - a.productCount ||
    a.feedCategory.localeCompare(b.feedCategory, 'es', { sensitivity: 'base' }) ||
    codeUnitOrder(a.feedCategory, b.feedCategory)
  );
}

function stateOf(record: { categoryId: number | null; name: string | null } | undefined): CategoryRowState {
  if (!record) return NOT_REVIEWED;
  if (record.categoryId === null) return OUTSIDE;
  return { kind: 'mapped', targetId: record.categoryId, targetName: record.name ?? '' };
}

/**
 * Every feed, in the "Tiendas y feeds" order, with each distinct feed category
 * its offers carry, joined to its record. Filters on no hidden or approval flag
 * (D-15). Named columns only; the feed address is never selected.
 */
export async function listCategoryMappingsForAdmin(): Promise<AdminCategoryPage> {
  const db = getDb();

  const sources = await listSourcesForAdmin();

  // Every category of the tree, by its group's order and then its own: position, name, id.
  const targets = await db
    .select({ id: categories.id, name: categories.name, groupId: targetGroup.id, groupName: targetGroup.name })
    .from(categories)
    .innerJoin(targetGroup, eq(targetGroup.id, categories.parentId))
    .where(isNull(targetGroup.parentId))
    .orderBy(
      asc(targetGroup.position),
      asc(targetGroup.name),
      asc(targetGroup.id),
      asc(categories.position),
      asc(categories.name),
      asc(categories.id),
    );

  // Every group, in the order the targets use for their group, so a heading and its option sit alike.
  const groups = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(isNull(categories.parentId))
    .orderBy(asc(categories.position), asc(categories.name), asc(categories.id));

  const carried = await db
    .select({
      feedId: offers.feedId,
      feedCategory: offers.feedCategory,
      productCount: sql<number>`count(distinct ${offers.productId})::int`,
    })
    .from(offers)
    .where(isNotNull(offers.feedCategory))
    .groupBy(offers.feedId, offers.feedCategory);

  const emptyCells = await db
    .select({
      feedId: offers.feedId,
      productCount: sql<number>`count(distinct ${offers.productId})::int`,
    })
    .from(offers)
    .where(isNull(offers.feedCategory))
    .groupBy(offers.feedId);

  const records = await db
    .select({
      feedId: feedCategoryMappings.feedId,
      feedCategory: feedCategoryMappings.feedCategory,
      categoryId: feedCategoryMappings.categoryId,
      name: categories.name,
    })
    .from(feedCategoryMappings)
    .leftJoin(categories, eq(feedCategoryMappings.categoryId, categories.id));

  const emptyByFeed = new Map<number, number>();
  for (const group of emptyCells) emptyByFeed.set(group.feedId, Number(group.productCount));

  // `carried` and `emptyCells` together hold every offer row, whatever its state
  // (S2.6 D-5). Not `rowsByFeed`: it also holds mapping records of feeds with no offer.
  const feedsWithOffers = new Set<number>([
    ...carried.map((group) => group.feedId),
    ...emptyCells.map((group) => group.feedId),
  ]);

  const rowsByFeed = new Map<number, Map<string, AdminCategoryRow>>();
  const rowsOf = (feedId: number): Map<string, AdminCategoryRow> => {
    let rows = rowsByFeed.get(feedId);
    if (!rows) {
      rows = new Map();
      rowsByFeed.set(feedId, rows);
    }
    return rows;
  };
  for (const group of carried) {
    if (group.feedCategory === null) continue;
    rowsOf(group.feedId).set(group.feedCategory, {
      feedCategory: group.feedCategory,
      productCount: Number(group.productCount),
      state: NOT_REVIEWED,
    });
  }
  for (const record of records) {
    const rows = rowsOf(record.feedId);
    const state = stateOf(record);
    const existing = rows.get(record.feedCategory);
    if (existing) existing.state = state;
    else rows.set(record.feedCategory, { feedCategory: record.feedCategory, productCount: 0, state });
  }

  const listed: AdminCategoryFeed[] = [];
  for (const shop of sources) {
    for (const feed of shop.feeds) {
      listed.push({
        id: feed.id,
        shopName: shop.name,
        shopApproved: shop.approved,
        approved: feed.approved,
        demo: feed.demo,
        source: feed.source,
        networkName: feed.networkName,
        host: feed.host,
        fileName: feed.fileName,
        hasOffers: feedsWithOffers.has(feed.id),
        emptyCellProducts: emptyByFeed.get(feed.id) ?? 0,
        rows: [...(rowsByFeed.get(feed.id)?.values() ?? [])].sort(compareRows),
      });
    }
  }

  return { targets, groups, feeds: listed };
}

// ---------------------------------------------------------------- writers

type Intent = 'assign' | 'outside' | 'remove';

/**
 * The feed id and the trimmed feed category of a form, each null when it cannot
 * name a row (not a well-formed id; empty or blank). Reads no other field.
 */
export function readFeedCategory(form: FormData): { feedId: number | null; feedCategory: string | null } {
  const text = textField(form, 'feedCategory').trim();
  return { feedId: parseId(form.get('feedId')), feedCategory: text === '' ? null : text };
}

/** The target id of an assign form, or the refusal that names why there is none. */
function readTarget(form: FormData): { id: number } | { refusal: 'target_required' | 'target_invalid' } {
  const raw = form.get('target');
  if (raw === null || raw === '') return { refusal: 'target_required' };
  const id = parseId(raw);
  return id === null ? { refusal: 'target_invalid' } : { id };
}

function sameState(a: CategoryRowState, b: CategoryRowState): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== 'mapped' || (b.kind === 'mapped' && a.targetId === b.targetId);
}

/**
 * Points every product named by `inFeedCategory` whose category is `from` (null:
 * none) at `to` (null: none), and returns how many changed. The one product
 * statement of this file: it sets a category and nothing else.
 */
async function recategorise(
  tx: Executor,
  inFeedCategory: ReturnType<typeof productsOfFeedCategory>,
  from: number | null,
  to: number | null,
): Promise<number> {
  const changed = await tx
    .update(products)
    .set({ categoryId: to })
    .where(
      and(
        from === null ? isNull(products.categoryId) : eq(products.categoryId, from),
        inArray(products.id, inFeedCategory),
      ),
    )
    .returning({ id: products.id });
  return changed.length;
}

/**
 * The products named by a feed category's offers. For a collected feed only the
 * marked ones, for any other feed only the unmarked ones: a collected feed's
 * mapping never sets or clears an unmarked product's category (S12.2, DS-9).
 */
function productsOfFeedCategory(tx: Executor, feedId: number, feedCategory: string, collected: boolean) {
  return tx
    .select({ id: offers.productId })
    .from(offers)
    .innerJoin(products, eq(offers.productId, products.id))
    .where(
      and(
        eq(offers.feedId, feedId),
        eq(offers.feedCategory, feedCategory),
        collected ? markedProductSql() : not(markedProductSql()),
      ),
    );
}

/**
 * The first lock of every mapping save: the feed row, FOR NO KEY UPDATE. It serialises saves on one
 * feed (AC 25) and, with the importer's FOR SHARE, keeps an import from interleaving with one. NO KEY
 * UPDATE does not block the importer's offer inserts, which only take KEY SHARE on this row. Answers
 * whether the feed is a collected one, or null when it is gone.
 */
async function lockFeed(tx: Executor, feedId: number): Promise<{ collected: boolean } | null> {
  const [feed] = await tx
    .select({ id: feeds.id, collected: sql<boolean>`${markedFeedSql()}` })
    .from(feeds)
    .where(eq(feeds.id, feedId))
    .for('no key update');
  return feed ? { collected: feed.collected } : null;
}

/**
 * Where the row stands now, from its record; null when there is no record and the feed carries no
 * such feed category, a string the screen would not list (AC 8, D-14).
 */
async function readRow(tx: Executor, feedId: number, feedCategory: string): Promise<CategoryRowState | null> {
  const [record] = await tx
    .select({ categoryId: feedCategoryMappings.categoryId, name: categories.name })
    .from(feedCategoryMappings)
    .leftJoin(categories, eq(feedCategoryMappings.categoryId, categories.id))
    .where(and(eq(feedCategoryMappings.feedId, feedId), eq(feedCategoryMappings.feedCategory, feedCategory)));
  if (!record) {
    const carried = await tx
      .select({ id: offers.id })
      .from(offers)
      .where(and(eq(offers.feedId, feedId), eq(offers.feedCategory, feedCategory)))
      .limit(1);
    if (carried.length === 0) return null;
  }
  return stateOf(record);
}

/**
 * Stores `stored` as the row's record (none for not reviewed) and re-applies it to the products:
 * a new target fills the ones with no category (or moves the ones on the old target); leaving a
 * target clears the ones on it; a move between not reviewed and outside scope touches none (AC 26
 * to 33). Returns how many products changed, null when the move cannot touch one.
 */
async function writeRow(
  tx: Executor,
  row: { feedId: number; feedCategory: string; collected: boolean; previous: CategoryRowState },
  stored: CategoryRowState,
): Promise<number | null> {
  const { feedId, feedCategory, collected, previous } = row;
  if (stored.kind === 'not_reviewed') {
    await tx
      .delete(feedCategoryMappings)
      .where(and(eq(feedCategoryMappings.feedId, feedId), eq(feedCategoryMappings.feedCategory, feedCategory)));
  } else {
    const categoryId = stored.kind === 'mapped' ? stored.targetId : null;
    await tx
      .insert(feedCategoryMappings)
      .values({ feedId, feedCategory, categoryId })
      .onConflictDoUpdate({
        target: [feedCategoryMappings.feedId, feedCategoryMappings.feedCategory],
        set: { categoryId },
      });
  }

  const inFeedCategory = productsOfFeedCategory(tx, feedId, feedCategory, collected);
  if (stored.kind === 'mapped') {
    return recategorise(tx, inFeedCategory, previous.kind === 'mapped' ? previous.targetId : null, stored.targetId);
  }
  if (previous.kind === 'mapped') return recategorise(tx, inFeedCategory, previous.targetId, null);
  return null;
}

async function writeMapping(form: FormData, intent: Intent): Promise<CategoryWrite> {
  const { feedId, feedCategory } = readFeedCategory(form);
  const refused = (reason: CategoryRefusal): CategoryWrite => ({ status: 'refused', reason, feedId, feedCategory });
  if (feedId === null || feedCategory === null) return refused('gone');

  let targetId: number | null = null;
  if (intent === 'assign') {
    const target = readTarget(form);
    if ('refusal' in target) return refused(target.refusal);
    targetId = target.id;
  }

  return getDb().transaction(async (tx): Promise<CategoryWrite> => {
    const feed = await lockFeed(tx, feedId);
    if (feed === null) return refused('gone');

    let chosen: { id: number; name: string } | null = null;
    if (targetId !== null) {
      // A category of the tree, never a group. FOR KEY SHARE holds the row against a
      // tree removal until this save commits; a removed one reads as no row.
      const found = await tx
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .innerJoin(targetGroup, eq(targetGroup.id, categories.parentId))
        .where(and(eq(categories.id, targetId), isNull(targetGroup.parentId)))
        .for('key share', { of: categories });
      if (found.length === 0) return refused('target_invalid');
      chosen = found[0];
    }

    const previous = await readRow(tx, feedId, feedCategory);
    if (previous === null) return refused('gone');

    const stored: CategoryRowState =
      intent === 'assign' && chosen
        ? { kind: 'mapped', targetId: chosen.id, targetName: chosen.name }
        : intent === 'outside'
          ? OUTSIDE
          : NOT_REVIEWED;
    if (sameState(previous, stored)) return { status: 'unchanged', feedId, feedCategory, stored: previous };

    const productsChanged = await writeRow(tx, { feedId, feedCategory, collected: feed.collected, previous }, stored);
    return { status: 'saved', feedId, feedCategory, previous, stored, productsChanged };
  });
}

/**
 * Creates a category in the chosen group and maps the feed category to it, in one transaction
 * (S18.2, ruling 4): the feed row lock, the row read, the category insert through the tree file's
 * `createCategoryInTransaction` (which takes the tree's table lock), then the record and the
 * products as `writeRow` does for any mapping. Any throw rolls back all three. Fields `feedId`,
 * `feedCategory`, `name`, `groupId`; no other field is read.
 */
export async function createCategoryAndAssign(form: FormData): Promise<CategoryWrite> {
  const { feedId, feedCategory } = readFeedCategory(form);
  if (feedId === null || feedCategory === null) return { status: 'refused', reason: 'gone', feedId, feedCategory };

  const typedName = textField(form, 'name');
  const typedGroupId = textField(form, 'groupId');
  const refusedNew = (
    reason: NewCategoryRefusal,
    taken: { slug: string; holder: { name: string; kind: TreeNodeKind } | null } | null = null,
  ): CategoryWrite => ({
    status: 'refused_new',
    reason,
    feedId,
    feedCategory,
    typedName,
    typedGroupId,
    slug: taken?.slug ?? null,
    holder: taken?.holder ?? null,
  });

  const checked = checkNewCategoryName(typedName);
  if (!checked.ok) return refusedNew(checked.reason);
  const name = checked.name;
  if (typedGroupId === '') return refusedNew('group_required');
  const groupId = parseId(typedGroupId);
  if (groupId === null) return refusedNew('group_gone');

  try {
    return await getDb().transaction(async (tx): Promise<CategoryWrite> => {
      const feed = await lockFeed(tx, feedId);
      if (feed === null) return { status: 'refused', reason: 'gone', feedId, feedCategory };
      const previous = await readRow(tx, feedId, feedCategory);
      if (previous === null) return { status: 'refused', reason: 'gone', feedId, feedCategory };

      const creation = await createCategoryInTransaction(tx, groupId, name);
      if (creation.status === 'group_gone') return refusedNew('group_gone');
      if (creation.status === 'name_taken') return refusedNew('name_taken', creation);

      const stored = { kind: 'mapped', targetId: creation.id, targetName: creation.name } as const;
      const productsChanged =
        (await writeRow(tx, { feedId, feedCategory, collected: feed.collected, previous }, stored)) ?? 0;
      const category: CreatedCategory = {
        id: creation.id,
        name: creation.name,
        slug: creation.slug,
        groupId: creation.groupId,
        groupName: creation.groupName,
      };
      return { status: 'created', feedId, feedCategory, previous, stored, productsChanged, category };
    });
  } catch (error) {
    // Two saves of one address at the same moment: only the database saw the clash (S18.2 A5).
    if (driverErrorCode(error) === '23505') return refusedNew('name_taken', { slug: name.slug, holder: null });
    throw error;
  }
}

/** Maps a feed category to a category of the tree, or moves it to another. Field `target`. */
export function assignCategory(form: FormData): Promise<CategoryWrite> {
  return writeMapping(form, 'assign');
}

/** Marks a feed category outside scope: reviewed, mapped to nothing. */
export function markOutsideScope(form: FormData): Promise<CategoryWrite> {
  return writeMapping(form, 'outside');
}

/** Removes a feed category's record, which returns it to not reviewed. */
export function removeCategoryMapping(form: FormData): Promise<CategoryWrite> {
  return writeMapping(form, 'remove');
}
