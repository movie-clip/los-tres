import type { PoolClient } from 'pg';
import { sql } from 'drizzle-orm';

import { getDb } from '@/db/client';

import { assertTestDatabase } from './db';

// Support for the S3.9 race tests (AC 19, 20): a second connection on the worker's own database, held open
// inside a transaction, and a wait for the code under test to be blocked on it. No sleep and no clock: the
// pacing is the awaited query itself, and only the test timeout bounds a wait that never ends (0006).

/** How many backends of this database wait on a lock right now (a blocked row lock shows as wait_event_type Lock). */
export async function lockWaiters(): Promise<number> {
  const result = await getDb().execute<{ waiting: number }>(
    sql`select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
  );
  return result.rows[0]?.waiting ?? 0;
}

/**
 * Polls until `waiters` backends wait on a lock, or until `pending` settles first. Returns true when the lock
 * waits were seen, false when `pending` finished without them: the caller asserts true, so a writer that did
 * not wait on the held row fails at once instead of at the test timeout.
 */
export async function untilLockWait(pending: Promise<unknown>, waiters = 1): Promise<boolean> {
  let settled = false;
  pending.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  while (!settled && (await lockWaiters()) < waiters) {
    // Each pass is one round trip to the database; nothing else paces it.
  }
  return !settled;
}

/**
 * Runs `run` with a client of its own on the worker's database, outside the pool's other connections. The
 * client is rolled back (a no-op after a commit) and released whatever `run` does, so a failing test never
 * leaves a transaction holding a row lock for the next one.
 */
export async function withSecondConnection<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  await assertTestDatabase();
  const client = await getDb().$client.connect();
  try {
    return await run(client);
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}
