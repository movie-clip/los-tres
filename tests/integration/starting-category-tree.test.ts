import { readFileSync } from 'node:fs';
import path from 'node:path';

import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ensureStartingCategoryTree, FIXED_CATEGORY_TREE } from '@/db/category-tree';
import { closeDb, getDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { categories, feedCategoryMappings, products } from '@/db/schema';

import {
  insertCategory,
  insertCategoryMapping,
  insertFeed,
  insertProduct,
  insertShop,
} from '../support/catalogue';
import { resetDatabase } from '../support/db';

beforeEach(resetDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(closeDb);

const allCategories = () => getDb().select().from(categories).orderBy(asc(categories.id));

/** The six starting rows as the owner shipped them (S18.1 AC 41), without ids; the filter set of S18.4. */
const startingRows = [
  { slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche', position: 0, parentSlug: null, filterSet: 'none' },
  { slug: 'aceite-de-motor', name: 'Aceite de motor', position: 0, parentSlug: 'mantenimiento-del-coche', filterSet: 'engine_oil' },
  { slug: 'filtros-de-aceite', name: 'Filtros de aceite', position: 1, parentSlug: 'mantenimiento-del-coche', filterSet: 'none' },
  { slug: 'filtros-de-aire', name: 'Filtros de aire', position: 2, parentSlug: 'mantenimiento-del-coche', filterSet: 'none' },
  { slug: 'filtros-de-combustible', name: 'Filtros de combustible', position: 3, parentSlug: 'mantenimiento-del-coche', filterSet: 'none' },
  { slug: 'filtros-de-habitaculo', name: 'Filtros de habitáculo', position: 4, parentSlug: 'mantenimiento-del-coche', filterSet: 'none' },
];

async function treeRows() {
  const rows = await allCategories();
  const slugById = new Map(rows.map((row) => [row.id, row.slug]));
  return rows.map((row) => ({
    slug: row.slug,
    name: row.name,
    position: row.position,
    parentSlug: row.parentId === null ? null : (slugById.get(row.parentId) ?? '?'),
    filterSet: row.filterSet,
  }));
}

describe('the starting category tree (S18.1 R7, ACs 41 to 43)', () => {
  it('exists after the reset: the six starting rows, root first', async () => {
    expect(await treeRows()).toEqual(startingRows);
  });

  it('on an empty table every start creates the six, root before children, with today\'s names, addresses and order', async () => {
    vi.stubEnv('SEED_DEMO_DATA', '');
    await getDb().delete(categories);
    expect(await allCategories()).toEqual([]);

    await runMigrations(getDb());
    const first = await allCategories();
    expect(await treeRows()).toEqual(startingRows);
    // The root is inserted first, so its id is the lowest.
    expect(first[0].parentId).toBeNull();

    await runMigrations(getDb());
    expect(await allCategories()).toEqual(first);
  });

  it('on a table holding any category, two starts write nothing: a rename, a move and a removal stay', async () => {
    const group = await insertCategory({ slug: 'grupo-propio', name: 'Grupo propio', position: 1 });
    await getDb()
      .update(categories)
      .set({ name: 'Filtros de aire (nuevo)' })
      .where(eq(categories.slug, 'filtros-de-aire'));
    await getDb()
      .update(categories)
      .set({ parentId: group.id, position: 0 })
      .where(eq(categories.slug, 'filtros-de-aceite'));
    await getDb()
      .update(categories)
      .set({ position: 9 })
      .where(eq(categories.slug, 'aceite-de-motor'));
    await getDb().delete(categories).where(eq(categories.slug, 'filtros-de-combustible'));
    const before = await allCategories();

    await runMigrations(getDb());
    await ensureStartingCategoryTree(getDb());

    expect(await allCategories()).toEqual(before);
  });

  it('keeps an admin\'s filter-set change through every later start: engine oil off, another category on (S18.4 AC 33)', async () => {
    await getDb().update(categories).set({ filterSet: 'none' }).where(eq(categories.slug, 'aceite-de-motor'));
    await getDb().update(categories).set({ filterSet: 'engine_oil' }).where(eq(categories.slug, 'filtros-de-aire'));
    const before = await allCategories();

    await runMigrations(getDb());
    await ensureStartingCategoryTree(getDb());
    await runMigrations(getDb());

    expect(await allCategories()).toEqual(before);
    const sets = Object.fromEntries((await allCategories()).map((row) => [row.slug, row.filterSet]));
    expect(sets['aceite-de-motor']).toBe('none');
    expect(sets['filtros-de-aire']).toBe('engine_oil');
  });

  it('a table holding only an unrelated category is not empty: none of the six is created', async () => {
    await getDb().delete(categories);
    const own = await insertCategory({ slug: 'solo-esta', name: 'Solo esta' });

    await ensureStartingCategoryTree(getDb());

    expect(await allCategories()).toEqual([
      expect.objectContaining({ id: own.id, slug: 'solo-esta', name: 'Solo esta', parentId: null }),
    ]);
  });

  it('keeps the constant as the starting data (A9)', () => {
    expect([FIXED_CATEGORY_TREE.slug, ...FIXED_CATEGORY_TREE.children.map((child) => child.slug)]).toEqual(
      startingRows.map((row) => row.slug),
    );
  });
});

// Migration 0004 runs once per database, before the starting tree is created. The test
// database already applied it on an empty schema, so its statements are run here
// against legacy data (the seven demo categories of the earlier tree).
describe('migration 0004_retire_legacy_demo_categories (S4.0, D-3)', () => {
  const statements = readFileSync(
    path.resolve(process.cwd(), 'src/db/migrations/0004_retire_legacy_demo_categories.sql'),
    'utf8',
  )
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);

  async function runRetirement() {
    for (const statement of statements) await getDb().execute(sql.raw(statement));
  }

  async function seedLegacy() {
    const automovil = await insertCategory({ slug: 'automovil', name: 'Automóvil' });
    const herramientas = await insertCategory({ slug: 'herramientas', name: 'Herramientas' });
    const legacyChildren: Record<string, number> = {};
    for (const [slug, parent] of [
      ['filtros', automovil],
      ['escobillas-y-bombillas', automovil],
      ['aceites-y-lubricantes', automovil],
      ['herramientas-electricas', herramientas],
      ['herramientas-manuales', herramientas],
    ] as const) {
      legacyChildren[slug] = (await insertCategory({ slug, name: slug, parentId: parent.id })).id;
    }
    return { automovil, herramientas, legacyChildren };
  }

  it('has the retirement statements split on the drizzle breakpoint', () => {
    expect(statements.length).toBeGreaterThanOrEqual(4);
  });

  it('removes the seven legacy categories, their mappings, and unassigns their products', async () => {
    const { legacyChildren } = await seedLegacy();
    const shop = await insertShop();
    const feed = await insertFeed(shop.id);
    await insertCategoryMapping(feed, 'Recambios > Filtros', legacyChildren.filtros);
    await insertCategoryMapping(feed, 'Herramienta manual', legacyChildren['herramientas-manuales']);
    const legacyProduct = await insertProduct({ slug: 'producto-en-filtros', categoryId: legacyChildren.filtros });
    const unmappedProduct = await insertProduct({ slug: 'producto-sin-categoria', categoryId: null });

    await runRetirement();

    const slugs = (await allCategories()).map((row) => row.slug).sort();
    expect(slugs).toEqual(startingRows.map((row) => row.slug).sort());
    expect(await getDb().select().from(feedCategoryMappings)).toEqual([]);
    const [moved] = await getDb().select().from(products).where(eq(products.id, legacyProduct.id));
    expect(moved.categoryId).toBeNull();
    const [untouched] = await getDb().select().from(products).where(eq(products.id, unmappedProduct.id));
    expect(untouched.categoryId).toBeNull();
  });

  it('keeps the starting tree, its mappings and products, and any other category', async () => {
    await seedLegacy();
    const [startingChild] = await getDb().select().from(categories).where(eq(categories.slug, 'filtros-de-aire'));
    const own = await insertCategory({ slug: 'categoria-propia', name: 'Propia' });
    const shop = await insertShop();
    const feed = await insertFeed(shop.id);
    await insertCategoryMapping(feed, 'Recambios > Filtros de aire', startingChild.id);
    const startingProduct = await insertProduct({ slug: 'producto-en-aire', categoryId: startingChild.id });
    const ownProduct = await insertProduct({ slug: 'producto-propio', categoryId: own.id });
    const startingBefore = (await allCategories()).filter((row) =>
      startingRows.some((expected) => expected.slug === row.slug),
    );

    await runRetirement();

    const after = await allCategories();
    expect(after.filter((row) => startingRows.some((expected) => expected.slug === row.slug))).toEqual(startingBefore);
    expect(after.map((row) => row.slug)).toContain('categoria-propia');
    expect(await getDb().select().from(feedCategoryMappings)).toHaveLength(1);
    const [keptStarting] = await getDb().select().from(products).where(eq(products.id, startingProduct.id));
    const [keptOwn] = await getDb().select().from(products).where(eq(products.id, ownProduct.id));
    expect(keptStarting.categoryId).toBe(startingChild.id);
    expect(keptOwn.categoryId).toBe(own.id);
  });

  it('is safe on a database with no legacy categories, and when run twice', async () => {
    const before = await allCategories();
    await runRetirement();
    await runRetirement();
    expect(await allCategories()).toEqual(before);
  });
});
