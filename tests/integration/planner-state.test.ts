import { Client } from 'pg';
import { afterAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';

import { resetDatabase } from '../support/db';
import { baseDatabaseName, expectedWorkerDatabase, templateDatabaseName, withDatabaseName } from '../support/env';
import { startFromTemplateState, TOLERATED_INDEX_PAGES } from '../support/planner-state';
import { seedSitemapProducts } from '../support/scale-fixtures';

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await closeDb();
});

// #761: a test file's query plans must not depend on the files that ran before it on its worker, nor on
// when autovacuum visits. Two things hold that: autovacuum is off on every table of a worker's database,
// and each file starts from the planner statistics of the migrated template.

type Queryable = { query: (text: string) => Promise<{ rows: Record<string, unknown>[] }> };

/**
 * What the planner reads about every table and index of `public`. Sizes are floored where a difference
 * cannot reach a plan: a never-analysed table is estimated at 10 pages at least, and an index up to
 * `TOLERATED_INDEX_PAGES` is left as it is.
 */
async function plannerStateOf(db: Queryable) {
  const relations = await db.query(
    `select c.relname, c.reltuples::float8 as reltuples, c.relpages, c.relallvisible,
            greatest(pg_relation_size(c.oid) / current_setting('block_size')::int,
                     case c.relkind when 'r' then 10 else ${TOLERATED_INDEX_PAGES} end)::int as pages
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'i')
      order by c.relname`,
  );
  const columns = await db.query(
    `select c.relname, s.staattnum
       from pg_statistic s join pg_class c on c.oid = s.starelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
      order by 1, 2`,
  );
  return { relations: relations.rows, columns: columns.rows };
}

async function templatePlannerState() {
  const url = process.env.DATABASE_URL ?? '';
  const client = new Client({
    connectionString: withDatabaseName(url, templateDatabaseName(baseDatabaseName(url))),
  });
  await client.connect();
  try {
    return await plannerStateOf(client);
  } finally {
    await client.end();
  }
}

describe('autovacuum on a worker database', () => {
  it('is off, autoanalyze with it, for every public table', async () => {
    const tables = await getDb().$client.query<{ relname: string; reloptions: string[] | null }>(
      `select c.relname, c.reloptions
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')
        order by c.relname`,
    );

    expect(tables.rows.length).toBeGreaterThan(10);
    expect(
      tables.rows.filter((row) => !row.reloptions?.includes('autovacuum_enabled=false')).map((row) => row.relname),
    ).toEqual([]);
  });
});

/** A write transaction left open in another database, as another worker's import is while this file starts. */
async function anotherWorkersOpenWrite(): Promise<Client> {
  const client = new Client({ connectionString: withDatabaseName(process.env.DATABASE_URL ?? '', 'postgres') });
  await client.connect();
  await client.query('begin');
  await client.query('select pg_current_xact_id()');
  return client;
}

describe('the planner statistics a test file starts from', () => {
  it('are the migrated template again, after a file that filled, sampled and emptied the tables', async () => {
    const template = await templatePlannerState();
    // Open before the rows are deleted: VACUUM FULL then treats them as ones somebody may still read.
    const other = await anotherWorkersOpenWrite();
    try {
      // What the file before leaves behind: rows gone, their pages and their statistics still there.
      await seedSitemapProducts(2000);
      await resetDatabase();
      const left = await plannerStateOf(getDb().$client);
      // Non-vacuity: the state really is another one.
      expect(left).not.toEqual(template);
      expect(left.columns.length).toBeGreaterThan(0);

      // The setup file, run again as it runs before every test file.
      vi.resetModules();
      await import('../support/test-database-env');

      expect(await plannerStateOf(getDb().$client)).toEqual(template);
    } finally {
      await other.end();
    }
  });
});

/** A read an earlier file left running on this worker: it holds its lock on `products` until its session ends. */
async function anAbandonedRead(): Promise<Client> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query('begin');
  await client.query('select id from products limit 1');
  return client;
}

describe('a statement an earlier file left running on this worker', () => {
  it('stops the file start at its lock bound, with a message that names the cause', async () => {
    // A table the restore compacts: its indexes are past the tolerated size.
    await seedSitemapProducts(2000);
    await resetDatabase();
    const read = await anAbandonedRead();
    // Not in the test body: this also runs when the test times out, so the lock never outlives it.
    onTestFinished(() => read.end());
    const url = process.env.DATABASE_URL ?? '';

    // The read holds its lock until the test is over, so only the bound can end the start.
    await expect(
      startFromTemplateState(url, expectedWorkerDatabase(url, process.env.VITEST_POOL_ID), 100),
    ).rejects.toThrow(/earlier test file on this worker left a statement running.*waited 0\.1 s for a lock/);
  });
});
