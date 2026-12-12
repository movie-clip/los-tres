import { readFileSync } from 'node:fs';
import path from 'node:path';

import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { adminSessions } from '@/db/schema';

import { createAdmin, sessionRows, userRows } from '../support/admin';
import { resetDatabase } from '../support/db';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4).
vi.setConfig({ testTimeout: 30_000 });

// US-2.2 AC 48: migration 0014_admin_second_factor ends every session made before the second factor
// existed, once. The test database already applied it, so its statements run here again over a stored
// session, inside a transaction that first removes the table and is rolled back at the end.

class Rollback extends Error {}

async function insertSession(userId: string) {
  await getDb()
    .insert(adminSessions)
    .values({ id: 'before', token: 'before', userId, expiresAt: new Date('2100-01-01T00:00:00Z') });
}

beforeEach(resetDatabase);
afterAll(closeDb);

describe('migration 0014_admin_second_factor (US-2.2, AC 48)', () => {
  it('ends every session made before it and keeps the accounts', async () => {
    await insertSession(await createAdmin());
    const statements = readFileSync(
      path.resolve(process.cwd(), 'src/db/migrations/0014_admin_second_factor.sql'),
      'utf8',
    ).split('--> statement-breakpoint');

    await expect(
      getDb().transaction(async (tx) => {
        await tx.execute(sql`drop table admin_second_factors`);
        expect(await tx.select().from(adminSessions)).toHaveLength(1);
        for (const statement of statements) await tx.execute(sql.raw(statement));
        expect(await tx.select().from(adminSessions)).toEqual([]);
        expect((await tx.execute(sql`select count(*)::int as n from admin_accounts`)).rows).toEqual([{ n: 1 }]);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  });

  it('runs once: a session made after it survives the next migrate', async () => {
    await insertSession(await createAdmin());
    await runMigrations(getDb());
    expect(await sessionRows()).toHaveLength(1);
    expect(await userRows()).toHaveLength(1);
  });
});
