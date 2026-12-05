import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { products } from '@/db/schema';
import {
  assignCategory,
  createCategoryAndAssign,
  listCategoryMappingsForAdmin,
  markOutsideScope,
  removeCategoryMapping,
  type CategoryWrite,
} from '@/server/admin/category-mappings';
import { createCategory, createGroup, removeNode, renameNode, reorderNode } from '@/server/admin/category-tree';
import { driverErrorCode } from '@/server/error-code';

import {
  ABSENT_VIEW,
  aFeed,
  allRecords,
  categoryBySlug,
  categoryForm,
  fiveTargets,
  productIn,
  publicView,
  rootCategory,
  rowsApartFromCategory,
  withFailingMappingWrites,
  withFailingProductUpdates,
} from '../support/categories';
import { allCategories, childSlugs, rowOf } from '../support/category-tree';
import { resetDatabase } from '../support/db';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// S18.2 (T18.2.1, T18.2.2), the create-and-map writer, called directly as the action does after the
// role and origin checks (those are in category-mapping-actions.test.ts): the group and name rules of
// #542 for the new category, the refusal order, saves at the same moment, one write (ruling 4), the
// S4.2 effect on products, guardrail 1, the category kept after its mapping goes, and the targets.

beforeEach(async () => {
  await resetDatabase();
});
afterAll(async () => {
  await closeDb();
});

const CAT = 'Filtros';
const NAME = 'Pastillas de freno';
const SLUG = 'pastillas-de-freno';

const createAndMap = (fields: Record<string, string | number>) => createCategoryAndAssign(categoryForm(fields));

/** A carried, not-reviewed feed category with one uncategorised product, and a valid create form for it. */
async function world() {
  const root = await rootCategory();
  const { feedId } = await aFeed();
  const product = await productIn(feedId, CAT);
  return { root, feedId, product, fields: { feedId, feedCategory: CAT, name: NAME, groupId: root.id } };
}

/** The three things one write must keep or drop together (AC 19 to 21). */
async function snapshot() {
  return { tree: await allCategories(), records: await allRecords(), placed: await categoryBySlug() };
}

function created(result: CategoryWrite) {
  if (result.status !== 'created') throw new Error(`expected created, got ${JSON.stringify(result)}`);
  return result;
}

const settled = (result: CategoryWrite) => (result.status === 'refused_new' ? `refused_new:${result.reason}` : result.status);

describe('a create-and-map save creates the category and maps the row to it (AC 13, 14, 17, 19, 24)', () => {
  it('creates the category from the name, last in the chosen group, and maps the feed category to it', async () => {
    const { root, feedId, product, fields } = await world();
    const lastBefore = (await childSlugs(root.slug)).at(-1);

    const result = created(await createAndMap(fields));

    const row = await rowOf(SLUG);
    expect(result).toEqual({
      status: 'created',
      feedId,
      feedCategory: CAT,
      previous: { kind: 'not_reviewed' },
      stored: { kind: 'mapped', targetId: row.id, targetName: NAME },
      productsChanged: 1,
      category: { id: row.id, name: NAME, slug: SLUG, groupId: root.id, groupName: root.name },
    });
    expect(row).toMatchObject({ name: NAME, parentId: root.id });
    expect((await childSlugs(root.slug)).slice(-2)).toEqual([lastBefore, SLUG]);
    expect(await allRecords()).toMatchObject([{ feedId, feedCategory: CAT, categoryId: row.id }]);
    expect((await categoryBySlug())[product.slug]).toBe(row.id);
  });

  it('lands last in a group that is not the first one, and in an empty group', async () => {
    const { feedId } = await world();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');

    const first = created(await createAndMap({ feedId, feedCategory: CAT, name: 'Discos', groupId: group.id }));
    expect(first.category).toMatchObject({ groupId: group.id, groupName: 'Frenos', slug: 'discos' });
    expect(await childSlugs('frenos')).toEqual(['discos']);

    const { feedId: other } = await aFeed();
    await productIn(other, 'Pastillas');
    created(await createAndMap({ feedId: other, feedCategory: 'Pastillas', name: NAME, groupId: group.id }));
    expect(await childSlugs('frenos')).toEqual(['discos', SLUG]);
  });
});

describe('the group must be a group that still exists (AC 5, 6)', () => {
  it.each<[string, Record<string, string | number> | 'absent', string]>([
    ['absent', 'absent', 'group_required'],
    ['empty', { groupId: '' }, 'group_required'],
    ['not a number', { groupId: 'abc' }, 'group_gone'],
    ['not a whole number', { groupId: '1.5' }, 'group_gone'],
    ['an id that does not exist', { groupId: '2000000000' }, 'group_gone'],
  ])('a group that is %s is refused, echoes what was typed and writes nothing', async (_label, group, reason) => {
    const { feedId } = await world();
    const before = await snapshot();
    const fields: Record<string, string | number> = { feedId, feedCategory: CAT, name: `  ${NAME}` };
    if (group !== 'absent') Object.assign(fields, group);

    expect(await createAndMap(fields)).toEqual({
      status: 'refused_new',
      reason,
      feedId,
      feedCategory: CAT,
      typedName: `  ${NAME}`,
      typedGroupId: group === 'absent' ? '' : String(group.groupId),
      slug: null,
      holder: null,
    });
    expect(await snapshot()).toEqual(before);
  });

  it('a category\'s id is not a group: refused as gone, nothing written', async () => {
    const { feedId } = await world();
    const [aceite] = await fiveTargets();
    const before = await snapshot();

    expect(await createAndMap({ feedId, feedCategory: CAT, name: NAME, groupId: aceite.id })).toMatchObject({
      status: 'refused_new',
      reason: 'group_gone',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('an empty group removed after the page was read is refused as gone, nothing written', async () => {
    const { feedId } = await world();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    await removeNode(categoryForm({ id: group.id }));
    const before = await snapshot();

    expect(await createAndMap({ feedId, feedCategory: CAT, name: NAME, groupId: group.id })).toMatchObject({
      status: 'refused_new',
      reason: 'group_gone',
    });
    expect(await snapshot()).toEqual(before);
  });
});

describe('the name follows every rule of the category list (AC 13 to 16)', () => {
  const sixty = 'A'.repeat(60);

  it.each<[string, string, string]>([
    ['empty', '', 'name_required'],
    ['only spaces', '   ', 'name_required'],
    ['61 characters', 'A'.repeat(61), 'name_too_long'],
    ['only symbols', '!!!', 'name_no_address'],
  ])('a name that is %s is refused, echoed untrimmed, and writes nothing', async (_label, name, reason) => {
    const { root, feedId } = await world();
    const before = await snapshot();

    expect(await createAndMap({ feedId, feedCategory: CAT, name, groupId: root.id })).toEqual({
      status: 'refused_new',
      reason,
      feedId,
      feedCategory: CAT,
      typedName: name,
      typedGroupId: String(root.id),
      slug: null,
      holder: null,
    });
    expect(await snapshot()).toEqual(before);
  });

  it('accepts 60 characters, stored trimmed', async () => {
    const { root, feedId } = await world();

    const result = created(await createAndMap({ feedId, feedCategory: CAT, name: `  ${sixty} `, groupId: root.id }));

    expect(result.category).toMatchObject({ name: sixty, slug: 'a'.repeat(60) });
    expect(await rowOf('a'.repeat(60))).toMatchObject({ name: sixty });
  });

  it('takes the address from the name, accents and case removed', async () => {
    const { root, feedId } = await world();

    const result = created(await createAndMap({ feedId, feedCategory: CAT, name: 'Líquido de FRENOS', groupId: root.id }));

    expect(result.category.slug).toBe('liquido-de-frenos');
  });

  it('refuses a clash with a category in the same group, naming it, with no suffix', async () => {
    const { root, feedId } = await world();
    const [aceite] = await fiveTargets();
    const before = await snapshot();

    expect(await createAndMap({ feedId, feedCategory: CAT, name: ` ${aceite.name.toUpperCase()}`, groupId: root.id })).toEqual({
      status: 'refused_new',
      reason: 'name_taken',
      feedId,
      feedCategory: CAT,
      typedName: ` ${aceite.name.toUpperCase()}`,
      typedGroupId: String(root.id),
      slug: aceite.slug,
      holder: { name: aceite.name, kind: 'category' },
    });
    expect(await snapshot()).toEqual(before);
  });

  it('refuses a clash with a category of another group, with a group, and with another node\'s current or old name', async () => {
    const { root, feedId } = await world();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    const discos = await createCategory(categoryForm({ groupId: group.id, name: 'Discos' }));
    const zapatas = await createCategory(categoryForm({ groupId: group.id, name: 'Zapatas' }));
    if (discos.status !== 'created' || zapatas.status !== 'created') throw new Error('setup');
    // Zapatas keeps its address `zapatas`; its current name gives `tambores`.
    await renameNode(categoryForm({ id: zapatas.id, name: 'Tambores' }));
    const before = await snapshot();

    const cases: [string, string, { name: string; kind: 'group' | 'category' }][] = [
      ['Discos', 'discos', { name: 'Discos', kind: 'category' }],
      ['Frenos', 'frenos', { name: 'Frenos', kind: 'group' }],
      ['Zapatas', 'zapatas', { name: 'Tambores', kind: 'category' }],
      ['Tambores', 'tambores', { name: 'Tambores', kind: 'category' }],
    ];
    for (const [name, slug, holder] of cases) {
      expect(await createAndMap({ feedId, feedCategory: CAT, name, groupId: root.id }), name).toMatchObject({
        status: 'refused_new',
        reason: 'name_taken',
        slug,
        holder,
      });
    }
    expect(await snapshot()).toEqual(before);
  });
});

describe('the first refusal is the answer (refusal order)', () => {
  it('a bad name wins over a bad group, and over a feed that does not exist', async () => {
    const { root, feedId } = await world();

    expect(await createAndMap({ feedId, feedCategory: CAT, name: '', groupId: 'abc' })).toMatchObject({
      status: 'refused_new',
      reason: 'name_required',
    });
    expect(await createAndMap({ feedId: 2000000000, feedCategory: CAT, name: '!!!', groupId: root.id })).toMatchObject({
      status: 'refused_new',
      reason: 'name_no_address',
      feedId: 2000000000,
    });
  });

  it('a feed category the feed does not carry wins over a group that is gone', async () => {
    const { feedId } = await world();

    expect(await createAndMap({ feedId, feedCategory: 'No existe', name: NAME, groupId: 2000000000 })).toEqual({
      status: 'refused',
      reason: 'gone',
      feedId,
      feedCategory: 'No existe',
    });
  });

  it('a group that is gone wins over a taken name', async () => {
    const { feedId } = await world();
    const [aceite] = await fiveTargets();

    expect(await createAndMap({ feedId, feedCategory: CAT, name: aceite.name, groupId: 2000000000 })).toMatchObject({
      status: 'refused_new',
      reason: 'group_gone',
      slug: null,
      holder: null,
    });
  });

  it('a row that cannot be read is the existing gone refusal, before the name', async () => {
    const { root } = await world();

    expect(await createAndMap({ feedId: 'abc', feedCategory: CAT, name: '', groupId: root.id })).toEqual({
      status: 'refused',
      reason: 'gone',
      feedId: null,
      feedCategory: CAT,
    });
  });
});

describe('saves at the same moment each end in one answer, never a throw (AC 18)', () => {
  it('a create-and-map and a tree create of the same address leave one category; the other is refused', async () => {
    const { root, feedId, fields } = await world();

    const [mapped, tree] = await Promise.all([
      createAndMap(fields),
      createCategory(categoryForm({ groupId: root.id, name: NAME })),
    ]);

    expect((await allCategories()).filter((row) => row.slug === SLUG)).toHaveLength(1);
    expect([mapped.status, tree.status].filter((status) => status === 'created')).toHaveLength(1);
    if (mapped.status === 'created') expect(tree).toMatchObject({ status: 'refused_name', reason: 'name_taken' });
    else expect(mapped).toMatchObject({ status: 'refused_new', reason: 'name_taken', slug: SLUG });
    const record = (await allRecords()).find((row) => row.feedId === feedId);
    if (mapped.status === 'created') expect(record?.categoryId).toBe(mapped.category.id);
    else expect(record).toBeUndefined();
  });

  it('a create-and-map and an assign on the same feed category both settle', async () => {
    const { feedId, fields } = await world();
    const [aceite] = await fiveTargets();

    const results = await Promise.all([
      createAndMap(fields),
      assignCategory(categoryForm({ feedId, feedCategory: CAT, target: aceite.id })),
    ]);

    expect(results.map(settled).sort()).toEqual(['created', 'saved']);
    expect(await allRecords()).toHaveLength(1);
  });

  it('a create-and-map and a reorder of the same group both settle', async () => {
    const { root, fields } = await world();
    const [first, second] = await fiveTargets();

    const results = await Promise.all([
      createAndMap(fields),
      reorderNode(categoryForm({ id: first.id, direction: 'down', neighbourId: second.id })),
    ]);

    expect(results.map((result) => result.status)).toEqual(['created', 'reordered']);
    expect(await childSlugs(root.slug)).toContain(SLUG);
  });
});

describe('one write: if either write fails, neither is kept (ruling 4; AC 19 to 21)', () => {
  it('a failing mapping record write leaves the categories, the records and the products as they were', async () => {
    const { fields } = await world();
    const before = await snapshot();

    const error = await withFailingMappingWrites(() => createAndMap(fields)).then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(driverErrorCode(error)).toBe('P0001');
    expect(await snapshot()).toEqual(before);
    expect(await rowOf(SLUG)).toBeUndefined();
  });

  it('a failing product update leaves the categories, the records and the products as they were', async () => {
    const { feedId, fields } = await world();
    // A second uncategorised product in the same feed category, so the row trigger fires.
    await productIn(feedId, CAT);
    const before = await snapshot();

    const error = await withFailingProductUpdates(() => createAndMap(fields)).then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(driverErrorCode(error)).toBe('P0001');
    expect(await snapshot()).toEqual(before);
    expect(await rowOf(SLUG)).toBeUndefined();
  });
});

describe('the effect on products is the S4.2 one (AC 22, 23)', () => {
  it('from not reviewed: fills only products with no category, and counts them', async () => {
    const { root, feedId, product, fields } = await world();
    const [aceite] = await fiveTargets();
    const kept = await productIn(feedId, CAT, { categoryId: aceite.id });
    const second = await productIn(feedId, CAT);

    const result = created(await createAndMap(fields));

    expect(result.productsChanged).toBe(2);
    const placed = await categoryBySlug();
    expect([placed[product.slug], placed[second.slug], placed[kept.slug]]).toEqual([result.category.id, result.category.id, aceite.id]);
    expect(result.category.groupId).toBe(root.id);
  });

  it('from outside scope: fills only products with no category', async () => {
    const { feedId, product, fields } = await world();
    const [aceite] = await fiveTargets();
    const kept = await productIn(feedId, CAT, { categoryId: aceite.id });
    await markOutsideScope(categoryForm({ feedId, feedCategory: CAT }));

    const result = created(await createAndMap(fields));

    expect(result).toMatchObject({ previous: { kind: 'outside' }, productsChanged: 1 });
    const placed = await categoryBySlug();
    expect([placed[product.slug], placed[kept.slug]]).toEqual([result.category.id, aceite.id]);
  });

  it('from mapped: moves only the old target\'s products, leaves the old target as it was, and the reader shows the new mapping', async () => {
    const { feedId, product, fields } = await world();
    const [aceite, filtro] = await fiveTargets();
    await assignCategory(categoryForm({ feedId, feedCategory: CAT, target: aceite.id }));
    const elsewhere = await productIn(feedId, CAT, { categoryId: filtro.id });
    const aceiteRow = await rowOf(aceite.slug);

    const result = created(await createAndMap(fields));

    expect(result).toMatchObject({
      previous: { kind: 'mapped', targetId: aceite.id, targetName: aceite.name },
      productsChanged: 1,
    });
    const placed = await categoryBySlug();
    expect([placed[product.slug], placed[elsewhere.slug]]).toEqual([result.category.id, filtro.id]);
    expect(await rowOf(aceite.slug)).toEqual(aceiteRow);
    const feed = (await listCategoryMappingsForAdmin()).feeds.find((candidate) => candidate.id === feedId);
    expect(feed?.rows).toEqual([
      { feedCategory: CAT, productCount: 2, state: { kind: 'mapped', targetId: result.category.id, targetName: NAME } },
    ]);
  });
});

describe('guardrail 1: the save changes a category and nothing else, and publishes nothing by itself (AC 26, 27)', () => {
  it('no product, offer, feed or shop row differs afterwards but the category, and a hidden product stays hidden', async () => {
    const { feedId, fields } = await world();
    const hidden = await productIn(feedId, CAT, { product: { isHidden: true } });
    const before = await rowsApartFromCategory();

    const result = created(await createAndMap(fields));

    expect(await rowsApartFromCategory()).toEqual(before);
    const [row] = await getDb()
      .select({ isHidden: products.isHidden, categoryId: products.categoryId })
      .from(products)
      .where(eq(products.id, hidden.id));
    expect(row).toEqual({ isHidden: true, categoryId: result.category.id });
    // The plain product of the world is public in the new category now; the hidden one is on no reader.
    expect(await publicView({ productSlug: hidden.slug, offerId: hidden.offerId, categorySlug: SLUG })).toMatchObject({
      productPage: false,
      sitemapProduct: false,
      go: 404,
    });
  });

  it.each<[string, { approved?: boolean; shopApproved?: boolean }]>([
    ['a feed that is not approved', { approved: false }],
    ['a feed whose shop is not approved', { shopApproved: false }],
  ])('on %s the product stays off every public reader and the new category has no page', async (_label, flags) => {
    const root = await rootCategory();
    const { feedId } = await aFeed(flags);
    const product = await productIn(feedId, CAT);
    const view = () => publicView({ productSlug: product.slug, offerId: product.offerId, categorySlug: SLUG });
    expect(await view()).toEqual(ABSENT_VIEW);

    created(await createAndMap({ feedId, feedCategory: CAT, name: NAME, groupId: root.id }));

    expect(await view()).toEqual(ABSENT_VIEW);
  });
});

describe('removing, outside scope or changing the mapping later keeps the category (AC 29)', () => {
  it('after each, the category has the same name, address, parent and place, and is still a target', async () => {
    const { feedId, fields } = await world();
    const result = created(await createAndMap(fields));
    const row = await rowOf(SLUG);
    const [aceite] = await fiveTargets();

    const steps: [string, () => Promise<CategoryWrite>][] = [
      ['remove', () => removeCategoryMapping(categoryForm({ feedId, feedCategory: CAT }))],
      ['back to the new one', () => assignCategory(categoryForm({ feedId, feedCategory: CAT, target: result.category.id }))],
      ['outside', () => markOutsideScope(categoryForm({ feedId, feedCategory: CAT }))],
      ['back to the new one', () => assignCategory(categoryForm({ feedId, feedCategory: CAT, target: result.category.id }))],
      ['another category', () => assignCategory(categoryForm({ feedId, feedCategory: CAT, target: aceite.id }))],
    ];
    for (const [label, step] of steps) {
      expect(await step(), label).toMatchObject({ status: 'saved' });
      expect(await rowOf(SLUG), label).toEqual(row);
      const { targets } = await listCategoryMappingsForAdmin();
      expect(targets.map((target) => target.id), label).toContain(result.category.id);
    }
  });
});

describe('the targets after a create-and-map (AC 31, 32)', () => {
  it('list the new category last in its group, with the group, in tree order, and never a group', async () => {
    const { root, feedId } = await world();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    const discos = await createCategory(categoryForm({ groupId: group.id, name: 'Discos' }));
    if (discos.status !== 'created') throw new Error('setup');
    // Frenos first among the groups.
    await reorderNode(categoryForm({ id: group.id, direction: 'up', neighbourId: root.id }));

    const result = created(await createAndMap({ feedId, feedCategory: CAT, name: NAME, groupId: group.id }));
    const page = await listCategoryMappingsForAdmin();

    const five = await fiveTargets();
    expect(page.targets).toEqual([
      { id: discos.id, name: 'Discos', groupId: group.id, groupName: 'Frenos' },
      { id: result.category.id, name: NAME, groupId: group.id, groupName: 'Frenos' },
      ...five.map(({ id, name }) => ({ id, name, groupId: root.id, groupName: root.name })),
    ]);
    expect(page.groups).toEqual([
      { id: group.id, name: 'Frenos' },
      { id: root.id, name: root.name },
    ]);
    expect(page.targets.map((target) => target.id)).not.toContain(group.id);
  });
});
