import { readFileSync } from 'node:fs';
import path from 'node:path';

import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { categories } from '@/db/schema';

import { insertCategory, insertCategoryMapping, insertFeed, insertListedProduct, insertShop } from '../support/catalogue';
import { idOf } from '../support/category-tree';
import { resetDatabase } from '../support/db';
import { pgErrorOf } from '../support/pg-error';

beforeEach(resetDatabase);
afterAll(closeDb);

// S18.4 (US-18.4 AC 20, 33), test target 4: migration 0013_category_filter_set. The test database already
// applied it on an empty table, so, as offer-text-migration.test.ts does for 0012, its statements run here
// again against stored rows: inside a transaction that first removes what 0013 added, so the "before" state
// is real, and that is rolled back at the end so no other test sees it.

const statements = readFileSync(
  path.resolve(process.cwd(), 'src/db/migrations/0013_category_filter_set.sql'),
  'utf8',
)
  .split('--> statement-breakpoint')
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

class Rollback extends Error {}

type Run = (text: string) => Promise<{ rows: Record<string, unknown>[] }>;

async function withinRolledBackTransaction(body: (run: Run) => Promise<void>) {
  await expect(
    getDb().transaction(async (tx) => {
      const run: Run = (text) => tx.execute(sql.raw(text)) as Promise<{ rows: Record<string, unknown>[] }>;
      await body(run);
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
}

/**
 * The schema as it was before 0013: no filter set column, rule or type. The reset's fixture copy of the
 * categories (tests/support/db.ts) holds the type too, so its column turns to text first.
 */
async function revertToBefore0013(run: Run) {
  await run('alter table test_fixture.categories alter column filter_set type text');
  await run('alter table categories drop constraint categories_group_filter_set_none');
  await run('alter table categories drop column filter_set');
  await run('drop type category_filter_set');
}

const ROW_SQL = 'select id, parent_id, slug, name, position, created_at from categories order by id';

describe('migration 0013_category_filter_set (S18.4, AC 20, 33)', () => {
  it('the migrated test database has the column, not null with default none, and the group rule', async () => {
    const columns = await getDb().execute<{ is_nullable: string; column_default: string | null; udt_name: string }>(
      sql`select is_nullable, column_default, udt_name from information_schema.columns
          where table_schema = 'public' and table_name = 'categories' and column_name = 'filter_set'`,
    );
    expect(columns.rows).toEqual([
      { is_nullable: 'NO', column_default: "'none'::category_filter_set", udt_name: 'category_filter_set' },
    ]);
    const values = await getDb().execute<{ value: string }>(
      sql`select unnest(enum_range(null::category_filter_set))::text as value`,
    );
    expect(values.rows.map((row) => row.value)).toEqual(['none', 'engine_oil']);
  });

  it('refuses a value outside the list and engine oil on a group, in the store itself (AC 1, D-11)', async () => {
    const rootId = await idOf('mantenimiento-del-coche');
    expect(
      (await pgErrorOf(getDb().execute(sql`update categories set filter_set = 'engine_oil' where id = ${rootId}`))).code,
    ).toBe('23514');
    expect(
      (await pgErrorOf(getDb().execute(sql`update categories set filter_set = 'brakes' where id = ${rootId}`))).code,
    ).toBe('22P02');
    const [root] = await getDb().select().from(categories).where(eq(categories.id, rootId));
    expect(root.filterSet).toBe('none');
  });

  it('on a database with data: engine oil gets engine_oil, every other row none, and no name, address, order or group moves', async () => {
    // A tree an admin has worked on: engine oil renamed, moved to a second group and holding products and a mapping.
    const second = await insertCategory({ slug: 'lubricantes', name: 'Lubricantes', position: 1 });
    const own = await insertCategory({ slug: 'frenos-propios', name: 'Frenos propios', parentId: second.id, position: 1 });
    const oilId = await idOf('aceite-de-motor');
    await getDb().update(categories).set({ name: 'Aceites', parentId: second.id, position: 0 }).where(eq(categories.id, oilId));
    const feed = await insertFeed((await insertShop()).id);
    await insertCategoryMapping(feed, 'Aceites', oilId);
    await insertListedProduct({ slug: 'aceite-uno', prices: [1000], categoryId: oilId, feedId: feed });
    await insertListedProduct({ slug: 'freno-uno', prices: [2000], categoryId: own.id, feedId: feed });

    await withinRolledBackTransaction(async (run) => {
      const before = (await run(ROW_SQL)).rows;
      await revertToBefore0013(run);
      expect((await run(ROW_SQL)).rows).toEqual(before);

      for (const statement of statements) await run(statement);

      expect((await run(ROW_SQL)).rows).toEqual(before);
      const sets = (await run('select slug, filter_set::text as filter_set from categories order by id')).rows;
      expect(sets.length).toBe(before.length);
      expect(sets.length).toBeGreaterThanOrEqual(8);
      for (const row of sets) {
        expect(row.filter_set, String(row.slug)).toBe(row.slug === 'aceite-de-motor' ? 'engine_oil' : 'none');
      }
      const products = (await run('select count(*)::int as n from products where category_id = ' + oilId)).rows;
      expect(products).toEqual([{ n: 1 }]);
    });
  });

  it('on an empty table it updates nothing and fails nothing (the start step then gives the six their sets)', async () => {
    await withinRolledBackTransaction(async (run) => {
      await run('delete from categories');
      await revertToBefore0013(run);
      for (const statement of statements) await run(statement);
      expect((await run('select count(*)::int as n from categories')).rows).toEqual([{ n: 0 }]);
    });
  });

  it('names the engine-oil address in one statement only, an update of category rows, never of a group', () => {
    const naming = statements.filter((statement) => statement.includes('aceite-de-motor'));
    expect(naming).toHaveLength(1);
    expect(naming[0]).toMatch(/UPDATE "categories" SET "filter_set" = 'engine_oil'/);
    expect(naming[0]).toMatch(/"parent_id" IS NOT NULL/);
  });
});
