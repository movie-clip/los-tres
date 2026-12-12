import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { feeds, networks } from '@/db/schema';
import { readFeedAddress, sealFeedAddress } from '@/server/auth/feed-address';

import { consoleMethods } from '../support/admin';
import { insertShop } from '../support/catalogue';
import { assertTestDatabase, resetDatabase } from '../support/db';

// A hang guard (0006, rule 4), not a budget: the pending-migration test applies a migration.
vi.setConfig({ testTimeout: 30_000 });

// US-10.3 (T10.3.4), test targets 4 and 5: migrate seals every plain https address a database already
// holds, all or nothing, and changes nothing else (guardrail 1: no approval moves; guardrail 5: nothing
// it prints or throws holds an address). Plain rows are inserted directly, as an older version left them.

const KEY = 'KEY-SENTINEL-c0nv';
const PLANTED = `https://feeds.example/privado/${KEY}/f.csv?apikey=${KEY}`;

beforeEach(resetDatabase);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(closeDb);

const allFeeds = () => getDb().select().from(feeds).orderBy(feeds.id);
type Row = Awaited<ReturnType<typeof allFeeds>>[number];
const apartFromAddress = (rows: Row[]) => rows.map((row) => ({ ...row, url: null, sealedUrl: null }));
const opened = async (rows: Row[]) =>
  Promise.all(
    rows.map(async (row) => {
      const read = await readFeedAddress(row);
      return read.ok ? read.value : read.reason;
    }),
  );
const migrateAndSeal = () => runMigrations(getDb(), { sealFeedAddress });

async function insertStored(shopId: number, values: Partial<typeof feeds.$inferInsert> & { url: string }): Promise<number> {
  const [row] = await getDb()
    .insert(feeds)
    .values({ shopId, sourceType: 'shop_upload', ...values })
    .returning({ id: feeds.id });
  return row.id;
}

/** Feeds of every kind with the address as an older version stored it, approved and not, in two shops. */
async function plainWorld() {
  const one = await insertShop();
  const two = await insertShop({ isApproved: false });
  const [network] = await getDb().insert(networks).values({ name: 'Red', slug: 'red' }).returning({ id: networks.id });
  const affiliate = { sourceType: 'affiliate_network', networkId: network.id } as const;
  await insertStored(one.id, { ...affiliate, url: PLANTED, isApproved: true });
  await insertStored(one.id, { ...affiliate, url: 'HTTPS://Feeds.example/Mayus.csv', isApproved: false });
  await insertStored(two.id, { ...affiliate, url: PLANTED, isApproved: false });
  await insertStored(two.id, { url: 'Https://subida.example/f.csv', isApproved: true });
  await insertStored(one.id, { url: 'demo-feed:uno.csv', isApproved: true, isDemo: true });
  await insertStored(one.id, { sourceType: 'catalogue_file', url: 'catalogo.csv', isApproved: true });
  await insertStored(two.id, { sourceType: 'collected_file', url: 'recogido.csv', isApproved: false });
  return { one, two };
}
const PLAIN_IN_WORLD = 4;

describe('migrate seals the addresses a database already holds', () => {
  it('seals each plain https address of any letter case and leaves every other column and row as it was (AC 1, 3, 5)', async () => {
    await plainWorld();
    const before = await allFeeds();

    expect(await migrateAndSeal()).toEqual({ sealedFeedAddresses: PLAIN_IN_WORLD });

    const after = await allFeeds();
    expect(apartFromAddress(after)).toEqual(apartFromAddress(before));
    expect(after.slice(PLAIN_IN_WORLD)).toEqual(before.slice(PLAIN_IN_WORLD));
    expect(await opened(after)).toEqual(before.map((row) => row.url));
    for (const row of after.slice(0, PLAIN_IN_WORLD)) {
      expect(row.url).toMatch(/^sealed:[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toMatch(/https:|\.example|KEY-SENTINEL/i);
    }
  });

  it('a second run changes no row, calls no sealing and needs no key (AC 7, 9)', async () => {
    await plainWorld();
    await migrateAndSeal();
    const before = await allFeeds();
    vi.stubEnv('DATA_ENCRYPTION_KEY', undefined);
    const seal = vi.fn(sealFeedAddress);

    expect(await runMigrations(getDb(), { sealFeedAddress: seal })).toEqual({ sealedFeedAddresses: 0 });

    expect(seal).not.toHaveBeenCalled();
    expect(await allFeeds()).toEqual(before);
  });

  it('needs no key with only demo and file feeds, and with no feed at all (AC 9)', async () => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', undefined);
    expect(await migrateAndSeal()).toEqual({ sealedFeedAddresses: 0 });
    const shop = await insertShop();
    await insertStored(shop.id, { url: 'demo-feed:uno.csv', isDemo: true });
    await insertStored(shop.id, { sourceType: 'catalogue_file', url: 'catalogo.csv' });
    expect(await migrateAndSeal()).toEqual({ sealedFeedAddresses: 0 });
  });

  it('a failure at the second address leaves none converted (AC 6)', async () => {
    await plainWorld();
    const before = await allFeeds();
    let calls = 0;
    const seal: typeof sealFeedAddress = async (shopId, address) => {
      calls += 1;
      if (calls === 2) throw new Error('fallo a mitad');
      return sealFeedAddress(shopId, address);
    };
    await expect(runMigrations(getDb(), { sealFeedAddress: seal })).rejects.toThrow('fallo a mitad');
    expect(calls).toBe(2);
    expect(await allFeeds()).toEqual(before);
  });

  it.each([
    ['is not set', undefined],
    ['is too short', 'corta'],
    ['is the same as AUTH_SECRET', process.env.AUTH_SECRET],
  ])('refuses with the fixed sentence when the key %s, and seals nothing (AC 8)', async (problem, value) => {
    await plainWorld();
    const before = await allFeeds();
    vi.stubEnv('DATA_ENCRYPTION_KEY', value);
    await expect(migrateAndSeal()).rejects.toMatchObject({ name: 'KeySettingError', message: `DATA_ENCRYPTION_KEY ${problem}` });
    expect(await allFeeds()).toEqual(before);
  });

  it('fails loudly, and changes nothing, when there is something to seal and no sealing was handed in', async () => {
    await plainWorld();
    const before = await allFeeds();
    await expect(runMigrations(getDb())).rejects.toThrow('feed addresses to seal and no way to seal them');
    expect(await allFeeds()).toEqual(before);
  });

  it('keeps both feeds of one shop that hold the same address, spaces around it trimmed, and a later copy of a sealed one', async () => {
    const shop = await insertShop();
    const ids = [
      await insertStored(shop.id, { url: PLANTED, isApproved: true }),
      await insertStored(shop.id, { url: `  ${PLANTED} ` }),
    ];
    expect(await migrateAndSeal()).toEqual({ sealedFeedAddresses: 2 });
    ids.push(await insertStored(shop.id, { url: PLANTED, isApproved: true }));
    expect(await migrateAndSeal()).toEqual({ sealedFeedAddresses: 1 });

    const rows = await allFeeds();
    expect(rows.map((row) => row.id)).toEqual(ids);
    expect(rows.map((row) => row.isApproved)).toEqual([true, false, true]);
    expect(rows[0].url).toMatch(/^sealed:[0-9a-f]{64}$/);
    expect(rows.slice(1).map((row) => row.url)).toEqual([`sealed:twin-${ids[1]}`, `sealed:twin-${ids[2]}`]);
    expect(await opened(rows)).toEqual([PLANTED, PLANTED, PLANTED]);
  });

  it('seals a newer plain address over the sealed text an older version left beside it', async () => {
    const shop = await insertShop();
    const { sealedUrl } = await sealFeedAddress(shop.id, PLANTED);
    await insertStored(shop.id, { url: 'https://nuevo.example/f.csv', sealedUrl });
    expect(await migrateAndSeal()).toEqual({ sealedFeedAddresses: 1 });
    expect(await opened(await allFeeds())).toEqual(['https://nuevo.example/f.csv']);
  });

  it('prints nothing itself, on a success and on a refusal (AC 29)', async () => {
    await plainWorld();
    const output: string[] = [];
    for (const method of consoleMethods) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void output.push(args.map(String).join(' ')));
    }
    vi.stubEnv('DATA_ENCRYPTION_KEY', undefined);
    const refusal = await migrateAndSeal().catch((error: unknown) => error as Error);
    expect(refusal).toBeInstanceOf(Error);
    expect(`${(refusal as Error).message} ${(refusal as Error).stack}`).not.toMatch(/KEY-SENTINEL|feeds\.example/);
    vi.unstubAllEnvs();
    await migrateAndSeal();
    expect(output).toEqual([]);
  });
});

// Target 5. Drizzle's migrator commits, so this cannot run inside a transaction that is rolled back: it
// makes 0015 pending on the worker's own database, and puts the journal back whatever happens. The folder
// it migrates from stops at 0015, so a later migration does not disturb it.
describe('a start refused for the key (AC 10, 11)', () => {
  const TAG = '0015_feed_sealed_url';

  it('has applied the column and changed no feed, accepts an insert of the old columns, and the next start seals', async () => {
    await assertTestDatabase();
    const db = getDb();
    const repo = process.cwd();
    const journalPath = 'src/db/migrations/meta/_journal.json';
    const journal = JSON.parse(readFileSync(path.join(repo, journalPath), 'utf8')) as { entries: { tag: string; when: number }[] };
    const at = journal.entries.findIndex((entry) => entry.tag === TAG);
    expect(at).toBeGreaterThan(0);
    const { when } = journal.entries[at];

    const recorded = async () =>
      (
        await db.execute<{ id: number; hash: string; created_at: string }>(
          sql`select id, hash, created_at from drizzle.__drizzle_migrations where created_at >= ${when} order by id`,
        )
      ).rows;
    const recordedBefore = await recorded();
    const [sequence] = (
      await db.execute<{ last_value: string; is_called: boolean }>(
        sql`select last_value, is_called from drizzle.__drizzle_migrations_id_seq`,
      )
    ).rows;
    const folder = mkdtempSync(path.join(tmpdir(), 'los-tres-migrations-'));
    try {
      mkdirSync(path.join(folder, 'src/db'), { recursive: true });
      cpSync(path.join(repo, 'src/db/migrations'), path.join(folder, 'src/db/migrations'), { recursive: true });
      writeFileSync(path.join(folder, journalPath), JSON.stringify({ ...journal, entries: journal.entries.slice(0, at + 1) }));

      // The database as the version before left it.
      await db.execute(sql`alter table feeds drop column sealed_url`);
      await db.execute(sql`delete from drizzle.__drizzle_migrations where created_at >= ${when}`);
      const shop = await insertShop();
      const insertOld = (url: string, approved: boolean) =>
        db.execute(
          sql`insert into feeds (shop_id, source_type, url, is_approved, is_demo) values (${shop.id}, 'shop_upload', ${url}, ${approved}, false)`,
        );
      await insertOld(PLANTED, true);
      await insertOld('catalogo.csv', false);
      const before = (await db.execute(sql`select * from feeds order by id`)).rows;

      vi.spyOn(process, 'cwd').mockReturnValue(folder);
      vi.stubEnv('DATA_ENCRYPTION_KEY', undefined);
      await expect(migrateAndSeal()).rejects.toThrow('DATA_ENCRYPTION_KEY is not set');

      expect((await recorded()).map((row) => Number(row.created_at))).toEqual([when]);
      expect((await db.execute(sql`select * from feeds order by id`)).rows).toEqual(before.map((row) => ({ ...row, sealed_url: null })));
      await insertOld('https://otra.example/f.csv', false);

      vi.unstubAllEnvs();
      expect(await migrateAndSeal()).toEqual({ sealedFeedAddresses: 2 });
      const rows = await allFeeds();
      expect(await opened(rows)).toEqual([PLANTED, 'catalogo.csv', 'https://otra.example/f.csv']);
      expect(rows.map((row) => row.isApproved)).toEqual([true, false, false]);
    } finally {
      vi.restoreAllMocks();
      await db.execute(sql`alter table feeds add column if not exists sealed_url text`);
      await db.execute(sql`delete from drizzle.__drizzle_migrations where created_at >= ${when}`);
      for (const row of recordedBefore) {
        await db.execute(
          sql`insert into drizzle.__drizzle_migrations (id, hash, created_at) values (${row.id}, ${row.hash}, ${row.created_at})`,
        );
      }
      // Its ids too: the reset leaves schema `drizzle` alone, and reset-database.test.ts compares it with the template.
      await db.execute(
        sql`select setval('drizzle.__drizzle_migrations_id_seq', ${sequence.last_value}::bigint, ${sequence.is_called})`,
      );
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
