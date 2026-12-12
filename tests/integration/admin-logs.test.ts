import { sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteFeedAction, type FeedDeleteState } from '@/app/admin/(shell)/tiendas/actions';
import { closeDb, getDb } from '@/db/client';
import { adminSecondFactors } from '@/db/schema';
import { upsertAdmin } from '@/server/auth/accounts';
import { signInAction, signOutAction, type SignInState } from '@/server/auth/actions';
import { checkAdminSession, requireAdminAction, requireAdminPage } from '@/server/auth/guard';
import { enrolAdmin } from '@/server/auth/second-factor';

import {
  SITE_ORIGIN,
  codeFor,
  consoleMethods,
  enrolForTest,
  expireSessionRow,
  forge,
  requestWith,
  signInForCookie,
  wrongCodeFor,
} from '../support/admin';
import { resetDatabase } from '../support/db';
import { DELETE_KEY, deletableWorld, insertClickOn, insertFeedOfKind, withFailingDelete } from '../support/feed-delete';
import { nextRequest, redirectOf, startAdminRequest } from '../support/next-request';

// Guardrail 5, AC 28: sign-in success, sign-in failure, sign-out, a guard
// refusal and an account write put no email, password or session value into any
// console or process output. Recognisable sentinels are planted and searched for.
// S3.9 (AC 31, 32) adds the feed delete: the last describe below. US-2.2 (AC 61 to 63) adds the
// authenticator key and the code, which are invented at run time.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const EMAIL = 'LogSentinel.7c1e@sentinel.example';
const PASSWORD = 'PW-SENTINEL-4d9a22';
const WRONG = 'WRONG-SENTINEL-93be10';
const UNKNOWN = 'nobody.sentinel-55aa@sentinel.example';
const DOWN_URL = 'postgres://nobody:nothing@127.0.0.1:1/none';
const FORM_IDLE: SignInState = { status: 'idle' };
const NOW = new Date('2026-12-12T10:00:10.000Z');

let output: string[] = [];
/** The admin's authenticator key, the code it shows at NOW and one it does not. */
let key = '';
let code = '';
let wrongCode = '';

function capture() {
  output = [];
  for (const method of consoleMethods) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      output.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  // Direct writes to the process streams, which a library might use instead of console.
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => {
      output.push(String(chunk));
      return true;
    }) as never);
  }
}

/**
 * Fails if anything captured holds a planted value, in any case or encoding a log line might use. Names
 * the value by its place in the list: a failure must not print the value or the output that holds it.
 */
function expectNoSentinel(values: string[]) {
  const text = output.join('\n');
  values.forEach((value, index) => {
    const encodings = [
      value,
      value.toLowerCase(),
      value.toUpperCase(),
      encodeURIComponent(value),
      Buffer.from(value).toString('base64'),
      JSON.stringify(value),
    ];
    expect(encodings.some((needle) => text.includes(needle)), `the output holds planted value ${index}`).toBe(false);
  });
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function signInAs(fields: Record<string, string>, origin: string | null = SITE_ORIGIN) {
  startAdminRequest({ origin });
  try {
    return { state: await signInAction(FORM_IDLE, form(fields)) };
  } catch (error) {
    return { redirectedTo: await redirectOf(() => Promise.reject(error)) };
  }
}

beforeEach(async () => {
  await resetDatabase();
  await upsertAdmin(getDb(), EMAIL, PASSWORD);
  key = await enrolForTest(EMAIL);
  code = codeFor(key, NOW);
  wrongCode = wrongCodeFor(key, NOW);
  capture();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

describe('nothing sensitive reaches a log (AC 28)', () => {
  /** What the code under test sent to `console`, apart from the process streams. */
  const consoleLines = () => consoleMethods.flatMap((method) => vi.mocked(console[method]).mock.calls.flat());
  const planted = () => [EMAIL, 'LogSentinel', PASSWORD, WRONG, key, code, wrongCode];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  it('on a successful sign-in', async () => {
    const result = await signInAs({ email: EMAIL, password: PASSWORD, code });
    expect(result.redirectedTo).toBe('/admin');
    const { value } = nextRequest.cookieWrites[0];
    expectNoSentinel([...planted(), value, value.split('.')[0]]);
    expect(consoleLines().length).toBe(0);
  });

  it('on a failed sign-in: wrong password, unknown email, wrong code, used code, empty and malformed input', async () => {
    await signInAs({ email: EMAIL, password: WRONG, code });
    await signInAs({ email: UNKNOWN, password: WRONG, code });
    await signInAs({ email: EMAIL, password: PASSWORD, code: wrongCode });
    await signInAs({ email: EMAIL, password: PASSWORD, code });
    expect((await signInAs({ email: EMAIL, password: PASSWORD, code })).state?.status).toBe('rejected');
    await signInAs({ email: '', password: WRONG, code });
    await signInAs({ email: EMAIL, password: '', code });
    await signInAs({ email: EMAIL, password: PASSWORD, code: 'CODE-SENTINEL-2b7c' });
    await signInAs({ email: 'no-at-sign-sentinel', password: WRONG, code });
    expectNoSentinel([...planted(), UNKNOWN, 'nobody.sentinel', 'no-at-sign-sentinel', 'CODE-SENTINEL']);
    expect(consoleLines().length).toBe(0);
  });

  it('on a lock, the hard stop and a key that does not open: one fixed line each', async () => {
    const state = (set: Partial<typeof adminSecondFactors.$inferInsert>) => getDb().update(adminSecondFactors).set(set);
    await state({ failedCodes: 4 });
    await signInAs({ email: EMAIL, password: PASSWORD, code: wrongCode });
    await signInAs({ email: EMAIL, password: PASSWORD, code });
    await state({ failedCodes: 4, locks: 2, lockedUntil: null });
    await signInAs({ email: EMAIL, password: PASSWORD, code: wrongCode });
    await state({ locks: 0, lockedUntil: null, sealedKey: '00' });
    await signInAs({ email: EMAIL, password: PASSWORD, code });

    expectNoSentinel(planted());
    expect(consoleLines().length).toBe(3);
    const fixed = ['locked (LOCK)', 'locked (LOCK_HARD)', 'refused (KEY_UNREADABLE)'].map((text) => `admin-sign-in: ${text}`);
    expect(consoleLines().every((line, index) => line === fixed[index])).toBe(true);
  });

  it('on a sign-in refused for its origin', async () => {
    await signInAs({ email: EMAIL, password: PASSWORD, code }, 'https://evil.example');
    await signInAs({ email: EMAIL, password: PASSWORD, code }, null);
    expectNoSentinel(planted());
  });

  it('on a sign-in while the store is down', async () => {
    await closeDb();
    vi.stubEnv('DATABASE_URL', DOWN_URL);
    try {
      await signInAs({ email: EMAIL, password: PASSWORD, code });
    } finally {
      await closeDb();
    }
    expectNoSentinel([...planted(), 'nothing']);
  });

  it('on a session the store refuses, where the message itself carries the new token: the fixed line and the code', async () => {
    await getDb().execute(
      sql`create function refuse_session() returns trigger language plpgsql as $$ begin raise exception 'boom %', new.token; end $$`,
    );
    await getDb().execute(sql`create trigger refuse_session before insert on admin_sessions for each row execute function refuse_session()`);
    try {
      expect((await signInAs({ email: EMAIL, password: PASSWORD, code })).state?.status).toBe('unavailable');
    } finally {
      await getDb().execute(sql`drop function refuse_session() cascade`);
    }
    expectNoSentinel([...planted(), 'boom']);
    expect(consoleLines().length).toBe(1);
    expect(/^admin-sign-in: unavailable \(\w{5}\)$/.test(String(consoleLines()[0]))).toBe(true);
  });

  it('on an enrolment: a new key, a replaced key and a refusal', async () => {
    const replaced = (await enrolAdmin(getDb(), EMAIL)).key;
    await enrolAdmin(getDb(), UNKNOWN).catch(() => undefined);
    expectNoSentinel([...planted(), replaced, UNKNOWN]);
  });

  it('on sign-out, with a live session, from another origin, and with the store down', async () => {
    const session = await signInForCookie(EMAIL, PASSWORD);
    startAdminRequest({ cookie: session.cookie, origin: SITE_ORIGIN });
    await redirectOf(() => signOutAction());

    const second = await signInForCookie(EMAIL, PASSWORD);
    startAdminRequest({ cookie: second.cookie, origin: 'https://evil.example' });
    await redirectOf(() => signOutAction());

    await closeDb();
    vi.stubEnv('DATABASE_URL', DOWN_URL);
    try {
      startAdminRequest({ cookie: second.cookie, origin: SITE_ORIGIN });
      await redirectOf(() => signOutAction());
    } finally {
      await closeDb();
    }
    expectNoSentinel([EMAIL, 'LogSentinel', PASSWORD, session.token, second.token, session.cookie, second.cookie]);
  });

  it('on a guard refusal: forged, expired, signed-out and unavailable', async () => {
    const live = await signInForCookie(EMAIL, PASSWORD);
    const expired = await signInForCookie(EMAIL, PASSWORD);
    await expireSessionRow(expired.token);

    for (const cookie of [forge(live.cookie), expired.cookie, 'admin.session_token=garbage-sentinel']) {
      startAdminRequest({ cookie });
      await checkAdminSession(nextRequest.headers);
      await requireAdminAction();
      await requireAdminPage().catch(() => undefined);
    }
    await closeDb();
    vi.stubEnv('DATABASE_URL', DOWN_URL);
    try {
      startAdminRequest({ cookie: live.cookie });
      await checkAdminSession(requestWith(live.cookie));
      await requireAdminAction();
    } finally {
      await closeDb();
    }
    expectNoSentinel([EMAIL, 'LogSentinel', PASSWORD, live.token, expired.token, live.cookie, 'garbage-sentinel']);
  });

  it('on an account write: create, re-run and refusal', async () => {
    await upsertAdmin(getDb(), EMAIL, 'REPLACED-SENTINEL-77c0');
    await upsertAdmin(getDb(), 'ANOTHER.sentinel@sentinel.example', 'ANOTHER-SENTINEL-18ef');
    await upsertAdmin(getDb(), 'refused.sentinel@sentinel.example', 'abc').catch(() => undefined);
    expectNoSentinel([
      EMAIL,
      'LogSentinel',
      PASSWORD,
      'REPLACED-SENTINEL',
      'ANOTHER',
      'ANOTHER-SENTINEL-18ef',
      'refused.sentinel',
    ]);
  });

  it('and the guard logs only a short code when it fails', async () => {
    const live = await signInForCookie(EMAIL, PASSWORD);
    await closeDb();
    vi.stubEnv('DATABASE_URL', DOWN_URL);
    try {
      await checkAdminSession(requestWith(live.cookie));
    } finally {
      await closeDb();
    }
    const guardLines = output.filter((line) => line.includes('admin-guard'));
    expect(guardLines.length).toBeGreaterThan(0);
    for (const line of guardLines) expect(line).toMatch(/^admin-guard: unavailable \([A-Za-z0-9_]{1,40}\)$/);
  });
});

// US-3.9 (T3.9.3), ACs 31 and 32 (guardrail 5): a feed delete writes nothing to any log when it succeeds or is
// refused, and one fixed line with a code when its origin is refused or the write fails. The planted values are
// the admin's email and password, the session cookie, the shop name and a key in the feed's address.
describe('a feed delete logs nothing, or a fixed line and a code, never a value (S3.9, AC 31, 32)', () => {
  const SHOP = 'ShopSentinel-9b27';
  const KEY = DELETE_KEY;
  const IDLE: FeedDeleteState = { status: 'idle' };

  /** What the code under test sent to `console`, apart from the process streams. */
  function consoleLines(): string[] {
    return consoleMethods.flatMap((method) =>
      vi.mocked(console[method]).mock.calls.map((args) => args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' ')),
    );
  }

  async function signedIn() {
    const session = await signInForCookie(EMAIL, PASSWORD);
    startAdminRequest({ cookie: session.cookie, origin: SITE_ORIGIN });
    return session;
  }

  function expectClean(session: { token: string; cookie: string }, values: string[] = []) {
    expectNoSentinel([EMAIL, 'LogSentinel', PASSWORD, session.token, session.cookie, SHOP, KEY, ...values]);
  }

  it('on a successful delete, and the world it acts on holds every planted value', async () => {
    const world = await deletableWorld({ shopName: SHOP });
    expect(world.url).toContain(KEY);
    const session = await signedIn();

    const state = await deleteFeedAction(IDLE, form({ id: String(world.feedId) }));

    expect(state).toMatchObject({ status: 'deleted', feedId: world.feedId });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/tiendas');
    expect(consoleLines()).toEqual([]);
    expectClean(session);
  });

  it('on every refusal: approved, demo, a click, a feed that is gone, and a malformed id', async () => {
    const world = await deletableWorld({ shopName: SHOP });
    const approved = (await insertFeedOfKind(world.shopId, 'affiliate_network', { approved: true })).feedId;
    const demo = (await insertFeedOfKind(world.shopId, 'affiliate_network', { demo: true })).feedId;
    await insertClickOn(world.offerIds.live);
    const session = await signedIn();

    const answers = [
      await deleteFeedAction(IDLE, form({ id: String(approved) })),
      await deleteFeedAction(IDLE, form({ id: String(demo) })),
      await deleteFeedAction(IDLE, form({ id: String(world.feedId) })),
      await deleteFeedAction(IDLE, form({ id: '2000000000' })),
      await deleteFeedAction(IDLE, form({ id: 'abc' })),
    ];

    expect(answers.map((answer) => (answer.status === 'refused' ? answer.reason : answer.status))).toEqual([
      'approved',
      'demo',
      'clicks',
      'gone',
      'failed',
    ]);
    expect(consoleLines()).toEqual([]);
    expectClean(session);
  });

  it('on a request with no valid session', async () => {
    const world = await deletableWorld({ shopName: SHOP });
    const live = await signInForCookie(EMAIL, PASSWORD);
    const expired = await signInForCookie(EMAIL, PASSWORD);
    await expireSessionRow(expired.token);

    for (const cookie of [undefined, forge(live.cookie), expired.cookie]) {
      startAdminRequest({ cookie, origin: SITE_ORIGIN });
      expect(await redirectOf(() => deleteFeedAction(IDLE, form({ id: String(world.feedId) })))).toBe('/admin/acceso?aviso=sesion');
    }

    expect(consoleLines()).toEqual([]);
    expectClean(live, [expired.token, expired.cookie]);
  });

  it('on a request from another origin: one fixed line each, and no value', async () => {
    const world = await deletableWorld({ shopName: SHOP });
    const session = await signInForCookie(EMAIL, PASSWORD);

    for (const origin of ['https://evil.example', 'null', null]) {
      startAdminRequest({ cookie: session.cookie, origin });
      expect(await deleteFeedAction(IDLE, form({ id: String(world.feedId) }))).toEqual({ status: 'failed', feedId: null });
    }

    expect(consoleLines()).toEqual(Array(3).fill('admin-sources: refused (ORIGIN)'));
    expectClean(session);
  });

  it('on a write that fails, where the database message itself carries every feed address: the fixed line and the code', async () => {
    const world = await deletableWorld({ shopName: SHOP });
    const session = await signedIn();

    const state = await withFailingDelete('feeds', () => deleteFeedAction(IDLE, form({ id: String(world.feedId) })));

    expect(state).toEqual({ status: 'failed', feedId: world.feedId });
    expect(consoleLines()).toEqual(['admin-sources: failed (P0001)']);
    expectClean(session, ['boom']);
  });

  it('is shown to catch a leak: a line that held the shop name or the key would fail the check', () => {
    output = [`admin-sources: failed (P0001) ${SHOP}`];
    expect(() => expectNoSentinel([SHOP])).toThrow();
    output = [`admin-sources: refused ${KEY.toLowerCase()}`];
    expect(() => expectNoSentinel([KEY])).toThrow();
  });
});
