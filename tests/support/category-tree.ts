import { asc, eq, sql } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { categories } from '@/db/schema';

import { assertTestDatabase } from './db';

// S18.1 scaffolding for the category tree tests. Ids are looked up by slug, never typed:
// resetDatabase restores the six starting rows, and a test adds its own nodes.

/** Every category row, by id. */
export async function allCategories() {
  return getDb().select().from(categories).orderBy(asc(categories.id));
}

/** The id of the node with this address; throws when there is none, so a typo fails loudly. */
export async function idOf(slug: string): Promise<number> {
  const [row] = await getDb().select({ id: categories.id }).from(categories).where(eq(categories.slug, slug));
  if (!row) throw new Error(`no category ${slug}`);
  return row.id;
}

/** The stored row of the node with this address, or undefined. */
export async function rowOf(slug: string) {
  const [row] = await getDb().select().from(categories).where(eq(categories.slug, slug));
  return row;
}

/** Slugs of the children of `parentSlug` (null: the groups) in the tree order (position, name, id). */
export async function childSlugs(parentSlug: string | null): Promise<string[]> {
  const rows = await getDb()
    .select()
    .from(categories)
    .orderBy(asc(categories.position), asc(categories.name), asc(categories.id));
  const parentId = parentSlug === null ? null : (rows.find((row) => row.slug === parentSlug)?.id ?? -1);
  return rows.filter((row) => row.parentId === parentId).map((row) => row.slug);
}

/**
 * Runs `run` while every update of a category to position `failAt` raises SQLSTATE P0001 with the
 * row's name in the message, so a leak of the failure text shows in a log or a state. The trigger is
 * dropped in `finally`: resetDatabase deletes rows, not triggers.
 */
export async function withFailingCategoryUpdate<T>(failAt: number, run: () => Promise<T>): Promise<T> {
  await assertTestDatabase();
  const db = getDb();
  await db.execute(sql`
    create or replace function test_fail_category_update() returns trigger language plpgsql as $$
    begin
      raise exception 'boom %', new.name using errcode = 'P0001';
    end;
    $$`);
  await db.execute(sql.raw(`
    create trigger test_fail_category_update before update on categories
    for each row when (new.position = ${Number(failAt)}) execute function test_fail_category_update()`));
  try {
    return await run();
  } finally {
    await db.execute(sql`drop trigger if exists test_fail_category_update on categories`);
    await db.execute(sql`drop function if exists test_fail_category_update()`);
  }
}
