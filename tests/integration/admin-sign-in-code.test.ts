import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb, type Database } from '@/db/client';
import { adminAccounts, adminSecondFactors, adminUsers } from '@/db/schema';
import { upsertAdmin } from '@/server/auth/accounts';
import { signInAction, type SignInState } from '@/server/auth/actions';
import { enrolAdmin } from '@/server/auth/second-factor';
import { signInWithCode } from '@/server/auth/sign-in';

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  SITE_ORIGIN,
  codeFor,
  consoleMethods,
  createAdmin,
  enrolForTest,
  sessionRows,
  signInForCookie,
  wrongCodeFor,
} from '../support/admin';
import { resetDatabase } from '../support/db';
import { untilLockWait, withSecondConnection } from '../support/lock-race';
import { nextRequest, redirectOf, startAdminRequest } from '../support/next-request';
import { captureQueries } from '../support/query-count';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// US-2.2, AC 13 and 29 to 46: the code beside the password. Keys and codes are invented at run time and
// compared only as booleans or through what the action answers, so a failing test prints none.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

// Counts the password hashes and keeps the length of the longest password checked; every call still runs
// the real function.
const hashes = vi.hoisted(() => ({ count: 0, longest: 0 }));
vi.mock('better-auth/crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('better-auth/crypto')>();
  const counted =
    <A extends unknown[], R>(call: (...args: A) => R) =>
    (...args: A): R => {
      hashes.count += 1;
      return call(...args);
    };
  const verifyPassword = counted(real.verifyPassword);
  return {
    ...real,
    verifyPassword: (input: Parameters<typeof real.verifyPassword>[0]) => {
      hashes.longest = Math.max(hashes.longest, input.password.length);
      return verifyPassword(input);
    },
    hashPassword: counted(real.hashPassword),
  };
});

const NOW = new Date('2026-12-12T10:00:10.000Z');
const STEP = 30_000;
const after = (ms: number) => new Date(NOW.getTime() + ms);
const IDLE: SignInState = { status: 'idle' };
const REJECTED: SignInState = { status: 'rejected', email: ADMIN_EMAIL };

type Fields = { email?: string; password?: string; code: string };

/** What one sign-in answers: the state of a refusal, or 'signed in' for the redirect to the shell. */
async function signIn({ email = ADMIN_EMAIL, password = ADMIN_PASSWORD, code }: Fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ email, password, code })) data.set(name, value);
  startAdminRequest({ origin: SITE_ORIGIN });
  try {
    return await signInAction(IDLE, data);
  } catch (error) {
    return (await redirectOf(() => Promise.reject(error))) === '/admin' ? 'signed in' : 'sent elsewhere';
  }
}

const sessionCount = async () => (await sessionRows()).length;
const logged = () => consoleMethods.flatMap((method) => vi.mocked(console[method]).mock.calls.flat());

beforeEach(async () => {
  await resetDatabase();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  consoleMethods.forEach((method) => vi.spyOn(console, method).mockImplementation(() => {}));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

describe('the two walks (AC 10, 11, 13, 31)', () => {
  it('signs a new admin in after create-admin and enrol-admin', async () => {
    await upsertAdmin(getDb(), ADMIN_EMAIL, ADMIN_PASSWORD);
    const key = await enrolForTest();
    expect(await signIn({ code: codeFor(key, NOW) })).toBe('signed in');
    expect(nextRequest.cookieWrites.length).toBe(1);
    expect(await sessionCount()).toBe(1);
  });

  it('signs an existing admin in with the old six-character password after enrol-admin alone', async () => {
    const userId = await createAdmin();
    const { hashPassword } = await import('better-auth/crypto');
    await getDb()
      .update(adminAccounts)
      .set({ password: await hashPassword('abc123') })
      .where(eq(adminAccounts.userId, userId));
    const key = await enrolForTest();
    expect(await signIn({ password: 'abc123', code: codeFor(key, NOW) })).toBe('signed in');
  });
});

/** Makes an enrolled admin, overwrites parts of the stored second factor, and returns the key. */
async function enrolledAdmin(email: string, stored: Partial<typeof adminSecondFactors.$inferInsert> = {}) {
  const userId = await createAdmin(email);
  const key = await enrolForTest(email);
  if (Object.keys(stored).length > 0) {
    await getDb().update(adminSecondFactors).set(stored).where(eq(adminSecondFactors.userId, userId));
  }
  return key;
}

describe('every refusal is one refusal and costs the same (AC 29 to 33, 43, 44)', () => {
  // Each case makes an admin of its own and returns what is typed for it.
  const CASES: [string, (email: string) => Promise<Omit<Fields, 'email'>>][] = [
    ['a wrong password', async (email) => ({ password: 'not-the-password', code: codeFor(await enrolledAdmin(email), NOW) })],
    [
      // Stored as this account's own password, so only its length refuses it. Checking a long one would
      // block the server (US-2.2, CR-1).
      'a password of 129 characters, with the right code',
      async (email) => {
        const key = await enrolledAdmin(email);
        const password = 'x'.repeat(129);
        const { hashPassword } = await import('better-auth/crypto');
        const [user] = await getDb().select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, email));
        await getDb()
          .update(adminAccounts)
          .set({ password: await hashPassword(password) })
          .where(eq(adminAccounts.userId, user.id));
        return { password, code: codeFor(key, NOW) };
      },
    ],
    ['an email with no account', async () => ({ code: '123456' })],
    ['a wrong code', async (email) => ({ code: wrongCodeFor(await enrolledAdmin(email), NOW) })],
    [
      'a code already used',
      async (email) => ({ code: codeFor(await enrolledAdmin(email, { lastStep: Math.floor(NOW.getTime() / STEP) }), NOW) }),
    ],
    [
      'an admin with no key',
      async (email) => {
        await createAdmin(email);
        return { code: '123456' };
      },
    ],
    [
      'a locked account, with the right code',
      async (email) => ({ code: codeFor(await enrolledAdmin(email, { locks: 1, lockedUntil: after(60_000) }), NOW) }),
    ],
    ['the hard stop, with the right code', async (email) => ({ code: codeFor(await enrolledAdmin(email, { locks: 3 }), NOW) })],
    ['a stored key that does not open', async (email) => ({ code: codeFor(await enrolledAdmin(email, { sealedKey: '00' }), NOW) })],
  ];

  it.each(CASES)('%s: the one state, one hash, three statements, no cookie, no session', async (_label, prepare) => {
    // The yardstick: the statements of a sign-in that succeeds.
    const good = codeFor(await enrolledAdmin('good@tests.example'), NOW);
    const success = await captureQueries(() => signIn({ email: 'good@tests.example', code: good }));
    expect(success.result).toBe('signed in');
    const before = (await sessionRows()).map((row) => row.id);

    const typed = await prepare(ADMIN_EMAIL);
    Object.assign(hashes, { count: 0, longest: 0 });
    const { result, queries } = await captureQueries(() => signIn(typed));

    expect(result).toEqual(REJECTED);
    expect(hashes.count).toBe(1);
    expect(hashes.longest).toBeLessThanOrEqual(128);
    expect(queries.length).toBe(3);
    expect(queries.map((query) => query.text)).toEqual(success.queries.map((query) => query.text));
    expect(nextRequest.cookieWrites.length).toBe(0);
    expect((await sessionRows()).map((row) => row.id)).toEqual(before);
  });

  it('does the same work for an address the command would refuse, which it looks up as no address', async () => {
    hashes.count = 0;
    const { result, queries } = await captureQueries(() => signIn({ email: 'a@b', code: '123456' }));
    expect(result).toEqual({ status: 'rejected', email: 'a@b' });
    expect([hashes.count, queries.length]).toEqual([1, 3]);
  });
});

describe('which codes count, and once (AC 37 to 42)', () => {
  it.each([
    [-2, 'refused'],
    [-1, 'signed in'],
    [0, 'signed in'],
    [1, 'signed in'],
    [2, 'refused'],
  ])('a code %i steps away is %s', async (offset, answer) => {
    const key = await enrolledAdmin(ADMIN_EMAIL);
    const result = await signIn({ code: codeFor(key, after(offset * STEP)) });
    expect(result).toEqual(answer === 'refused' ? REJECTED : answer);
  });

  it('refuses the same code again, and one of an earlier step, at once and later; a newer one signs in', async () => {
    const key = await enrolledAdmin(ADMIN_EMAIL);
    const code = codeFor(key, NOW);
    expect(await signIn({ code })).toBe('signed in');
    expect(await signIn({ code })).toEqual(REJECTED);
    expect(await signIn({ code: codeFor(key, after(-STEP)) })).toEqual(REJECTED);
    vi.setSystemTime(after(STEP));
    expect(await signIn({ code })).toEqual(REJECTED);
    expect(await sessionCount()).toBe(1);
    expect(await signIn({ code: codeFor(key, after(STEP)) })).toBe('signed in');
  });

  it('lets one of eight simultaneous requests with the same code in', async () => {
    const code = codeFor(await enrolledAdmin(ADMIN_EMAIL), NOW);
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => signInWithCode(getDb(), { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, code }, NOW)),
    );
    expect(answers.filter((answer) => answer.kind === 'signed-in').length).toBe(1);
    expect(await sessionCount()).toBe(1);
  });

  it('refuses a code of a key that was replaced', async () => {
    const old = await enrolledAdmin(ADMIN_EMAIL);
    const key = await enrolForTest();
    expect(await signIn({ code: codeFor(old, NOW) })).toEqual(REJECTED);
    expect(await signIn({ code: codeFor(key, NOW) })).toBe('signed in');
  });
});

describe('the code field (AC 22, 23)', () => {
  it.each([
    ['empty', '', 'required'],
    ['only spaces', '    ', 'required'],
    ['five digits', '12345', 'malformed'],
    ['seven digits', '1234567', 'malformed'],
    ['a letter', '12a456', 'malformed'],
    ['digits that are not ASCII', '١٢٣٤٥٦', 'malformed'],
  ])('%s: names the field, looks nothing up and hashes nothing', async (_label, code, problem) => {
    hashes.count = 0;
    const { result, queries } = await captureQueries(() => signIn({ code }));
    expect(result).toEqual({ status: 'invalid', email: ADMIN_EMAIL, fieldErrors: { code: problem } });
    expect([hashes.count, queries.length]).toEqual([0, 0]);
  });

  it('ignores spaces anywhere in the code', async () => {
    const code = codeFor(await enrolledAdmin(ADMIN_EMAIL), NOW);
    expect(await signIn({ code: ` ${code.slice(0, 3)} ${code.slice(3)}\t` })).toBe('signed in');
  });

  it('is unavailable on a bad key setting, before any lookup', async () => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', '');
    const { result, queries } = await captureQueries(() => signIn({ code: '123456' }));
    expect(result).toEqual({ status: 'unavailable', email: ADMIN_EMAIL });
    expect(queries.length).toBe(0);
    expect(logged()).toEqual(['admin-sign-in: unavailable (KEY_SETTING)']);
  });

  it('is unavailable without AUTH_SECRET, before any lookup: no code is used and no session is made', async () => {
    const code = codeFor(await enrolledAdmin(ADMIN_EMAIL), NOW);
    vi.stubEnv('AUTH_SECRET', '');
    const { result, queries } = await captureQueries(() => signIn({ code }));
    expect(result).toEqual({ status: 'unavailable', email: ADMIN_EMAIL });
    expect(queries.length).toBe(0);
    expect(await sessionCount()).toBe(0);
    vi.unstubAllEnvs();
    expect(await signIn({ code })).toBe('signed in');
  });
});

describe('a stored key that does not open (AC 19)', () => {
  it('logs one code for the right password only, counts nothing, and works again when the setting is back', async () => {
    const code = codeFor(await enrolledAdmin(ADMIN_EMAIL), NOW);
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'another-value-'.repeat(4));
    expect(await signIn({ password: 'not-the-password', code })).toEqual(REJECTED);
    expect(logged()).toEqual([]);
    for (let attempt = 0; attempt < 6; attempt += 1) expect(await signIn({ code })).toEqual(REJECTED);
    expect(logged()).toEqual(Array(6).fill('admin-sign-in: refused (KEY_UNREADABLE)'));
    vi.unstubAllEnvs();
    expect(await signIn({ code })).toBe('signed in');
  });
});

describe('a command that commits during a sign-in (AC 7, 9, 43)', () => {
  const COMMANDS: [string, () => Promise<unknown>][] = [
    ['enrol-admin', () => enrolAdmin(getDb(), ADMIN_EMAIL)],
    ['create-admin', () => upsertAdmin(getDb(), ADMIN_EMAIL, 'a-new-password-1')],
  ];

  /** The database with a pause before the second (S2) or third (S3) statement of a sign-in. */
  function pausedBefore(statement: 'S2' | 'S3', pause: () => Promise<unknown>): Database {
    let seen = 1;
    const db = getDb();
    return new Proxy(db, {
      get(target, name) {
        if (name !== 'execute') return Reflect.get(target, name);
        return async (query: Parameters<Database['execute']>[0]) => {
          seen += 1;
          if (`S${seen}` === statement) await pause();
          return target.execute(query);
        };
      },
    });
  }

  const start = (db: Database, key: string) =>
    signInWithCode(db, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, code: codeFor(key, NOW) }, NOW);

  describe.each(COMMANDS)('%s', (_name, command) => {
    it.each(['S2', 'S3'] as const)('commits before %s: the sign-in is refused', async (statement) => {
      const key = await enrolledAdmin(ADMIN_EMAIL);
      const pause = vi.fn(command);
      expect((await start(pausedBefore(statement, pause), key)).kind).toBe('rejected');
      expect(pause).toHaveBeenCalledTimes(1);
      expect(await sessionCount()).toBe(0);
      // Nor does it count against the row the command has just reset.
      expect((await getDb().select().from(adminSecondFactors))[0].failedCodes).toBe(0);
    });

    it('holds the row first: the last statement waits for it and is refused', async () => {
      const key = await enrolledAdmin(ADMIN_EMAIL);
      // An open session, held by another connection, stops the command at its last write.
      await signInForCookie();
      await withSecondConnection(async (client) => {
        let running: Promise<unknown> = Promise.resolve();
        const signingIn = start(
          pausedBefore('S3', async () => {
            await client.query('begin');
            await client.query('select id from admin_sessions for update');
            running = command();
            expect(await untilLockWait(running)).toBe(true);
          }),
          key,
        );
        expect(await untilLockWait(signingIn, 2)).toBe(true);
        await client.query('commit');
        await running;
        expect((await signingIn).kind).toBe('rejected');
      });
      expect(await sessionCount()).toBe(0);
    });

    it('comes second: both finish without a deadlock and the command ends the new session', async () => {
      const key = await enrolledAdmin(ADMIN_EMAIL);
      await withSecondConnection(async (client) => {
        const signingIn = start(
          pausedBefore('S3', async () => {
            await client.query('begin');
            await client.query('select user_id from admin_second_factors for update');
          }),
          key,
        );
        // The sign-in queues for the row first; the command then holds the admin row and queues behind it.
        expect(await untilLockWait(signingIn)).toBe(true);
        const running = command();
        expect(await untilLockWait(running, 2)).toBe(true);
        await client.query('commit');
        await running;
        expect((await signingIn).kind).toBe('signed-in');
      });
      expect(await sessionCount()).toBe(0);
    });
  });
});
