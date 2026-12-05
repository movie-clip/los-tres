import 'server-only';

import { asc, count, eq, sql } from 'drizzle-orm';

// Relative on purpose: files in src/server import each other relatively.
import { getDb, type Executor } from '../../db/client';
import { isFilterSet, type FilterSet } from '../../db/filter-sets';
import { categories, feedCategoryMappings, products } from '../../db/schema';
import { driverErrorCode } from '../error-code';
import {
  categorySlugOf,
  checkCategoryName,
  parseDirection,
  type CategoryNameError,
} from './category-tree-rules';
import { parseId, textField } from './source-rules';

// The admin's category tree (S18.1, decision 0019): the read of the tree screen
// and the only writer of `categories` besides the start-up step
// (tests/unit/seams.test.ts fences the list). Two levels: a group is a row with
// no parent, a category a row whose parent is a group; what a node is never
// changes. The address (`slug`) is written once, at insert, from the name (R2),
// and never in an update. Every write is one transaction that first takes
// `LOCK TABLE categories IN SHARE ROW EXCLUSIVE MODE`, so tree writes run one at
// a time and each reads the tree as the one before it left it; readers and
// foreign-key checks are not blocked. The one exception to "first" is
// `createCategoryInTransaction`, which runs inside the create-and-map save's
// transaction after its feed row lock (S18.2); the insert is still made here. A writer reads only the form fields its
// table row names, returns a state, and throws only on a database failure; no
// error object or message leaves it (guardrail 5).

export type AdminTreeCategory = {
  /** categories.id */
  id: number;
  /** Never empty. */
  name: string;
  /** The address; the screen prints /categoria/<slug>. */
  slug: string;
  /** Its group's id. */
  groupId: number;
  /** The category's filter set; never absent (S18.4). */
  filterSet: FilterSet;
};

export type AdminTreeGroup = {
  id: number;
  name: string;
  slug: string;
  /** In order; [] for an empty group. */
  categories: AdminTreeCategory[];
};

export type AdminCategoryTree = {
  /** In order; [] when there is none. */
  groups: AdminTreeGroup[];
  /** Categories listed, for the summary line. */
  categoryCount: number;
};

export type TreeNodeKind = 'group' | 'category';

export type TreeActionState =
  | { status: 'idle' }
  | {
      status: 'created';
      kind: TreeNodeKind;
      id: number;
      name: string;
      slug: string;
      /** The category's group; null for a group. */
      groupId: number | null;
      groupName: string | null;
    }
  | { status: 'renamed'; kind: TreeNodeKind; id: number; from: string; to: string; slug: string }
  | {
      status: 'reordered';
      kind: TreeNodeKind;
      id: number;
      name: string;
      /** 1-based among its siblings. */
      position: number;
      total: number;
    }
  | { status: 'moved'; id: number; name: string; groupId: number; groupName: string }
  | {
      status: 'removed';
      kind: TreeNodeKind;
      id: number;
      name: string;
      slug: string;
      /** The category's group; null for a group. */
      groupId: number | null;
    }
  | {
      status: 'unchanged';
      change: 'name' | 'order' | 'group' | 'filter_set';
      kind: TreeNodeKind;
      id: number;
      name: string;
      /** Set for change 'group' only. */
      groupName: string | null;
    }
  | {
      status: 'refused_name';
      reason: TreeNameRefusal;
      /** The field as submitted, untrimmed. */
      typed: string;
      /** The address the name gives; null unless name_taken. */
      slug: string | null;
      /** The current name of the node that holds it; null when not read. */
      holder: string | null;
    }
  | { status: 'refused_target'; reason: 'target_required'; id: number }
  | {
      status: 'refused_removal';
      kind: TreeNodeKind;
      id: number;
      name: string;
      /** Products in it, in any state. */
      products: number;
      /** Feed-category mappings pointing at it, from any feed. */
      mappings: number;
      /** Categories under it. */
      children: number;
    }
  | { status: 'filter_set_saved'; id: number; name: string; filterSet: FilterSet }
  | {
      status: 'refused_filter_set';
      /** not_in_list: a value outside FILTER_SETS; not_a_category: the node is a group (D-11). */
      reason: 'not_in_list' | 'not_a_category';
      id: number;
    }
  | { status: 'gone' }
  | { status: 'failed' };

export type TreeNameRefusal = 'name_required' | 'name_too_long' | 'name_no_address' | 'name_taken';

/** What a writer returns; it throws only on a database failure. */
export type TreeWrite = Exclude<TreeActionState, { status: 'idle' } | { status: 'failed' }>;

// ---------------------------------------------------------------- reader

type TreeNode = {
  id: number;
  parentId: number | null;
  slug: string;
  name: string;
  position: number;
  filterSet: FilterSet;
};

const nodeColumns = {
  id: categories.id,
  parentId: categories.parentId,
  slug: categories.slug,
  name: categories.name,
  position: categories.position,
  filterSet: categories.filterSet,
};

/** Every node, siblings in the order every reader uses: position, name, id. */
function readNodes(db: Executor): Promise<TreeNode[]> {
  return db
    .select(nodeColumns)
    .from(categories)
    .orderBy(asc(categories.position), asc(categories.name), asc(categories.id));
}

/**
 * The tree screen's read: the groups in order, each with its categories in
 * order. A row under a category is not listed (no writer makes one). A database
 * failure logs a fixed line and a code, and throws a fixed error with no cause.
 */
export async function readCategoryTreeForAdmin(): Promise<AdminCategoryTree> {
  let nodes: TreeNode[];
  try {
    nodes = await readNodes(getDb());
  } catch (error) {
    console.error(`admin-category-tree: failed (${driverErrorCode(error)})`);
    throw new Error('admin-category-tree: failed');
  }
  const groups: AdminTreeGroup[] = nodes
    .filter((node) => node.parentId === null)
    .map((group) => ({
      id: group.id,
      name: group.name,
      slug: group.slug,
      categories: nodes
        .filter((node) => node.parentId === group.id)
        .map((node) => ({
          id: node.id,
          name: node.name,
          slug: node.slug,
          groupId: group.id,
          filterSet: node.filterSet,
        })),
    }));
  return { groups, categoryCount: groups.reduce((sum, group) => sum + group.categories.length, 0) };
}

// ---------------------------------------------------------------- writers

const GONE: TreeWrite = { status: 'gone' };

const NAME_REFUSALS: Record<CategoryNameError, Exclude<TreeNameRefusal, 'name_taken'>> = {
  required: 'name_required',
  too_long: 'name_too_long',
  no_address: 'name_no_address',
};

function kindOf(node: TreeNode): TreeNodeKind {
  return node.parentId === null ? 'group' : 'category';
}

const checkedBrand: unique symbol = Symbol('checked-category-name');

/** A name that passed the S18.1 rule; only `checkNewCategoryName` makes one. */
export type CheckedCategoryName = { readonly value: string; readonly slug: string; readonly [checkedBrand]: true };

/** The name rule of #542 (required, too long, no address, in that order). Pure. */
export function checkNewCategoryName(
  typed: string,
):
  | { ok: true; name: CheckedCategoryName }
  | { ok: false; reason: Exclude<TreeNameRefusal, 'name_taken'> } {
  const checked = checkCategoryName(typed);
  if (checked.error !== null) return { ok: false, reason: NAME_REFUSALS[checked.error] };
  return { ok: true, name: { value: checked.value, slug: checked.slug, [checkedBrand]: true } };
}

/** The name field, checked; a refusal when it breaks a rule. Reads no database. */
function readName(form: FormData): CheckedCategoryName | { refusal: TreeWrite } {
  const typed = textField(form, 'name');
  const checked = checkNewCategoryName(typed);
  if (!checked.ok) {
    return { refusal: { status: 'refused_name', reason: checked.reason, typed, slug: null, holder: null } };
  }
  return checked.name;
}

function nameTaken(form: FormData, slug: string, holder: string | null): TreeWrite {
  return { status: 'refused_name', reason: 'name_taken', typed: textField(form, 'name'), slug, holder };
}

/**
 * The node that already holds address `slug` (R3, D-5): one whose address is
 * `slug`, or whose current name gives it. `self` (a rename) never clashes with
 * its own address.
 */
function holderOf(nodes: TreeNode[], slug: string, self: TreeNode | null): TreeNode | null {
  if (self !== null && self.slug === slug) return null;
  const others = nodes.filter((node) => node.id !== self?.id);
  return (
    others.find((node) => node.slug === slug) ?? others.find((node) => categorySlugOf(node.name) === slug) ?? null
  );
}

/** The position that puts a node last among `siblings`. */
function lastPosition(siblings: TreeNode[]): number {
  return siblings.reduce((max, node) => Math.max(max, node.position), -1) + 1;
}

/** The tree's table lock, the one statement every tree write takes first, and every node read after it. */
async function lockTree(tx: Executor): Promise<TreeNode[]> {
  await tx.execute(sql`lock table ${categories} in share row exclusive mode`);
  return readNodes(tx);
}

/** Runs `write` in one transaction under the tree's table lock, with every node read after the lock. */
function underTreeLock(write: (tx: Executor, nodes: TreeNode[]) => Promise<TreeWrite>): Promise<TreeWrite> {
  return getDb().transaction(async (tx) => write(tx, await lockTree(tx)));
}

/** An insert under the lock cannot clash on the unique address; if one does, it is answered as a clash. */
async function asClashOn23505(form: FormData, slug: string, run: () => Promise<TreeWrite>): Promise<TreeWrite> {
  try {
    return await run();
  } catch (error) {
    if (driverErrorCode(error) === '23505') return nameTaken(form, slug, null);
    throw error;
  }
}

/** Creates a group, last among the groups. Field `name`. */
export async function createGroup(form: FormData): Promise<TreeWrite> {
  const name = readName(form);
  if ('refusal' in name) return name.refusal;

  return asClashOn23505(form, name.slug, () =>
    underTreeLock(async (tx, nodes) => {
      const holder = holderOf(nodes, name.slug, null);
      if (holder !== null) return nameTaken(form, name.slug, holder.name);
      const [row] = await tx
        .insert(categories)
        .values({
          slug: name.slug,
          name: name.value,
          parentId: null,
          position: lastPosition(nodes.filter((node) => node.parentId === null)),
        })
        .returning({ id: categories.id });
      return {
        status: 'created',
        kind: 'group',
        id: row.id,
        name: name.value,
        slug: name.slug,
        groupId: null,
        groupName: null,
      };
    }),
  );
}

export type CategoryCreation =
  | { status: 'created'; id: number; name: string; slug: string; groupId: number; groupName: string }
  | { status: 'group_gone' }
  | { status: 'name_taken'; slug: string; holder: { name: string; kind: TreeNodeKind } };

/**
 * Creates a category last in group `groupId`, inside the caller's transaction: takes the tree's
 * table lock on `tx`, reads every node, checks the group and the address clash, inserts. Throws
 * only on a database failure (a 23505 included). The second caller is the create-and-map save of
 * `category-mappings.ts` (S18.2), which takes its feed row lock before this one (D-3).
 */
export async function createCategoryInTransaction(
  tx: Executor,
  groupId: number,
  name: CheckedCategoryName,
): Promise<CategoryCreation> {
  const nodes = await lockTree(tx);
  const group = nodes.find((node) => node.id === groupId && node.parentId === null);
  if (!group) return { status: 'group_gone' };
  const holder = holderOf(nodes, name.slug, null);
  if (holder !== null) return { status: 'name_taken', slug: name.slug, holder: { name: holder.name, kind: kindOf(holder) } };
  const [row] = await tx
    .insert(categories)
    .values({
      slug: name.slug,
      name: name.value,
      parentId: group.id,
      position: lastPosition(nodes.filter((node) => node.parentId === group.id)),
    })
    .returning({ id: categories.id });
  return { status: 'created', id: row.id, name: name.value, slug: name.slug, groupId: group.id, groupName: group.name };
}

/** Creates a category, last in the group it names. Fields `groupId`, `name`. */
export async function createCategory(form: FormData): Promise<TreeWrite> {
  const groupId = parseId(form.get('groupId'));
  if (groupId === null) return GONE;
  const name = readName(form);
  if ('refusal' in name) return name.refusal;

  return asClashOn23505(form, name.slug, async () => {
    const creation = await getDb().transaction((tx) => createCategoryInTransaction(tx, groupId, name));
    if (creation.status === 'group_gone') return GONE;
    if (creation.status === 'name_taken') return nameTaken(form, creation.slug, creation.holder.name);
    return {
      status: 'created',
      kind: 'category',
      id: creation.id,
      name: creation.name,
      slug: creation.slug,
      groupId: creation.groupId,
      groupName: creation.groupName,
    };
  });
}

/** Renames a group or a category; its address never changes. Fields `id`, `name`. */
export async function renameNode(form: FormData): Promise<TreeWrite> {
  const id = parseId(form.get('id'));
  if (id === null) return GONE;
  const name = readName(form);
  if ('refusal' in name) return name.refusal;

  return underTreeLock(async (tx, nodes) => {
    const node = nodes.find((candidate) => candidate.id === id);
    if (!node) return GONE;
    if (node.name === name.value) {
      return { status: 'unchanged', change: 'name', kind: kindOf(node), id, name: node.name, groupName: null };
    }
    const holder = holderOf(nodes, name.slug, node);
    if (holder !== null) return nameTaken(form, name.slug, holder.name);
    await tx.update(categories).set({ name: name.value }).where(eq(categories.id, id));
    return { status: 'renamed', kind: kindOf(node), id, from: node.name, to: name.value, slug: node.slug };
  });
}

/**
 * Moves a node one place among its siblings (the categories of its group, or
 * the groups). Fields `id`, `direction` (`up`/`down`) and `neighbourId`, the
 * sibling the admin saw on that side: a different one means the list changed,
 * and the press is refused as gone. The siblings are renumbered 0..n-1.
 */
export async function reorderNode(form: FormData): Promise<TreeWrite> {
  const id = parseId(form.get('id'));
  const neighbourId = parseId(form.get('neighbourId'));
  const direction = parseDirection(form.get('direction'));
  if (id === null || neighbourId === null || direction === null) return GONE;

  return underTreeLock(async (tx, nodes) => {
    const node = nodes.find((candidate) => candidate.id === id);
    if (!node) return GONE;
    const siblings = nodes.filter((candidate) => candidate.parentId === node.parentId);
    const from = siblings.findIndex((candidate) => candidate.id === id);
    const to = direction === 'up' ? from - 1 : from + 1;
    if (to < 0 || to >= siblings.length) {
      return { status: 'unchanged', change: 'order', kind: kindOf(node), id, name: node.name, groupName: null };
    }
    if (siblings[to].id !== neighbourId) return GONE;

    const order = [...siblings];
    [order[from], order[to]] = [order[to], order[from]];
    for (const [position, sibling] of order.entries()) {
      if (sibling.position === position) continue;
      await tx.update(categories).set({ position }).where(eq(categories.id, sibling.id));
    }
    return {
      status: 'reordered',
      kind: kindOf(node),
      id,
      name: node.name,
      position: to + 1,
      total: siblings.length,
    };
  });
}

/** Moves a category to another group, last; its address, products and mappings stay. Fields `id`, `groupId`. */
export async function moveCategory(form: FormData): Promise<TreeWrite> {
  const id = parseId(form.get('id'));
  if (id === null) return GONE;
  const rawGroup = form.get('groupId');
  if (rawGroup === null || rawGroup === '') return { status: 'refused_target', reason: 'target_required', id };
  const groupId = parseId(rawGroup);
  if (groupId === null) return GONE;

  return underTreeLock(async (tx, nodes) => {
    const node = nodes.find((candidate) => candidate.id === id);
    const current = nodes.find((candidate) => candidate.id === node?.parentId);
    // Only a category moves (its parent is a group), and only into a group (R1, R4).
    if (!node || !current || current.parentId !== null) return GONE;
    const destination = nodes.find((candidate) => candidate.id === groupId && candidate.parentId === null);
    if (!destination) return GONE;
    if (destination.id === current.id) {
      return {
        status: 'unchanged',
        change: 'group',
        kind: 'category',
        id,
        name: node.name,
        groupName: destination.name,
      };
    }
    await tx
      .update(categories)
      .set({
        parentId: destination.id,
        position: lastPosition(nodes.filter((candidate) => candidate.parentId === destination.id)),
      })
      .where(eq(categories.id, id));
    return { status: 'moved', id, name: node.name, groupId: destination.id, groupName: destination.name };
  });
}

/**
 * Removes a group or a category that holds no product (in any state), no
 * feed-category mapping (from any feed) and no category (R5). The row is locked
 * FOR UPDATE before the counts, so a product, mapping or child whose insert
 * holds the row's key lock is waited for and counted. Every category follows
 * this one rule, the engine-oil one included (S18.4): its filters follow its
 * filter set, which is removed with the row. Field `id`.
 */
export async function removeNode(form: FormData): Promise<TreeWrite> {
  const id = parseId(form.get('id'));
  if (id === null) return GONE;

  try {
    return await underTreeLock(async (tx) => {
      const [node] = await tx.select(nodeColumns).from(categories).where(eq(categories.id, id)).for('update');
      if (!node) return GONE;
      const kind = kindOf(node);
      const [held] = await tx.select({ n: count() }).from(products).where(eq(products.categoryId, id));
      const [mapped] = await tx
        .select({ n: count() })
        .from(feedCategoryMappings)
        .where(eq(feedCategoryMappings.categoryId, id));
      const [under] = await tx.select({ n: count() }).from(categories).where(eq(categories.parentId, id));
      const blockers = { products: held?.n ?? 0, mappings: mapped?.n ?? 0, children: under?.n ?? 0 };
      if (blockers.products > 0 || blockers.mappings > 0 || blockers.children > 0) {
        return { status: 'refused_removal', kind, id, name: node.name, ...blockers };
      }
      await tx.delete(categories).where(eq(categories.id, id));
      return { status: 'removed', kind, id, name: node.name, slug: node.slug, groupId: node.parentId };
    });
  } catch (error) {
    // A row that points at it despite the counts (the store's restrict) is answered as a stale list.
    if (driverErrorCode(error) === '23503') return GONE;
    throw error;
  }
}

/**
 * Sets a category's filter set (S18.4); a group has none (D-11). Fields `id`,
 * `filterSet`; no other field is read, so a crafted field writes nothing. A value
 * outside the list is refused before any read; the same value answers unchanged.
 */
export async function setCategoryFilterSet(form: FormData): Promise<TreeWrite> {
  const id = parseId(form.get('id'));
  if (id === null) return GONE;
  const value = form.get('filterSet');
  if (!isFilterSet(value)) return { status: 'refused_filter_set', reason: 'not_in_list', id };

  return underTreeLock(async (tx, nodes) => {
    const node = nodes.find((candidate) => candidate.id === id);
    if (!node) return GONE;
    if (node.parentId === null) return { status: 'refused_filter_set', reason: 'not_a_category', id };
    if (node.filterSet === value) {
      return { status: 'unchanged', change: 'filter_set', kind: 'category', id, name: node.name, groupName: null };
    }
    await tx.update(categories).set({ filterSet: value }).where(eq(categories.id, id));
    return { status: 'filter_set_saved', id, name: node.name, filterSet: value };
  });
}
