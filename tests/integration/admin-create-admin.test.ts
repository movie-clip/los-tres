import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { adminSecondFactors } from '@/db/schema';
import { openTotpKey } from '@/server/auth/second-factor';

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  accountRows,
  createAdmin,
  sessionRows,
  signInForCookie,
  userRows,
} from '../support/admin';
import { resetDatabase } from '../support/db';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// The create-admin command (AC 2-5, AC 28), run as the image runs it: the
// compiled dist/cli/create-admin.js under node with the react-server condition,
// against the test database, with the credentials on stdin. The compile is done
// here so the test never runs a stale build. The enrol-admin command (US-2.2) is
// tested in this file too: a second file compiling dist/ at the same moment
// would race on it.

const root = process.cwd();
const EMAIL = 'cli.sentinel-3a9f@tests.example';
const PASSWORD = 'CLI-PASSWORD-SENTINEL-81d4';

function runVerb(verb: 'create-admin' | 'enrol-admin', input: string, args: string[] = [], env: Record<string, string> = {}) {
  const result = spawnSync(
    process.execPath,
    ['--conditions=react-server', path.join(root, `dist/cli/${verb}.js`), ...args],
    { cwd: root, input, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60_000 },
  );
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

const run = (input: string, args: string[] = []) => runVerb('create-admin', input, args);

const all = (result: { stdout: string; stderr: string }) => `${result.stdout}${result.stderr}`;

beforeAll(() => {
  const tsc = spawnSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.cli.json'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (tsc.status !== 0) throw new Error(`cli build failed:\n${tsc.stdout}${tsc.stderr}`);
}, 150_000);
beforeEach(async () => {
  await resetDatabase();
});
afterAll(async () => {
  await closeDb();
});

describe('creating an admin (AC 2)', () => {
  it('exits 0, says created, and the account then signs in', async () => {
    const result = run(`${EMAIL}\n${PASSWORD}\n`);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('create-admin: created');
    expect(await userRows()).toHaveLength(1);
    await expect(signInForCookie(EMAIL, PASSWORD)).resolves.toBeDefined();
  });

  it('takes Windows line endings without keeping the carriage return', async () => {
    expect(run(`${EMAIL}\r\n${PASSWORD}\r\n`).status).toBe(0);
    await expect(signInForCookie(EMAIL, PASSWORD)).resolves.toBeDefined();
  });

  it('accepts a password of exactly 12 characters (US-2.2 AC 13)', async () => {
    expect(run(`${EMAIL}\nabcdefghijkl\n`).status).toBe(0);
    await expect(signInForCookie(EMAIL, 'abcdefghijkl')).resolves.toBeDefined();
  });

  it('stores the password only as a hash', async () => {
    run(`${EMAIL}\n${PASSWORD}\n`);
    const [account] = await accountRows();
    expect(account.password).not.toContain(PASSWORD);
    expect(account.password).toMatch(/^[0-9a-f]+:[0-9a-f]+$/);
  });
});

describe('running it again for the same email (AC 4, AC 7, D-12)', () => {
  it('replaces the password, creates no second account and ends the open sessions', async () => {
    expect(run(`${EMAIL}\n${PASSWORD}\n`).status).toBe(0);
    await signInForCookie(EMAIL, PASSWORD);
    expect((await sessionRows()).length).toBe(1);

    const again = run(`${EMAIL}\nsecond-password-2\n`);

    expect(again.status).toBe(0);
    expect(again.stdout.trim()).toBe('create-admin: updated, sessions ended');
    expect(await userRows()).toHaveLength(1);
    expect(await accountRows()).toHaveLength(1);
    expect((await sessionRows()).length).toBe(0);
    await expect(signInForCookie(EMAIL, PASSWORD)).rejects.toThrow();
    await expect(signInForCookie(EMAIL, 'second-password-2')).resolves.toBeDefined();
  });

  it('counts an address that differs only in letter case as the same account', async () => {
    run(`${EMAIL}\n${PASSWORD}\n`);
    const again = run(`${EMAIL.toUpperCase()}\nsecond-password-2\n`);
    expect(again.status).toBe(0);
    expect(again.stdout).toContain('updated');
    expect(await userRows()).toHaveLength(1);
  });
});

describe('what the command refuses (AC 5)', () => {
  it.each([
    ['no input at all', ''],
    ['no email', `\n${PASSWORD}\n`],
    ['an email that is not an address', `not-an-address-sentinel\n${PASSWORD}\n`],
    ['no password', `${EMAIL}\n`],
    ['an empty password line', `${EMAIL}\n\n`],
    ['a password of 11 characters (US-2.2 AC 12)', `${EMAIL}\nabcdefghijk\n`],
  ])('exits 2 with a usage line and creates nothing: %s', async (_label, input) => {
    const result = run(input);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage: create-admin');
    expect(await userRows()).toEqual([]);
    expect(await accountRows()).toEqual([]);
  });

  it('changes nothing on an existing account when the new password is too short', async () => {
    run(`${EMAIL}\n${PASSWORD}\n`);
    await signInForCookie(EMAIL, PASSWORD);
    const [before] = await accountRows();

    const result = run(`${EMAIL}\nabcdefghijk\n`);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('create-admin: the password must have at least 12 characters');
    expect((await accountRows())[0].password).toBe(before.password);
    expect((await sessionRows()).length).toBe(1);
  });

  it('refuses any argument, so a password cannot be passed on the command line (AC 3)', async () => {
    for (const args of [['--password', PASSWORD], ['--email', EMAIL], [EMAIL, PASSWORD], ['--help']]) {
      const result = run(`${EMAIL}\n${PASSWORD}\n`, args);
      expect(result.status, args.join(' ')).toBe(2);
      expect(result.stderr).toContain('usage: create-admin');
    }
    expect(await userRows()).toEqual([]);
  });
});

describe('what the command prints (AC 3, AC 28)', () => {
  it('echoes neither the email nor the password on success', () => {
    const result = run(`${EMAIL}\n${PASSWORD}\n`);
    const text = all(result);
    for (const secret of [EMAIL, 'cli.sentinel', PASSWORD, 'SENTINEL-81d4']) {
      expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  });

  it('echoes neither on a re-run', () => {
    run(`${EMAIL}\n${PASSWORD}\n`);
    const text = all(run(`${EMAIL}\nsecond-sentinel-pass-2\n`));
    for (const secret of [EMAIL, 'cli.sentinel', PASSWORD, 'second-sentinel']) {
      expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  });

  it('echoes neither in any refusal, naming the rule instead', () => {
    const cases = [
      `not-an-address-sentinel\n${PASSWORD}\n`,
      `${EMAIL}\nabcde\n`,
      `${EMAIL}\n`,
      `\n${PASSWORD}\n`,
    ];
    for (const input of cases) {
      const text = all(run(input));
      for (const secret of [EMAIL, 'cli.sentinel', 'not-an-address-sentinel', PASSWORD, 'abcde']) {
        expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
      }
      expect(text).toMatch(/create-admin: /);
    }
  });

  it('echoes neither when the argument form is refused', () => {
    const text = all(run(`${EMAIL}\n${PASSWORD}\n`, ['--password', PASSWORD, '--email', EMAIL]));
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain(EMAIL);
  });

  it('prints only a short code, never a connection string, when the database cannot be reached (exit 1)', () => {
    const result = spawnSync(
      process.execPath,
      ['--conditions=react-server', path.join(root, 'dist/cli/create-admin.js')],
      {
        cwd: root,
        input: `${ADMIN_EMAIL}\n${ADMIN_PASSWORD}\n`,
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: 'postgres://nobody:db-secret-sentinel@127.0.0.1:1/none' },
        timeout: 60_000,
      },
    );
    expect(result.status).toBe(1);
    const text = `${result.stdout}${result.stderr}`;
    expect(text).toMatch(/^create-admin: failed \(/m);
    for (const secret of ['db-secret-sentinel', 'postgres://', ADMIN_EMAIL, ADMIN_PASSWORD]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('create-admin and the second factor (US-2.2, AC 14)', () => {
  it('clears a lock, says so, and keeps the key and the last used step', async () => {
    const userId = await createAdmin(EMAIL, PASSWORD);
    expect(enrol().status).toBe(0);
    await getDb().update(adminSecondFactors).set({ locks: 3, failedCodes: 2, lastStep: 77 });
    const [before] = await secondFactors();

    const again = run(`${EMAIL}\nsecond-password-2\n`);

    expect(again.stdout.trim()).toBe('create-admin: updated, sessions ended, lock cleared');
    const [after] = await secondFactors();
    expect(after).toMatchObject({ userId, locks: 0, failedCodes: 0, lockedUntil: null, lastStep: 77 });
    expect(after.sealedKey === before.sealedKey).toBe(true);
    // A sign-in begun before the command cannot finish after it.
    expect(after.stamp).not.toBe(before.stamp);
  });
});

// The enrol-admin command (US-2.2, AC 1-9). A key is compared as a boolean and masked before any output
// reaches `expect`, so a failing test never prints one.

const KEY = /[A-Z2-7]{32}/g;
const KEY_NOTES = [
  'enrol-admin: the key below is shown once and cannot be shown again',
  'enrol-admin: enter it in the authenticator app as a time-based key, 6 digits every 30 seconds',
  '<KEY>',
];
const ENROL_USAGE = 'usage: enrol-admin  (reads the email from stdin)';

const enrol = (email = EMAIL, args: string[] = [], env: Record<string, string> = {}) =>
  runVerb('enrol-admin', `${email}\n`, args, env);
const lines = (text: string) => text.replace(KEY, '<KEY>').split(/\r?\n/).filter((line) => line !== '');
const printedKeys = (result: { stdout: string; stderr: string }) => all(result).match(KEY) ?? [];
const secondFactors = () => getDb().select().from(adminSecondFactors);

describe('enrolling an admin (US-2.2, AC 1, 2, 5, 7, 8, 9)', () => {
  it('prints one key, stores that key, and ends the sessions of that admin only', async () => {
    const userId = await createAdmin(EMAIL, PASSWORD);
    const other = await createAdmin('other@tests.example');
    await signInForCookie(EMAIL, PASSWORD);
    await signInForCookie('other@tests.example');

    const result = enrol();

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(lines(result.stdout)).toEqual(['enrol-admin: enrolled, sessions ended', ...KEY_NOTES]);
    const keys = printedKeys(result);
    expect(keys.length).toBe(1);
    const [row] = await secondFactors();
    expect(row).toMatchObject({ userId, lastStep: null, failedCodes: 0, locks: 0, lockedUntil: null });
    expect((await openTotpKey(userId, row.sealedKey)) === keys[0]).toBe(true);
    expect((await sessionRows()).map((session) => session.userId)).toEqual([other]);
  });

  it('replaces an earlier key, whatever the letter case of the email and the line ending', async () => {
    const userId = await createAdmin(EMAIL, PASSWORD);
    const [first] = printedKeys(enrol());
    await getDb().update(adminSecondFactors).set({ lastStep: 77, failedCodes: 3 });
    const [before] = await secondFactors();

    const result = enrol(`${EMAIL.toUpperCase()}\r`);

    expect(lines(result.stdout)).toEqual(['enrol-admin: key replaced, sessions ended', ...KEY_NOTES]);
    const [second] = printedKeys(result);
    expect(first === second).toBe(false);
    const rows = await secondFactors();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ lastStep: null, failedCodes: 0 });
    expect(rows[0].stamp).not.toBe(before.stamp);
    expect((await openTotpKey(userId, rows[0].sealedKey)) === second).toBe(true);
  });

  it.each([
    ['a running lock', { locks: 1, lockedUntil: new Date('2100-01-01T00:00:00Z') }, ', lock cleared'],
    ['the hard stop', { locks: 3, lockedUntil: new Date(0) }, ', lock cleared'],
    ['a lock that has run out', { locks: 1, lockedUntil: new Date(0) }, ''],
  ])('clears %s and says so only when it was in force', async (_label, state, suffix) => {
    const userId = await createAdmin(EMAIL, PASSWORD);
    await getDb().insert(adminSecondFactors).values({ userId, sealedKey: 'old', stamp: 'old', ...state });

    expect(lines(enrol().stdout)[0]).toBe(`enrol-admin: key replaced, sessions ended${suffix}`);

    const [row] = await getDb().select().from(adminSecondFactors).where(eq(adminSecondFactors.userId, userId));
    expect(row).toMatchObject({ failedCodes: 0, locks: 0, lockedUntil: null });
  });
});

describe('what enrol-admin refuses (US-2.2, AC 3, 4)', () => {
  it.each([
    ['an email with no account', 'nobody.sentinel@tests.example', ['enrol-admin: no admin account has that email']],
    ['no email', '', ['enrol-admin: no email given', ENROL_USAGE]],
    ['a malformed email', 'not-an-address-sentinel', ['enrol-admin: the email is not a valid address', ENROL_USAGE]],
  ])('exits 2 and creates nothing: %s', async (_label, email, expected) => {
    await createAdmin(EMAIL, PASSWORD);
    const result = enrol(email);
    expect(result.status).toBe(2);
    expect(result.stdout.length).toBe(0);
    expect(lines(result.stderr)).toEqual(expected);
    expect(await secondFactors()).toEqual([]);
    expect(await userRows()).toHaveLength(1);
  });

  it('refuses any argument without echoing it, and changes nothing', async () => {
    await createAdmin(EMAIL, PASSWORD);
    const result = enrol(EMAIL, [EMAIL]);
    expect(result.status).toBe(2);
    expect(result.stdout.length).toBe(0);
    expect(lines(result.stderr)).toEqual([ENROL_USAGE]);
    expect(await secondFactors()).toEqual([]);
  });
});

describe('when enrol-admin fails (US-2.2, AC 6, 18, 62, 63)', () => {
  it('prints no key and keeps the old state when the store refuses after the key was made', async () => {
    await createAdmin(EMAIL, PASSWORD);
    await getDb().execute(
      sql`create function refuse_session_delete() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`,
    );
    await getDb().execute(
      sql`create trigger refuse_session_delete before delete on admin_sessions execute function refuse_session_delete()`,
    );
    try {
      const result = enrol();
      expect(result.status).toBe(1);
      expect(result.stdout.length).toBe(0);
      expect(printedKeys(result).length).toBe(0);
      expect(lines(result.stderr)).toHaveLength(1);
      expect(lines(result.stderr)[0]).toMatch(/^enrol-admin: failed \(\w+\)$/);
    } finally {
      await getDb().execute(sql`drop function refuse_session_delete() cascade`);
    }
    expect(await secondFactors()).toEqual([]);
  });

  it('names the missing setting before it touches the database', () => {
    const result = enrol(EMAIL, [], { DATA_ENCRYPTION_KEY: '', DATABASE_URL: 'postgres://nobody:x@127.0.0.1:1/none' });
    expect(result.status).toBe(1);
    expect(all(result).trim()).toBe('enrol-admin: failed (DATA_ENCRYPTION_KEY is not set)');
  });

  it('prints only a short code when the database cannot be reached', () => {
    const result = enrol(EMAIL, [], { DATABASE_URL: 'postgres://nobody:db-secret-sentinel@127.0.0.1:1/none' });
    expect(result.status).toBe(1);
    expect(lines(all(result))).toEqual(['enrol-admin: failed (ECONNREFUSED)']);
  });
});
