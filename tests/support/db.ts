import { sql } from 'drizzle-orm';

import { getDb } from '@/db/client';

import { expectedWorkerDatabase } from './env';
import { DELETE_ROWS_SQL, FIXTURE_SCHEMA, RESTORE_REFERENCE_ROWS_SQL } from './planner-state';

/**
 * Any helper that mutates the database calls this first. Fails unless the
 * connection is on this worker's own database, `<db>_w<VITEST_POOL_ID>_test`,
 * so a test can never write to the development database, to the template or to
 * another worker's database. The expected name comes from `VITEST_POOL_ID`, not
 * from the connection, so a worker that reaches another worker's database fails.
 */
export async function assertTestDatabase(): Promise<void> {
  const result = await getDb().execute<{ name: string }>(sql`select current_database() as name`);
  const name = result.rows[0]?.name ?? '';
  let expected: string;
  try {
    expected = expectedWorkerDatabase(process.env.DATABASE_URL ?? '', process.env.VITEST_POOL_ID);
  } catch {
    throw new Error('Refusing to run: this process has no integration worker database');
  }
  if (name !== expected) {
    throw new Error('Refusing to run: the connected database is not this worker\'s own test database');
  }
}

/**
 * Run once on the migrated template, after `runMigrations`: copies the rows the
 * real `ensureStartingCategoryTree` and `ensureVehicleCatalogue` wrote, so the
 * reset restores them with one insert instead of 57 upserts (S3, #337).
 */
export const SNAPSHOT_SQL = `
create schema ${FIXTURE_SCHEMA};
create table ${FIXTURE_SCHEMA}.categories as table public.categories;
create table ${FIXTURE_SCHEMA}.vehicles as table public.vehicles;`;

// One round trip, one implicit transaction (the delete and the copy back are in `planner-state.ts`).
const RESET_SQL = `${DELETE_ROWS_SQL}${RESTORE_REFERENCE_ROWS_SQL}`;

/**
 * Brings the worker's database back to the migrated state: every table in
 * schema `public` empty except the fixed category tree (ids 1-6) and the vehicle
 * list (ids 1-50, none retired), which are copied back from the template's
 * snapshot, and every identity restarted (the next category is 7, the next
 * vehicle 51, every other table starts at 1). Drizzle's own migrations table
 * lives in schema `drizzle` and is left alone. Integration files call this in
 * `beforeEach`; `reset-database.test.ts` pins the post-state.
 */
export async function resetDatabase(): Promise<void> {
  await assertTestDatabase();
  await getDb().$client.query(RESET_SQL);
}
