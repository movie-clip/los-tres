import { revalidatePath } from 'next/cache';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteFeedAction, type FeedDeleteState } from '@/app/admin/(shell)/tiendas/actions';
import { closeDb } from '@/db/client';
import { signOutAction } from '@/server/auth/actions';

import { SITE_ORIGIN, consoleMethods, createAdmin, expireSessionRow, forge, signInForCookie } from '../support/admin';
import { resetDatabase } from '../support/db';
import { insertOffer, insertProduct, insertShop } from '../support/catalogue';
import {
  DELETE_KEY,
  WORLD_COUNTS,
  afterDeleting,
  deletableWorld,
  fullSnapshot,
  insertClickOn,
  insertFeedOfKind,
  withFailingDelete,
} from '../support/feed-delete';
import { nextRequest, redirectOf, startAdminRequest } from '../support/next-request';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// US-3.9 / T3.9.3, ACs 1 to 5, 18 and the answer side of 7 to 10, 19 and 20: the delete action as the
// role-and-origin matrix of the other source actions, against a feed the delete would otherwise succeed on,
// with offers (one removed), mappings (one mapped, one outside scope), fitments and clicks around it. The
// writer's own rules, the races and the kept-and-removed rows are admin-feed-delete-writer.test.ts.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const IDLE: FeedDeleteState = { status: 'idle' };
const SIGN_IN = '/admin/acceso?aviso=sesion';

function form(fields: Record<string, string | number>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, String(value));
  return data;
}

/** A form whose every read throws: a code path that reads it before the role check fails by name. */
function untouchedForm(): FormData {
  return {
    get: vi.fn(() => {
      throw new Error('form read before the role check');
    }),
  } as unknown as FormData;
}

let lines: string[] = [];
function captureLog() {
  lines = [];
  for (const method of consoleMethods) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
}

beforeEach(async () => {
  await resetDatabase();
  vi.mocked(revalidatePath).mockClear();
  captureLog();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

async function signedIn(): Promise<{ cookie: string; token: string }> {
  await createAdmin();
  return signInForCookie();
}

/** The four requests the role check refuses, each with its cookie (none for the first). */
const BAD_SESSIONS = ['no cookie', 'a forged cookie', 'an expired cookie', 'a signed-out cookie'] as const;
type BadSession = (typeof BAD_SESSIONS)[number];

async function badCookie(kind: BadSession): Promise<string | undefined> {
  const live = await signedIn();
  if (kind === 'no cookie') return undefined;
  if (kind === 'a forged cookie') return forge(live.cookie);
  if (kind === 'an expired cookie') {
    const expired = await signInForCookie();
    await expireSessionRow(expired.token);
    return expired.cookie;
  }
  const out = await signInForCookie();
  startAdminRequest({ cookie: out.cookie, origin: SITE_ORIGIN });
  await redirectOf(() => signOutAction());
  return out.cookie;
}

describe('a request with no valid session is refused before the form is read, and deletes nothing (AC 1, 2)', () => {
  // The same-site origin is sent on every request here, so the role check is the one thing in the way: take it
  // out of the action, or move it after the first read of the form, and these four fail (the first by the
  // "form read" error, the second by the feed being deleted).
  it.each(BAD_SESSIONS)('%s: redirects to sign-in and never reads the form', async (kind) => {
    await deletableWorld();
    const before = await fullSnapshot();
    const cookie = await badCookie(kind);

    startAdminRequest({ cookie, origin: SITE_ORIGIN });
    const untouched = untouchedForm();
    expect(await redirectOf(() => deleteFeedAction(IDLE, untouched))).toBe(SIGN_IN);

    expect(untouched.get).not.toHaveBeenCalled();
    expect(nextRequest.cookieWrites).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await fullSnapshot()).toEqual(before);
  });

  it.each(BAD_SESSIONS)('%s: a well-formed request for a deletable feed redirects and every row is unchanged', async (kind) => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const cookie = await badCookie(kind);

    startAdminRequest({ cookie, origin: SITE_ORIGIN });
    expect(await redirectOf(() => deleteFeedAction(IDLE, form({ id: world.feedId })))).toBe(SIGN_IN);

    expect(nextRequest.cookieWrites).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
    // The whole database: the feed, its offers (one removed), mappings, fitments, and every product, shop,
    // network and click around them.
    expect(await fullSnapshot()).toEqual(before);
  });

  it('the control: the same request with a live session deletes that feed, so the four above prove the check', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();

    startAdminRequest({ cookie, origin: SITE_ORIGIN });
    const state = await deleteFeedAction(IDLE, form({ id: world.feedId }));

    expect(state).toEqual({ status: 'deleted', feedId: world.feedId, ...WORLD_COUNTS });
    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
  });

  it('with the session check unavailable it returns failed with no feed and deletes nothing', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });
    vi.stubEnv('AUTH_SECRET', 'short');

    const state = await deleteFeedAction(IDLE, form({ id: world.feedId }));

    expect(state).toEqual({ status: 'failed', feedId: null });
    vi.unstubAllEnvs();
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await fullSnapshot()).toEqual(before);
  });
});

describe('a submission from another origin is refused before the form is read, and deletes nothing (AC 3)', () => {
  it('another origin, the string null, another port and no origin all return failed and log the one fixed line', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();

    for (const origin of ['https://evil.example', 'null', 'http://127.0.0.1:3001', null]) {
      startAdminRequest({ cookie, origin });
      const untouched = untouchedForm();
      expect(await deleteFeedAction(IDLE, untouched), String(origin)).toEqual({ status: 'failed', feedId: null });
      expect(untouched.get, String(origin)).not.toHaveBeenCalled();
      startAdminRequest({ cookie, origin });
      expect(await deleteFeedAction(IDLE, form({ id: world.feedId })), String(origin)).toEqual({ status: 'failed', feedId: null });
    }

    expect(await fullSnapshot()).toEqual(before);
    expect(lines).toEqual(Array(8).fill('admin-sources: refused (ORIGIN)'));
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(nextRequest.cookieWrites).toEqual([]);
  });
});

describe('a crafted submission deletes the one feed it names and skips no refusal (AC 4)', () => {
  const EXTRAS = { target: 'approve', approved: 'false', isApproved: 'false', demo: 'false', isDemo: 'false', clicks: 'none', force: 'true' };

  it('extra fields and a second id are ignored: only the first id is deleted', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    const data = new FormData();
    data.append('id', String(world.feedId));
    data.append('id', String(world.other.feedId));
    data.append('shopId', String(world.other.shopId));
    for (const [name, value] of Object.entries(EXTRAS)) data.append(name, value);
    const state = await deleteFeedAction(IDLE, data);

    expect(state).toEqual({ status: 'deleted', feedId: world.feedId, ...WORLD_COUNTS });
    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
  });

  it.each([
    ['an approved feed', 'approved'],
    ['a demo feed', 'demo'],
    ['a feed with a click', 'clicks'],
  ] as const)('%s named with fields that say otherwise is still refused for its reason and unchanged', async (_label, reason) => {
    const world = await deletableWorld();
    const shop = await insertShop();
    const { feedId } = await insertFeedOfKind(shop.id, 'affiliate_network', { approved: reason === 'approved', demo: reason === 'demo' });
    const product = await insertProduct();
    const offerId = await insertOffer({ productId: product.id, feedId });
    if (reason === 'clicks') await insertClickOn(offerId);
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    const state = await deleteFeedAction(IDLE, form({ id: feedId, ...EXTRAS, shopId: world.shopId }));

    expect(state).toEqual({ status: 'refused', feedId, reason });
    expect(await fullSnapshot()).toEqual(before);
  });
});

describe('an id that is not well formed, or names no feed, deletes nothing and is never a server error (AC 5)', () => {
  it.each(['abc', '0', '-3', '1.5', '2147483648', ' 7', '', '1e3', '0x10'])('the id %j is failed with no feed, no log and no write', async (bad) => {
    await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    expect(await deleteFeedAction(IDLE, form({ id: bad }))).toEqual({ status: 'failed', feedId: null });

    expect(lines).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await fullSnapshot()).toEqual(before);
  });

  it('a submission with no id at all is failed with no feed, no log and no write', async () => {
    await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    expect(await deleteFeedAction(IDLE, form({}))).toEqual({ status: 'failed', feedId: null });

    expect(lines).toEqual([]);
    expect(await fullSnapshot()).toEqual(before);
  });

  it('an id no row has is refused as gone, and the list is revalidated', async () => {
    await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    expect(await deleteFeedAction(IDLE, form({ id: 2_000_000_000 }))).toEqual({ status: 'refused', feedId: 2_000_000_000, reason: 'gone' });

    expect(revalidatePath).toHaveBeenCalledWith('/admin/tiendas');
    expect(lines).toEqual([]);
    expect(await fullSnapshot()).toEqual(before);
  });

  it('a repeated submission of a deleted feed is refused as gone, with the first delete intact', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    expect((await deleteFeedAction(IDLE, form({ id: world.feedId }))).status).toBe('deleted');
    expect(await deleteFeedAction(IDLE, form({ id: world.feedId }))).toEqual({ status: 'refused', feedId: world.feedId, reason: 'gone' });

    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
  });

  it('two submissions at once end with the feed deleted once and the other answer a refusal', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    const answers = await Promise.all([deleteFeedAction(IDLE, form({ id: world.feedId })), deleteFeedAction(IDLE, form({ id: world.feedId }))]);

    expect(answers.map((answer) => answer.status).sort()).toEqual(['deleted', 'refused']);
    expect(answers.find((answer) => answer.status === 'refused')).toEqual({ status: 'refused', feedId: world.feedId, reason: 'gone' });
    expect(answers.find((answer) => answer.status === 'deleted')).toEqual({ status: 'deleted', feedId: world.feedId, ...WORLD_COUNTS });
    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
    expect(lines).toEqual([]);
  });
});

describe('a signed-in call from the site origin answers with ids and counts, revalidates and logs nothing (AC 6, 27, 31, 32)', () => {
  it('a deletable feed: deleted with the counts of what went, the list revalidated, no redirect, no cookie, no log', async () => {
    const world = await deletableWorld();
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    const state = await deleteFeedAction(IDLE, form({ id: world.feedId }));

    expect(state).toEqual({ status: 'deleted', feedId: world.feedId, offers: 4, mappings: 2, fitments: 3 });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/tiendas');
    expect(nextRequest.cookieWrites).toEqual([]);
    expect(lines).toEqual([]);
    expect(await fullSnapshot()).toEqual(afterDeleting(before, world.feedId));
  });

  it.each([
    ['approved', { approved: true, demo: false }],
    ['demo', { approved: false, demo: true }],
    ['demo', { approved: true, demo: true }],
  ] as const)('a feed that is %s (%j): refused with that reason, the list revalidated, nothing logged, rows unchanged', async (reason, flags) => {
    const shop = await insertShop();
    const { feedId } = await insertFeedOfKind(shop.id, 'affiliate_network', flags);
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    expect(await deleteFeedAction(IDLE, form({ id: feedId }))).toEqual({ status: 'refused', feedId, reason });

    expect(revalidatePath).toHaveBeenCalledWith('/admin/tiendas');
    expect(lines).toEqual([]);
    expect(await fullSnapshot()).toEqual(before);
  });

  it('a feed with a click on a removed offer: refused for the clicks, nothing logged, the click kept', async () => {
    const world = await deletableWorld();
    await insertClickOn(world.offerIds.removed);
    const before = await fullSnapshot();
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    expect(await deleteFeedAction(IDLE, form({ id: world.feedId }))).toEqual({ status: 'refused', feedId: world.feedId, reason: 'clicks' });

    expect(lines).toEqual([]);
    expect(await fullSnapshot()).toEqual(before);
    expect(before.clicks).toHaveLength(2);
  });

  it('no member of any answer holds an address, a key, a shop name or an email', async () => {
    const world = await deletableWorld({ shopName: 'Tienda Secreta Borrar' });
    const { feedId: refused } = await insertFeedOfKind(world.shopId, 'affiliate_network', { approved: true });
    const { cookie } = await signedIn();
    startAdminRequest({ cookie, origin: SITE_ORIGIN });

    const answers: FeedDeleteState[] = [
      await deleteFeedAction(IDLE, form({ id: refused })),
      await deleteFeedAction(IDLE, form({ id: world.feedId })),
      await deleteFeedAction(IDLE, form({ id: world.feedId })),
      await deleteFeedAction(IDLE, form({ id: 'abc' })),
    ];

    expect(answers.map((answer) => answer.status)).toEqual(['refused', 'deleted', 'refused', 'failed']);
    const text = JSON.stringify(answers);
    for (const leak of [DELETE_KEY, 'feeds-', 'https', 'apikey', 'Tienda Secreta', '@tests.example']) expect(text, leak).not.toContain(leak);
  });
});

describe('a failure part-way rolls everything back, answers failed and logs a code only (AC 18)', () => {
  // The four deletes in the order the writer runs them: a failure at the offers is the first statement, one at
  // the feed is the last, so the earlier deletes have all run and must be undone.
  it.each(['offers', 'feed_category_mappings', 'fitments', 'feeds'] as const)(
    'a delete on %s that fails leaves the feed and every row in place',
    async (table) => {
      const world = await deletableWorld();
      const before = await fullSnapshot();
      const { cookie } = await signedIn();
      startAdminRequest({ cookie, origin: SITE_ORIGIN });

      const state = await withFailingDelete(table, () => deleteFeedAction(IDLE, form({ id: world.feedId })));

      expect(state).toEqual({ status: 'failed', feedId: world.feedId });
      expect(lines).toEqual(['admin-sources: failed (P0001)']);
      expect(JSON.stringify(state)).not.toMatch(/boom|apikey|KEY-SENTINEL/);
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(await fullSnapshot()).toEqual(before);
    },
  );
});
