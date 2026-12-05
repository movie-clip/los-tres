import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { categories, feedCategoryMappings, products } from '@/db/schema';
import {
  createCategory,
  createGroup,
  moveCategory,
  readCategoryTreeForAdmin,
  removeNode,
  renameNode,
  reorderNode,
  setCategoryFilterSet,
} from '@/server/admin/category-tree';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicCategoryTree } from '@/server/catalogue/category-tree';

import {
  insertCategory,
  insertCategoryMapping,
  insertFeed,
  insertListedProduct,
  insertProduct,
  insertShop,
} from '../support/catalogue';
import { categoryForm } from '../support/categories';
import { allCategories, childSlugs, idOf, rowOf } from '../support/category-tree';
import { resetDatabase } from '../support/db';
import { untilLockWait, withSecondConnection } from '../support/lock-race';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4).
vi.setConfig({ testTimeout: 30_000 });

// S18.1 T-7 to T-9 and the admin read: the tree writers of src/server/admin/category-tree.ts, called
// directly. The role and origin checks of the actions are in category-tree-actions.test.ts.

beforeEach(resetDatabase);
afterAll(closeDb);

const ROOT = 'mantenimiento-del-coche';
const STARTING_CHILDREN = [
  'aceite-de-motor',
  'filtros-de-aceite',
  'filtros-de-aire',
  'filtros-de-combustible',
  'filtros-de-habitaculo',
];

describe('readCategoryTreeForAdmin (03-ux § Data needs)', () => {
  it('lists the groups in order with their categories in order, an empty group included, and counts the categories', async () => {
    await insertCategory({ slug: 'grupo-vacio', name: 'Grupo vacío', position: 5 });
    const tree = await readCategoryTreeForAdmin();
    const rootId = await idOf(ROOT);

    expect(tree.categoryCount).toBe(5);
    expect(tree.groups.map((group) => [group.slug, group.name])).toEqual([
      [ROOT, 'Mantenimiento del coche'],
      ['grupo-vacio', 'Grupo vacío'],
    ]);
    expect(tree.groups[0]).toMatchObject({ id: rootId });
    expect(tree.groups[0].categories.map((category) => category.slug)).toEqual(STARTING_CHILDREN);
    expect(tree.groups[0].categories[5 - 1]).toEqual({
      id: await idOf('filtros-de-habitaculo'),
      name: 'Filtros de habitáculo',
      slug: 'filtros-de-habitaculo',
      groupId: rootId,
      filterSet: 'none',
    });
    expect(tree.groups[1].categories).toEqual([]);
  });

  it('carries each category\'s stored filter set, and none on a group (S18.4 AC 1, 2)', async () => {
    const group = await insertCategory({ slug: 'grupo-aceites', name: 'Grupo aceites', position: 1 });
    await insertCategory({ slug: 'aceite-de-caja', name: 'Aceite de caja', parentId: group.id, filterSet: 'engine_oil' });
    const tree = await readCategoryTreeForAdmin();

    expect(tree.groups[0].categories.map((category) => [category.slug, category.filterSet])).toEqual([
      ['aceite-de-motor', 'engine_oil'],
      ['filtros-de-aceite', 'none'],
      ['filtros-de-aire', 'none'],
      ['filtros-de-combustible', 'none'],
      ['filtros-de-habitaculo', 'none'],
    ]);
    expect(tree.groups[1].categories.map((category) => [category.slug, category.filterSet])).toEqual([
      ['aceite-de-caja', 'engine_oil'],
    ]);
    for (const listed of tree.groups) expect(listed).not.toHaveProperty('filterSet');
  });

  it('orders siblings by position, then name, then id', async () => {
    const group = await insertCategory({ slug: 'grupo-b', name: 'B', position: 1 });
    await insertCategory({ slug: 'grupo-a', name: 'A', position: 1 });
    await insertCategory({ slug: 'zeta', name: 'Zeta', parentId: group.id, position: 0 });
    await insertCategory({ slug: 'alfa', name: 'Alfa', parentId: group.id, position: 0 });
    await insertCategory({ slug: 'primera', name: 'Primera', parentId: group.id, position: -1 });

    const tree = await readCategoryTreeForAdmin();

    expect(tree.groups.map((g) => g.slug)).toEqual([ROOT, 'grupo-a', 'grupo-b']);
    expect(tree.groups[2].categories.map((c) => c.slug)).toEqual(['primera', 'alfa', 'zeta']);
  });

  it('is empty with no category at all', async () => {
    await getDb().delete(categories);
    expect(await readCategoryTreeForAdmin()).toEqual({ groups: [], categoryCount: 0 });
  });
});

describe('creating (T-7; ACs 9 to 15)', () => {
  it('creates a group last among the groups, with the address its name gives', async () => {
    await insertCategory({ slug: 'grupo-existente', name: 'Grupo existente', position: 3 });

    const state = await createGroup(categoryForm({ name: '  Frenos y pastillas ' }));

    const row = await rowOf('frenos-y-pastillas');
    expect(state).toEqual({
      status: 'created',
      kind: 'group',
      id: row?.id,
      name: 'Frenos y pastillas',
      slug: 'frenos-y-pastillas',
      groupId: null,
      groupName: null,
    });
    expect(row).toMatchObject({ parentId: null, name: 'Frenos y pastillas' });
    expect(await childSlugs(null)).toEqual([ROOT, 'grupo-existente', 'frenos-y-pastillas']);
  });

  it('creates a category last in the group it names', async () => {
    const rootId = await idOf(ROOT);

    const state = await createCategory(categoryForm({ groupId: rootId, name: 'Pastillas de freno' }));

    expect(state).toMatchObject({
      status: 'created',
      kind: 'category',
      name: 'Pastillas de freno',
      slug: 'pastillas-de-freno',
      groupId: rootId,
      groupName: 'Mantenimiento del coche',
    });
    expect(await childSlugs(ROOT)).toEqual([...STARTING_CHILDREN, 'pastillas-de-freno']);
  });

  it('refuses a destination that is not a group, is missing or is not a whole number, and writes nothing', async () => {
    const before = await allCategories();
    const aceite = await idOf('aceite-de-motor');
    for (const groupId of [String(aceite), '2000000000', 'abc', '1.5', '-1', '', null]) {
      const form = categoryForm({ name: 'Pastillas de freno' });
      if (groupId !== null) form.set('groupId', groupId);
      expect(await createCategory(form), String(groupId)).toEqual({ status: 'gone' });
    }
    expect(await allCategories()).toEqual(before);
  });

  it('refuses a name that is empty, too long or gives no address, before any read, echoing what was typed', async () => {
    const before = await allCategories();
    const rootId = await idOf(ROOT);
    const cases: [string, string][] = [
      ['', 'name_required'],
      ['   ', 'name_required'],
      ['a'.repeat(61), 'name_too_long'],
      ['!!!', 'name_no_address'],
    ];
    for (const [typed, reason] of cases) {
      const expected = { status: 'refused_name', reason, typed, slug: null, holder: null };
      expect(await createGroup(categoryForm({ name: typed })), typed).toEqual(expected);
      expect(await createCategory(categoryForm({ groupId: rootId, name: typed })), typed).toEqual(expected);
    }
    expect(await allCategories()).toEqual(before);
  });

  it('accepts a name of exactly 60 characters', async () => {
    const name = `${'n'.repeat(59)}x`;
    expect(await createGroup(categoryForm({ name }))).toMatchObject({ status: 'created', name, slug: name });
  });

  it('refuses an address another node holds, in the same group, in another group and across levels, with no suffix', async () => {
    const otherGroup = await createGroup(categoryForm({ name: 'Otro grupo' }));
    if (otherGroup.status !== 'created') throw new Error('setup');
    const before = await allCategories();
    const rootId = await idOf(ROOT);
    const taken = (slug: string, holder: string) => ({
      status: 'refused_name',
      reason: 'name_taken',
      slug,
      holder,
    });

    expect(await createCategory(categoryForm({ groupId: rootId, name: 'Filtros de aire' }))).toMatchObject(
      taken('filtros-de-aire', 'Filtros de aire'),
    );
    expect(await createCategory(categoryForm({ groupId: otherGroup.id, name: 'FILTROS  de  AIRE' }))).toMatchObject({
      ...taken('filtros-de-aire', 'Filtros de aire'),
      typed: 'FILTROS  de  AIRE',
    });
    expect(await createGroup(categoryForm({ name: 'Aceite de motor' }))).toMatchObject(
      taken('aceite-de-motor', 'Aceite de motor'),
    );
    expect(await createCategory(categoryForm({ groupId: rootId, name: 'Otro grupo' }))).toMatchObject(
      taken('otro-grupo', 'Otro grupo'),
    );
    expect(await allCategories()).toEqual(before);
  });

  it('refuses the address another node\'s current name gives, and keeps a renamed node\'s old address taken (D-5, Q-10)', async () => {
    const aire = await idOf('filtros-de-aire');
    expect(await renameNode(categoryForm({ id: aire, name: 'Pastillas de freno' }))).toMatchObject({ status: 'renamed' });
    const rootId = await idOf(ROOT);

    // The new name gives an address nobody stores, yet another node carries that name.
    expect(await createCategory(categoryForm({ groupId: rootId, name: 'Pastillas de freno' }))).toMatchObject({
      status: 'refused_name',
      reason: 'name_taken',
      slug: 'pastillas-de-freno',
      holder: 'Pastillas de freno',
    });
    // The old address still exists, held by the renamed node, named by its current name.
    expect(await createCategory(categoryForm({ groupId: rootId, name: 'Filtros de aire' }))).toMatchObject({
      status: 'refused_name',
      reason: 'name_taken',
      slug: 'filtros-de-aire',
      holder: 'Pastillas de freno',
    });
  });

  it('ignores a crafted address, parent or position: the address comes from the name, the place is last', async () => {
    const rootId = await idOf(ROOT);
    const state = await createCategory(
      categoryForm({
        groupId: rootId,
        name: 'Escobillas',
        slug: 'otra-direccion',
        parentId: await idOf('aceite-de-motor'),
        parent_id: 1,
        position: -5,
        id: 1,
      }),
    );

    expect(state).toMatchObject({ status: 'created', slug: 'escobillas' });
    expect(await rowOf('otra-direccion')).toBeUndefined();
    expect(await rowOf('escobillas')).toMatchObject({ parentId: rootId, name: 'Escobillas' });
    expect((await childSlugs(ROOT)).at(-1)).toBe('escobillas');
  });

  it('gives a created category, a created group and a helper-inserted category the filter set none, unnamed by the caller (S18.4 AC 10)', async () => {
    const group = await createGroup(categoryForm({ name: 'Grupo sin filtros' }));
    if (group.status !== 'created') throw new Error('setup');
    const category = await createCategory(categoryForm({ groupId: group.id, name: 'Categoria sin filtros' }));
    if (category.status !== 'created') throw new Error('setup');
    const inserted = await insertCategory({ slug: 'insertada', name: 'Insertada', parentId: group.id });

    expect((await rowOf('grupo-sin-filtros'))?.filterSet).toBe('none');
    expect((await rowOf('categoria-sin-filtros'))?.filterSet).toBe('none');
    expect((await rowOf(inserted.slug))?.filterSet).toBe('none');
    const listed = (await readCategoryTreeForAdmin()).groups.find((candidate) => candidate.id === group.id);
    expect(listed?.categories.map((entry) => entry.filterSet)).toEqual(['none', 'none']);
  });

  it('leaves one node when two creates of the same address run at once; the other is refused as a clash', async () => {
    const results = await Promise.all([
      createGroup(categoryForm({ name: 'Grupo doble' })),
      createGroup(categoryForm({ name: 'GRUPO DOBLE' })),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['created', 'refused_name']);
    expect(results.find((result) => result.status === 'refused_name')).toMatchObject({
      reason: 'name_taken',
      slug: 'grupo-doble',
    });
    expect((await allCategories()).filter((row) => row.slug === 'grupo-doble')).toHaveLength(1);
  });
});

describe('renaming (T-7; ACs 16 to 18)', () => {
  it('changes the name and never the address, the parent or the position', async () => {
    const before = await rowOf('filtros-de-aire');
    const state = await renameNode(categoryForm({ id: before!.id, name: ' Filtros de aire (nuevo) ', slug: 'nuevo' }));

    expect(state).toEqual({
      status: 'renamed',
      kind: 'category',
      id: before!.id,
      from: 'Filtros de aire',
      to: 'Filtros de aire (nuevo)',
      slug: 'filtros-de-aire',
    });
    expect(await rowOf('filtros-de-aire')).toEqual({ ...before, name: 'Filtros de aire (nuevo)' });
    expect(await rowOf('nuevo')).toBeUndefined();
  });

  it('renames a group too', async () => {
    const rootId = await idOf(ROOT);
    expect(await renameNode(categoryForm({ id: rootId, name: 'Coche' }))).toMatchObject({
      status: 'renamed',
      kind: 'group',
      slug: ROOT,
    });
  });

  it('accepts a name that gives the node its own address (case or accents), and refuses another node\'s', async () => {
    const habitaculo = await idOf('filtros-de-habitaculo');
    expect(await renameNode(categoryForm({ id: habitaculo, name: 'FILTROS DE HABITACULO' }))).toMatchObject({
      status: 'renamed',
      to: 'FILTROS DE HABITACULO',
    });
    const before = await allCategories();
    expect(await renameNode(categoryForm({ id: habitaculo, name: 'Filtros de aire' }))).toMatchObject({
      status: 'refused_name',
      reason: 'name_taken',
      slug: 'filtros-de-aire',
      holder: 'Filtros de aire',
    });
    expect(await allCategories()).toEqual(before);
  });

  it('answers unchanged, writing nothing, for the name the node already has', async () => {
    const aceite = await idOf('aceite-de-motor');
    const before = await allCategories();
    expect(await renameNode(categoryForm({ id: aceite, name: '  Aceite de motor ' }))).toEqual({
      status: 'unchanged',
      change: 'name',
      kind: 'category',
      id: aceite,
      name: 'Aceite de motor',
      groupName: null,
    });
    expect(await allCategories()).toEqual(before);
  });

  it('answers gone for a node that does not exist or an id that is not a whole number', async () => {
    const before = await allCategories();
    for (const id of ['2000000000', 'abc', '0', '']) {
      expect(await renameNode(categoryForm({ id, name: 'Nombre nuevo' })), id).toEqual({ status: 'gone' });
    }
    expect(await allCategories()).toEqual(before);
  });
});

describe('reordering (T-9; ACs 19 to 21)', () => {
  it('moves a category one place down, renumbers its siblings and shows the order on the public tree', async () => {
    const feed = await insertFeed((await insertShop()).id);
    for (const slug of STARTING_CHILDREN) {
      await insertListedProduct({ slug: `p-${slug}`, prices: [100], categoryId: await idOf(slug), feedId: feed });
    }
    const aceite = await idOf('aceite-de-motor');
    const apartFromOrder = async () =>
      (await allCategories()).map(({ id, name, slug, parentId }) => ({ id, name, slug, parentId }));
    const before = await apartFromOrder();

    const state = await reorderNode(
      categoryForm({ id: aceite, direction: 'down', neighbourId: await idOf('filtros-de-aceite') }),
    );

    expect(state).toEqual({
      status: 'reordered',
      kind: 'category',
      id: aceite,
      name: 'Aceite de motor',
      position: 2,
      total: 5,
    });
    const order = ['filtros-de-aceite', 'aceite-de-motor', 'filtros-de-aire', 'filtros-de-combustible', 'filtros-de-habitaculo'];
    expect(await childSlugs(ROOT)).toEqual(order);
    expect((await readCategoryTreeForAdmin()).groups[0].categories.map((c) => c.slug)).toEqual(order);
    expect((await getPublicCategoryTree())[0].children.map((child) => child.slug)).toEqual(order);
    // Order only: names, addresses and groups are as they were.
    expect(await apartFromOrder()).toEqual(before);
  });

  it('moves a group up among the groups', async () => {
    const created = await createGroup(categoryForm({ name: 'Segundo grupo' }));
    if (created.status !== 'created') throw new Error('setup');
    const state = await reorderNode(categoryForm({ id: created.id, direction: 'up', neighbourId: await idOf(ROOT) }));
    expect(state).toMatchObject({ status: 'reordered', kind: 'group', position: 1, total: 2 });
    expect(await childSlugs(null)).toEqual(['segundo-grupo', ROOT]);
  });

  it('answers unchanged at the edge, and gone for a stale neighbour, a bad direction or a bad id, writing nothing', async () => {
    const before = await allCategories();
    const aceite = await idOf('aceite-de-motor');
    const habitaculo = await idOf('filtros-de-habitaculo');
    const aire = await idOf('filtros-de-aire');

    expect(await reorderNode(categoryForm({ id: aceite, direction: 'up', neighbourId: aire }))).toMatchObject({
      status: 'unchanged',
      change: 'order',
      id: aceite,
      name: 'Aceite de motor',
    });
    expect(await reorderNode(categoryForm({ id: habitaculo, direction: 'down', neighbourId: aire }))).toMatchObject({
      status: 'unchanged',
      change: 'order',
    });
    // Stale: the neighbour below aceite is filtros-de-aceite, not filtros-de-aire.
    expect(await reorderNode(categoryForm({ id: aceite, direction: 'down', neighbourId: aire }))).toEqual({ status: 'gone' });
    // A node of another level or group named as the neighbour is stale too.
    expect(await reorderNode(categoryForm({ id: aceite, direction: 'down', neighbourId: await idOf(ROOT) }))).toEqual({
      status: 'gone',
    });
    const stale: Record<string, string | number>[] = [
      { id: aceite, direction: 'sideways', neighbourId: aire },
      { id: aceite, neighbourId: aire },
      { id: aceite, direction: 'down' },
      { id: '2000000000', direction: 'down', neighbourId: aire },
      { id: 'abc', direction: 'down', neighbourId: aire },
    ];
    for (const fields of stale) {
      expect(await reorderNode(categoryForm(fields)), JSON.stringify(fields)).toEqual({ status: 'gone' });
    }
    expect(await allCategories()).toEqual(before);
  });
});

describe('moving (T-9; ACs 22 to 25)', () => {
  async function secondGroup() {
    const created = await createGroup(categoryForm({ name: 'Frenos' }));
    if (created.status !== 'created') throw new Error('setup');
    const pastillas = await createCategory(categoryForm({ groupId: created.id, name: 'Pastillas' }));
    if (pastillas.status !== 'created') throw new Error('setup');
    return created;
  }

  it('moves a category to another group, last, keeping its address, products and mappings', async () => {
    const frenos = await secondGroup();
    const aire = await idOf('filtros-de-aire');
    const product = await insertProduct({ slug: 'en-aire', categoryId: aire });
    const feed = await insertFeed((await insertShop()).id);
    await insertCategoryMapping(feed, 'Aire', aire);

    const state = await moveCategory(categoryForm({ id: aire, groupId: frenos.id }));

    expect(state).toEqual({ status: 'moved', id: aire, name: 'Filtros de aire', groupId: frenos.id, groupName: 'Frenos' });
    expect(await childSlugs('frenos')).toEqual(['pastillas', 'filtros-de-aire']);
    expect(await childSlugs(ROOT)).not.toContain('filtros-de-aire');
    expect(await rowOf('filtros-de-aire')).toMatchObject({ id: aire, slug: 'filtros-de-aire', parentId: frenos.id });
    const [kept] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(kept.categoryId).toBe(aire);
    const [mapping] = await getDb().select().from(feedCategoryMappings).where(eq(feedCategoryMappings.feedId, feed));
    expect(mapping.categoryId).toBe(aire);
  });

  it('answers unchanged for the group it is already in, and refused_target with no group chosen', async () => {
    await secondGroup();
    const before = await allCategories();
    const aire = await idOf('filtros-de-aire');
    expect(await moveCategory(categoryForm({ id: aire, groupId: await idOf(ROOT) }))).toEqual({
      status: 'unchanged',
      change: 'group',
      kind: 'category',
      id: aire,
      name: 'Filtros de aire',
      groupName: 'Mantenimiento del coche',
    });
    expect(await moveCategory(categoryForm({ id: aire, groupId: '' }))).toEqual({
      status: 'refused_target',
      reason: 'target_required',
      id: aire,
    });
    expect(await moveCategory(categoryForm({ id: aire }))).toMatchObject({ status: 'refused_target' });
    expect(await allCategories()).toEqual(before);
  });

  it('never moves a group, nor into a category or a missing group: gone, writing nothing', async () => {
    const frenos = await secondGroup();
    const before = await allCategories();
    const aire = await idOf('filtros-de-aire');
    // A group into a group.
    expect(await moveCategory(categoryForm({ id: frenos.id, groupId: await idOf(ROOT) }))).toEqual({ status: 'gone' });
    // A category into a category.
    expect(await moveCategory(categoryForm({ id: aire, groupId: await idOf('pastillas') }))).toEqual({ status: 'gone' });
    expect(await moveCategory(categoryForm({ id: aire, groupId: '2000000000' }))).toEqual({ status: 'gone' });
    expect(await moveCategory(categoryForm({ id: aire, groupId: 'abc' }))).toEqual({ status: 'gone' });
    expect(await moveCategory(categoryForm({ id: '2000000000', groupId: frenos.id }))).toEqual({ status: 'gone' });
    expect(await allCategories()).toEqual(before);
  });
});

describe('setting the filter set (S18.4 ACs 5 to 7)', () => {
  it('saves another value of the list on a category, changing that one value and nothing else', async () => {
    const aire = await idOf('filtros-de-aire');
    const before = await allCategories();

    expect(await setCategoryFilterSet(categoryForm({ id: aire, filterSet: 'engine_oil' }))).toEqual({
      status: 'filter_set_saved',
      id: aire,
      name: 'Filtros de aire',
      filterSet: 'engine_oil',
    });
    expect(await allCategories()).toEqual(
      before.map((row) => (row.id === aire ? { ...row, filterSet: 'engine_oil' } : row)),
    );

    const aceite = await idOf('aceite-de-motor');
    expect(await setCategoryFilterSet(categoryForm({ id: aceite, filterSet: 'none' }))).toEqual({
      status: 'filter_set_saved',
      id: aceite,
      name: 'Aceite de motor',
      filterSet: 'none',
    });
    expect((await rowOf('aceite-de-motor'))?.filterSet).toBe('none');
  });

  it('writes no other column, whatever extra fields a crafted form carries (AC 6)', async () => {
    const aire = await idOf('filtros-de-aire');
    const product = await insertProduct({ slug: 'en-aire', categoryId: aire });
    const before = await allCategories();
    const productsBefore = await getDb().select().from(products);

    const state = await setCategoryFilterSet(
      categoryForm({
        id: aire,
        filterSet: 'engine_oil',
        name: 'Otro nombre',
        slug: 'otra-direccion',
        parentId: 1,
        parent_id: 1,
        position: 9,
        groupId: 1,
      }),
    );

    expect(state).toMatchObject({ status: 'filter_set_saved', name: 'Filtros de aire' });
    expect(await allCategories()).toEqual(
      before.map((row) => (row.id === aire ? { ...row, filterSet: 'engine_oil' } : row)),
    );
    expect(await getDb().select().from(products)).toEqual(productsBefore);
    expect(product.id).toBeGreaterThan(0);
  });

  it('answers unchanged, writing nothing, for the value the category already has (AC 7)', async () => {
    const aceite = await idOf('aceite-de-motor');
    const before = await allCategories();
    expect(await setCategoryFilterSet(categoryForm({ id: aceite, filterSet: 'engine_oil' }))).toEqual({
      status: 'unchanged',
      change: 'filter_set',
      kind: 'category',
      id: aceite,
      name: 'Aceite de motor',
      groupName: null,
    });
    expect(await allCategories()).toEqual(before);
  });

  it('refuses a value outside the list, before any read, and a group, writing nothing (AC 5)', async () => {
    const aire = await idOf('filtros-de-aire');
    const rootId = await idOf(ROOT);
    const before = await allCategories();

    for (const value of ['brakes', 'ENGINE_OIL', 'engine oil', ' none', '', null]) {
      const form = categoryForm({ id: aire });
      if (value !== null) form.set('filterSet', value);
      expect(await setCategoryFilterSet(form), String(value)).toEqual({
        status: 'refused_filter_set',
        reason: 'not_in_list',
        id: aire,
      });
    }
    for (const value of ['engine_oil', 'none']) {
      expect(await setCategoryFilterSet(categoryForm({ id: rootId, filterSet: value })), value).toEqual({
        status: 'refused_filter_set',
        reason: 'not_a_category',
        id: rootId,
      });
    }
    expect(await allCategories()).toEqual(before);
  });

  it('answers gone for a category that does not exist or an id that is not a whole number, writing nothing (AC 5)', async () => {
    const before = await allCategories();
    for (const id of ['2000000000', 'abc', '1.5', '-1', '0', '']) {
      expect(await setCategoryFilterSet(categoryForm({ id, filterSet: 'engine_oil' })), id).toEqual({ status: 'gone' });
    }
    expect(await setCategoryFilterSet(categoryForm({ filterSet: 'engine_oil' }))).toEqual({ status: 'gone' });
    expect(await allCategories()).toEqual(before);
  });
});

describe('removing (T-8; ACs 26 to 34)', () => {
  async function fresh(name = 'Pastillas de freno') {
    const created = await createCategory(categoryForm({ groupId: await idOf(ROOT), name }));
    if (created.status !== 'created') throw new Error('setup');
    return created;
  }
  const refusal = (o: { kind: 'group' | 'category'; id: number; name: string; products?: number; mappings?: number; children?: number }) => ({
    status: 'refused_removal',
    kind: o.kind,
    id: o.id,
    name: o.name,
    products: o.products ?? 0,
    mappings: o.mappings ?? 0,
    children: o.children ?? 0,
  });

  it('refuses each blocker alone with its count: a public product, a hidden product, a mapping of an unapproved feed', async () => {
    const withPublic = await fresh('Con publico');
    await insertListedProduct({ slug: 'publico', prices: [100], categoryId: withPublic.id });
    const withHidden = await fresh('Con oculto');
    await insertListedProduct({ slug: 'oculto', prices: [100], categoryId: withHidden.id, isHidden: true });
    const withMapping = await fresh('Con asignacion');
    const unapproved = await insertFeed((await insertShop()).id, { isApproved: false });
    await insertCategoryMapping(unapproved, 'Lo que sea', withMapping.id);
    await insertCategoryMapping(unapproved, 'Otra cosa', withMapping.id);
    const before = await allCategories();

    expect(await removeNode(categoryForm({ id: withPublic.id }))).toEqual(
      refusal({ kind: 'category', id: withPublic.id, name: 'Con publico', products: 1 }),
    );
    expect(await removeNode(categoryForm({ id: withHidden.id }))).toEqual(
      refusal({ kind: 'category', id: withHidden.id, name: 'Con oculto', products: 1 }),
    );
    expect(await removeNode(categoryForm({ id: withMapping.id }))).toEqual(
      refusal({ kind: 'category', id: withMapping.id, name: 'Con asignacion', mappings: 2 }),
    );
    expect(await allCategories()).toEqual(before);
  });

  it('refuses a group that holds a category, naming the children', async () => {
    const rootId = await idOf(ROOT);
    expect(await removeNode(categoryForm({ id: rootId }))).toEqual(
      refusal({ kind: 'group', id: rootId, name: 'Mantenimiento del coche', children: 5 }),
    );
  });

  it('removes a category with no blocker; its address is then not found and free for a new node', async () => {
    const created = await fresh();
    const rootId = await idOf(ROOT);

    expect(await removeNode(categoryForm({ id: created.id }))).toEqual({
      status: 'removed',
      kind: 'category',
      id: created.id,
      name: 'Pastillas de freno',
      slug: 'pastillas-de-freno',
      groupId: rootId,
    });
    expect(await rowOf('pastillas-de-freno')).toBeUndefined();
    expect(await getPublicCategoryPage('pastillas-de-freno', 1, null, 'price-asc')).toBeNull();
    expect((await readCategoryTreeForAdmin()).groups[0].categories.map((c) => c.slug)).toEqual(STARTING_CHILDREN);

    const again = await createCategory(categoryForm({ groupId: rootId, name: 'Pastillas de freno' }));
    expect(again).toMatchObject({ status: 'created', slug: 'pastillas-de-freno' });
  });

  it('removes an empty group', async () => {
    const created = await createGroup(categoryForm({ name: 'Grupo por error' }));
    if (created.status !== 'created') throw new Error('setup');
    expect(await removeNode(categoryForm({ id: created.id }))).toMatchObject({
      status: 'removed',
      kind: 'group',
      slug: 'grupo-por-error',
      groupId: null,
    });
    expect(await childSlugs(null)).toEqual([ROOT]);
  });

  it('refuses the engine-oil category by the one rule only: a product, a mapping, a child, each alone, naming that reason (S18.4 AC 22)', async () => {
    const aceite = await idOf('aceite-de-motor');
    expect(await renameNode(categoryForm({ id: aceite, name: 'Aceites' }))).toMatchObject({ status: 'renamed' });
    const oil = { kind: 'category' as const, id: aceite, name: 'Aceites' };

    const product = await insertProduct({ slug: 'aceite-retenido', categoryId: aceite });
    let before = await allCategories();
    expect(await removeNode(categoryForm({ id: aceite }))).toEqual(refusal({ ...oil, products: 1 }));
    expect(await allCategories()).toEqual(before);
    await getDb().delete(products).where(eq(products.id, product.id));

    const feed = await insertFeed((await insertShop()).id);
    await insertCategoryMapping(feed, 'Aceites', aceite);
    before = await allCategories();
    expect(await removeNode(categoryForm({ id: aceite }))).toEqual(refusal({ ...oil, mappings: 1 }));
    expect(await allCategories()).toEqual(before);
    await getDb().delete(feedCategoryMappings).where(eq(feedCategoryMappings.categoryId, aceite));

    const child = await insertCategory({ slug: 'bajo-el-aceite', name: 'Bajo el aceite', parentId: aceite });
    before = await allCategories();
    expect(await removeNode(categoryForm({ id: aceite }))).toEqual(refusal({ ...oil, children: 1 }));
    expect(await allCategories()).toEqual(before);
    await getDb().delete(categories).where(eq(categories.id, child.id));
  });

  it('removes the engine-oil category when it holds nothing, with no flag of its own, and no other setting changes (S18.4 AC 22, 23)', async () => {
    const aceite = await idOf('aceite-de-motor');
    const group = await insertCategory({ slug: 'otro-grupo', name: 'Otro grupo', position: 1 });
    const second = await insertCategory({ slug: 'otro-aceite', name: 'Otro aceite', parentId: group.id, filterSet: 'engine_oil' });
    const rootId = await idOf(ROOT);
    const others = (await allCategories()).filter((row) => row.id !== aceite);

    const state = await removeNode(categoryForm({ id: aceite }));

    expect(state).toEqual({
      status: 'removed',
      kind: 'category',
      id: aceite,
      name: 'Aceite de motor',
      slug: 'aceite-de-motor',
      groupId: rootId,
    });
    expect(await rowOf('aceite-de-motor')).toBeUndefined();
    expect(await allCategories()).toEqual(others);
    expect((await rowOf('otro-aceite'))?.filterSet).toBe('engine_oil');
    expect(second.id).toBeGreaterThan(0);
  });

  it('answers a refusal of any category with no engine-oil field (S18.4 AC 22)', async () => {
    const rootId = await idOf(ROOT);
    const state = await removeNode(categoryForm({ id: rootId }));
    expect(state).toMatchObject({ status: 'refused_removal', children: 5 });
    expect(state).not.toHaveProperty('engineOil');
  });

  it('answers gone for a node that does not exist or an id that is not a whole number', async () => {
    for (const id of ['2000000000', 'abc', '']) {
      expect(await removeNode(categoryForm({ id })), id).toEqual({ status: 'gone' });
    }
  });

  it('refuses, not fails, when a product committed while the removal waited on the row lock (AC 31)', async () => {
    const created = await fresh();
    await withSecondConnection(async (client) => {
      await client.query('begin');
      // The foreign key check of this insert holds FOR KEY SHARE on the category row until commit.
      await client.query(`insert into products (slug, title, category_id) values ('llega-a-tiempo', 'Llega', $1)`, [
        created.id,
      ]);

      const pending = removeNode(categoryForm({ id: created.id }));
      expect(await untilLockWait(pending)).toBe(true);
      await client.query('commit');

      expect(await pending).toMatchObject({ status: 'refused_removal', products: 1 });
    });
    expect(await rowOf('pastillas-de-freno')).toBeDefined();
  });

  it('leaves the store whole when a product races in after the removal committed: the late insert fails on the key', async () => {
    const created = await fresh();
    expect(await removeNode(categoryForm({ id: created.id }))).toMatchObject({ status: 'removed' });
    await expect(
      getDb().execute(sql`insert into products (slug, title, category_id) values ('tarde', 'Tarde', ${created.id})`),
    ).rejects.toMatchObject({ cause: { code: '23503' } });
  });
});
