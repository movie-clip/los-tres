import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { adminSecondFactors } from '@/db/schema';
import { upsertAdmin } from '@/server/auth/accounts';
import { signInAction, type SignInState } from '@/server/auth/actions';

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  SITE_ORIGIN,
  codeFor,
  consoleMethods,
  createAdmin,
  enrolForTest,
  sessionRows,
  wrongCodeFor,
} from '../support/admin';
import { resetDatabase } from '../support/db';
import { redirectOf, startAdminRequest } from '../support/next-request';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// US-2.2, AC 49 to 60: the lock after repeated wrong codes, with the time set by the test. No assertion
// receives a key or a code.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

// Counts how often a code is compared with the admin's real key; the real function still runs.
const watched = vi.hoisted(() => ({ key: '', checks: 0 }));
vi.mock('@/server/auth/totp', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/server/auth/totp')>();
  return {
    ...real,
    matchTotpStep: (key: string, code: string, step: number) => {
      if (key === watched.key) watched.checks += 1;
      return real.matchTotpStep(key, code, step);
    },
  };
});

const MINUTE = 60_000;
const NOW = new Date('2026-12-12T10:00:10.000Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);
const IDLE: SignInState = { status: 'idle' };
const LOCK = 'admin-sign-in: locked (LOCK)';
const LOCK_HARD = 'admin-sign-in: locked (LOCK_HARD)';

type Stored = { failedCodes: number; locks: number; lockedUntil: Date | null };
const CLEAR: Stored = { failedCodes: 0, locks: 0, lockedUntil: null };

let userId: string;
let key: string;

/** What one sign-in answers: a status, or 'signed in' for the redirect to the shell. */
async function signIn(code: string, password = ADMIN_PASSWORD): Promise<string> {
  const data = new FormData();
  for (const [name, value] of Object.entries({ email: ADMIN_EMAIL, password, code })) data.set(name, value);
  startAdminRequest({ origin: SITE_ORIGIN });
  try {
    return (await signInAction(IDLE, data)).status;
  } catch (error) {
    return (await redirectOf(() => Promise.reject(error))) === '/admin' ? 'signed in' : 'sent elsewhere';
  }
}

async function stored(of = userId): Promise<Stored> {
  const [row] = await getDb()
    .select({
      failedCodes: adminSecondFactors.failedCodes,
      locks: adminSecondFactors.locks,
      lockedUntil: adminSecondFactors.lockedUntil,
    })
    .from(adminSecondFactors)
    .where(eq(adminSecondFactors.userId, of));
  return row;
}

const store = (state: Partial<Stored> & { lastStep?: number }) =>
  getDb().update(adminSecondFactors).set(state).where(eq(adminSecondFactors.userId, userId));
const logged = () => consoleMethods.flatMap((method) => vi.mocked(console[method]).mock.calls.flat());

beforeEach(async () => {
  await resetDatabase();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  consoleMethods.forEach((method) => vi.spyOn(console, method).mockImplementation(() => {}));
  userId = await createAdmin();
  key = await enrolForTest();
  Object.assign(watched, { key, checks: 0 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDb();
});

describe('one attempt on each state of the lock (AC 49 to 55, 57)', () => {
  const locked = (locks: number, lockedUntil: Date, failedCodes = 0): Stored => ({ failedCodes, locks, lockedUntil });
  const open = (failedCodes: number, locks = 0): Stored => ({ failedCodes, locks, lockedUntil: null });

  it.each<{ on: string; from: Stored; send: 'right' | 'wrong'; answer: string; to: Partial<Stored>; checks: number; log?: string }>([
    { on: 'no wrong code yet', from: CLEAR, send: 'wrong', answer: 'rejected', to: open(1), checks: 1 },
    { on: 'three wrong codes', from: open(3), send: 'wrong', answer: 'rejected', to: open(4), checks: 1 },
    { on: 'four wrong codes', from: open(4), send: 'wrong', answer: 'rejected', to: locked(1, at(15 * MINUTE)), checks: 1, log: LOCK },
    { on: 'four more after one lock', from: open(4, 1), send: 'wrong', answer: 'rejected', to: locked(2, at(15 * MINUTE)), checks: 1, log: LOCK },
    { on: 'four more after two locks', from: open(4, 2), send: 'wrong', answer: 'rejected', to: { failedCodes: 0, locks: 3 }, checks: 1, log: LOCK_HARD },
    { on: 'four wrong codes after two locks', from: open(4, 2), send: 'right', answer: 'signed in', to: CLEAR, checks: 1 },
    { on: 'a running lock', from: locked(1, at(1)), send: 'wrong', answer: 'rejected', to: locked(1, at(1)), checks: 0 },
    { on: 'a running lock', from: locked(2, at(1)), send: 'right', answer: 'rejected', to: locked(2, at(1)), checks: 0 },
    { on: 'a lock that ends now', from: locked(1, NOW), send: 'right', answer: 'signed in', to: CLEAR, checks: 1 },
    { on: 'a lock that ends now', from: locked(1, NOW), send: 'wrong', answer: 'rejected', to: open(1, 1), checks: 1 },
    { on: 'the hard stop, long after', from: locked(3, at(-365 * 24 * 60 * MINUTE)), send: 'right', answer: 'rejected', to: locked(3, at(-365 * 24 * 60 * MINUTE)), checks: 0 },
  ])('$on, $send code: $answer', async ({ from, send, answer, to, checks, log }) => {
    await store(from);
    expect(await signIn(send === 'right' ? codeFor(key, NOW) : wrongCodeFor(key, NOW))).toBe(answer);
    expect(await stored()).toMatchObject(to);
    expect(watched.checks).toBe(checks);
    expect(logged()).toEqual(log ? [log] : []);
  });

  it('counts a code already used like a wrong one (AC 42)', async () => {
    await store({ lastStep: Math.floor(NOW.getTime() / 30_000) });
    expect(await signIn(codeFor(key, NOW))).toBe('rejected');
    expect(await stored()).toEqual({ ...CLEAR, failedCodes: 1 });
  });

  it('counts nothing for a wrong password or a malformed code, whatever else is right (AC 49, 50)', async () => {
    await store({ failedCodes: 4, locks: 2 });
    expect(await signIn(wrongCodeFor(key, NOW), 'not-the-password')).toBe('rejected');
    expect(await signIn(codeFor(key, NOW), 'not-the-password')).toBe('rejected');
    expect(await signIn('12345')).toBe('invalid');
    expect(await stored()).toEqual({ failedCodes: 4, locks: 2, lockedUntil: null });
    expect(watched.checks).toBe(0);
    expect(await signIn(codeFor(key, NOW))).toBe('signed in');
  });

  it("leaves another admin's count, lock and last code alone (AC 58)", async () => {
    const other = await createAdmin('other@tests.example');
    await enrolForTest('other@tests.example');
    await getDb().update(adminSecondFactors).set({ failedCodes: 2, locks: 1 }).where(eq(adminSecondFactors.userId, other));
    await store({ failedCodes: 4 });
    await signIn(wrongCodeFor(key, NOW));
    expect((await stored()).locks).toBe(1);
    expect(await stored(other)).toEqual({ failedCodes: 2, locks: 1, lockedUntil: null });
  });
});

describe('the whole way to the hard stop and back (AC 51 to 53, 59)', () => {
  it('checks fifteen wrong codes in three rounds, then none, until a command clears the lock', async () => {
    for (const round of [0, 1, 2]) {
      const now = at(round * 15 * MINUTE);
      vi.setSystemTime(now);
      for (let attempt = 0; attempt < 5; attempt += 1) await signIn(wrongCodeFor(key, now));
      expect(await signIn(codeFor(key, now))).toBe('rejected');
      expect(watched.checks).toBe(5 * (round + 1));
    }
    expect(logged()).toEqual([LOCK, LOCK, LOCK_HARD]);

    const yearLater = at(365 * 24 * 60 * MINUTE);
    vi.setSystemTime(yearLater);
    expect(await signIn(codeFor(key, yearLater))).toBe('rejected');
    expect(watched.checks).toBe(15);
    expect((await sessionRows()).length).toBe(0);

    await upsertAdmin(getDb(), ADMIN_EMAIL, ADMIN_PASSWORD);
    expect(await signIn(codeFor(key, yearLater))).toBe('signed in');
  });

  it('opens again after enrol-admin, with the new key', async () => {
    await store({ locks: 3 });
    const replaced = await enrolForTest();
    expect(await signIn(codeFor(replaced, NOW))).toBe('signed in');
  });
});

describe('more wrong codes at once than the limit allows (AC 56)', () => {
  it('checks five of twenty and refuses the rest unchecked', async () => {
    const wrong = wrongCodeFor(key, NOW);
    const answers = await Promise.all(Array.from({ length: 20 }, () => signIn(wrong)));
    expect(answers).toEqual(Array(20).fill('rejected'));
    expect(watched.checks).toBe(5);
    expect(await stored()).toEqual({ failedCodes: 0, locks: 1, lockedUntil: at(15 * MINUTE) });
    expect(logged()).toEqual([LOCK]);
  });
});
