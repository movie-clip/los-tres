import { createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createFeedAction,
  deleteFeedAction,
  updateFeedAction,
  type FeedDeleteState,
  type SourceFormState,
} from '@/app/admin/(shell)/tiendas/actions';
import { closeDb, getDb } from '@/db/client';
import { feeds, networks } from '@/db/schema';
import { getFeedForEdit, listSourcesForAdmin } from '@/server/admin/sources';

import { SITE_ORIGIN, consoleMethods, createAdmin, signInForCookie } from '../support/admin';
import { assertTestDatabase, resetDatabase } from '../support/db';
import { addressOf, insertFeed, insertOffer, insertProduct, insertShop, storedAddress } from '../support/catalogue';
import { withFailingDelete } from '../support/feed-delete';
import { redirectOf, startAdminRequest } from '../support/next-request';

// US-3.1 / T3.1.3, ACs 23 to 25, 28 and 29 (guardrail 5): a recognisable key planted in a
// feed address is found nowhere in captured output, in a returned state, in a rendered page,
// or in the data a page hands to a client component. Only the host may appear.
// US-10.3 (T10.3.5), ACs 29 and 30: the feeds are stored sealed, so the same checks also look for the
// sealed text, the stand-in and the encryption key.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const messages = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages, namespace } as never) as unknown,
  };
});

const KEY = 'KEY-SENTINEL-77e0b2';
const TOKEN = 'TOKEN-SENTINEL-19ac44';
const USER = 'USER-SENTINEL-6d31';
const PASS = 'PASS-SENTINEL-c0f8';
const SECRET_URL = `https://feeds.example:8443/private/${KEY}/catalogo.csv?apikey=${KEY}&token=${TOKEN}#frag-${KEY}`;
/** Every fragment of the address that must never show: the host is the only thing allowed through. */
const LEAKS = [KEY, TOKEN, 'apikey', 'token=', ':8443', '/private/', 'catalogo.csv', 'frag-', 'https://', 'https:'];
/** The same for a rendered page, whose own copy says "https://" in a hint: the scheme only counts in front of a host. */
const PAGE_LEAKS = [KEY, TOKEN, 'apikey', 'token=', ':8443', '/private/', 'catalogo.csv', 'frag-', 'https://feeds', 'https://upload', 'feeds.example/', 'upload.example/', 'feeds.example:', 'upload.example:'];

const IDLE: SourceFormState = { status: 'idle' };
const IDLE_DELETE: FeedDeleteState = { status: 'idle' };
let output: string[] = [];
/** The stand-in and the sealed text of every feed a test stored so far, the deleted ones included. */
let stored = new Set<string>();

async function rememberStored() {
  for (const row of await getDb().select().from(feeds)) {
    if (row.sealedUrl !== null) stored.add(row.url).add(row.sealedUrl);
  }
  expect(stored.size).toBeGreaterThan(0);
}

function capture() {
  output = [];
  stored = new Set();
  for (const method of consoleMethods) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      output.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => {
      output.push(String(chunk));
      return true;
    }) as never);
  }
}

/** In any case or encoding a log line might use. */
function expectNoSecret(text: string, label: string, extra: string[] = []) {
  const values = [KEY, TOKEN, USER, PASS, process.env.DATA_ENCRYPTION_KEY ?? KEY, 'sealed:', ...stored, ...extra];
  const encodings = values.flatMap((value) => [
    value,
    value.toLowerCase(),
    value.toUpperCase(),
    encodeURIComponent(value),
    Buffer.from(value).toString('base64'),
    JSON.stringify(value),
  ]);
  for (const needle of encodings) expect(text, `${label} holds ${needle.slice(0, 8)}...`).not.toContain(needle);
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(async () => {
  await resetDatabase();
  await createAdmin();
  capture();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

async function signIn() {
  const { cookie } = await signInForCookie();
  startAdminRequest({ cookie, origin: SITE_ORIGIN });
  return cookie;
}

async function planted() {
  const shop = await insertShop({ name: 'Tienda Secreta' });
  const [network] = await getDb().insert(networks).values({ name: 'Red Secreta', slug: 'red-secreta' }).returning({ id: networks.id });
  const [feed] = await getDb()
    .insert(feeds)
    .values({ shopId: shop.id, networkId: network.id, sourceType: 'affiliate_network', ...(await storedAddress(shop.id, SECRET_URL)), isApproved: true, isDemo: false })
    .returning({ id: feeds.id });
  const uploadId = await insertFeed(shop.id, { url: `https://${USER}:${PASS}@upload.example/f.csv?apikey=${KEY}`, isApproved: false });
  await rememberStored();
  return { shop, network, feedId: feed.id, uploadId };
}

describe('the action path writes the key to no log (AC 28)', () => {
  it('on success, on a refusal and on a duplicate, for create and for edit', async () => {
    const { shop, network, feedId } = await planted();
    await signIn();
    const created = `https://feeds.example/nuevo.csv?apikey=${KEY}&token=${TOKEN}`;

    await redirectOf(() => createFeedAction(IDLE, form({ shopId: String(shop.id), networkId: String(network.id), url: created })));
    const duplicate = await createFeedAction(IDLE, form({ shopId: String(shop.id), networkId: String(network.id), url: created }));
    const refusedHttp = await createFeedAction(
      IDLE,
      form({ shopId: String(shop.id), networkId: String(network.id), url: `http://feeds.example/x?apikey=${KEY}` }),
    );
    const refusedCredentials = await createFeedAction(
      IDLE,
      form({ shopId: String(shop.id), networkId: String(network.id), url: `https://${USER}:${PASS}@feeds.example/x?apikey=${KEY}` }),
    );
    const tooLong = await createFeedAction(
      IDLE,
      form({ shopId: String(shop.id), networkId: String(network.id), url: `https://feeds.example/${KEY}${'a'.repeat(2100)}` }),
    );
    await redirectOf(() =>
      updateFeedAction(IDLE, form({ id: String(feedId), networkId: String(network.id), url: `https://feeds.example/rotada.csv?apikey=${KEY}` })),
    );
    const editRefused = await updateFeedAction(
      IDLE,
      form({ id: String(feedId), networkId: String(network.id), url: `https://${USER}:${PASS}@feeds.example/x` }),
    );

    const refusals = [duplicate, refusedHttp, refusedCredentials, tooLong, editRefused];
    expect(refusals.map((state) => state.status)).toEqual(Array(5).fill('refused'));
    await rememberStored();
    expectNoSecret(JSON.stringify(refusals), 'the returned states');
    expectNoSecret(output.join('\n'), 'the captured output');
  });

  it('on a write that fails, where the database error message itself carries the address', async () => {
    const { shop, network, feedId } = await planted();
    await signIn();
    await assertTestDatabase();
    const db = getDb();
    // The address is sealed before it reaches the database, so the message carries it as text, beside what is stored.
    await db.execute(
      sql.raw(
        `create function fail_feed_write() returns trigger language plpgsql as $$ begin raise exception 'boom https://feeds.example/y?apikey=${KEY} % %', new.url, new.sealed_url using errcode = 'P0001'; end $$`,
      ),
    );
    await db.execute(sql.raw('create trigger fail_feed_write before insert or update on feeds for each row execute function fail_feed_write()'));
    let states: SourceFormState[];
    try {
      states = [
        await createFeedAction(IDLE, form({ shopId: String(shop.id), networkId: String(network.id), url: `https://feeds.example/y?apikey=${KEY}` })),
        await updateFeedAction(IDLE, form({ id: String(feedId), networkId: String(network.id), url: `https://feeds.example/z?apikey=${KEY}` })),
      ];
    } finally {
      await db.execute(sql.raw('drop trigger if exists fail_feed_write on feeds'));
      await db.execute(sql.raw('drop function if exists fail_feed_write()'));
    }

    expect(states.map((state) => state.status)).toEqual(['failed', 'failed']);
    expect(output.filter((line) => line.includes('admin-sources'))).toEqual(['admin-sources: failed (P0001)', 'admin-sources: failed (P0001)']);
    expectNoSecret(output.join('\n'), 'the captured output');
    expectNoSecret(JSON.stringify(states), 'the returned states');
    // The stored address is intact: the failed edit changed nothing.
    const [row] = await db.select().from(feeds).where(sql`${feeds.id} = ${feedId}`);
    expect(await addressOf(row)).toBe(SECRET_URL);
  });

  it('on the list and edit reads', async () => {
    const { feedId } = await planted();
    await signIn();
    await listSourcesForAdmin();
    await getFeedForEdit(feedId);
    expectNoSecret(output.join('\n'), 'the captured output');
  });
});

describe('the reads hand out the host and nothing else (AC 23, 25)', () => {
  it('the list and the edit read carry no part of the address', async () => {
    const { feedId, uploadId } = await planted();
    const list = await listSourcesForAdmin();
    const edit = await getFeedForEdit(feedId);
    const text = JSON.stringify([list, edit]);
    expect(text).toContain('feeds.example');
    expect(text).toContain('upload.example');
    for (const leak of [...LEAKS, USER, PASS]) expect(text, leak).not.toContain(leak);
    expectNoSecret(text, 'the two reads');
    expect(list[0].feeds.map((feed) => [feed.id, feed.host])).toEqual([
      [feedId, 'feeds.example'],
      [uploadId, 'upload.example'],
    ]);
  });
});

/** Every string a page element hands down in props, children included: what a client component would be sent. */
function propStrings(node: ReactNode | unknown, seen = new Set<unknown>()): string[] {
  if (node === null || node === undefined || typeof node === 'boolean' || typeof node === 'function') return [];
  if (typeof node === 'string') return [node];
  if (typeof node === 'number') return [String(node)];
  if (typeof node !== 'object' || seen.has(node)) return [];
  seen.add(node);
  if (Array.isArray(node)) return node.flatMap((child) => propStrings(child, seen));
  if (isValidElement(node)) return propStrings((node as { props: unknown }).props, seen);
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => [key, ...propStrings(value, seen)]);
}

describe('a rendered admin page and the data it hands to its client components (AC 23, 25, 26)', () => {
  it('the sources list shows the host, and no other part of any address, in its HTML or its props', async () => {
    await planted();
    await signIn();
    const { default: SourcesPage } = await import('@/app/admin/(shell)/tiendas/page');

    const element = await SourcesPage({ searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(element);
    const props = propStrings(element).join('\n');

    for (const [label, text] of [['html', html], ['props', props]] as const) {
      expect(text, label).toContain('feeds.example');
      for (const leak of [...PAGE_LEAKS, USER, PASS]) expect(text, `${label} holds ${leak}`).not.toContain(leak);
    }
    expectNoSecret(html, 'the sources HTML');
    expectNoSecret(props, 'the sources props');
    expect(output.join('\n')).not.toContain('feeds.example');
  });

  it('the feed edit form shows the host as text, an empty address field, and the keep-it hint', async () => {
    const { feedId } = await planted();
    await signIn();
    const { default: EditFeedPage } = await import('@/app/admin/(shell)/tiendas/feed/[id]/editar/page');

    const element = await EditFeedPage({ params: Promise.resolve({ id: String(feedId) }) });
    const html = renderToStaticMarkup(element);
    const props = propStrings(element).join('\n');

    expect(html).toContain('feeds.example');
    for (const text of [html, props]) {
      for (const leak of [...PAGE_LEAKS, USER, PASS]) expect(text, leak).not.toContain(leak);
    }
    const input = /<input\b[^>]*\bname="url"[^>]*>/.exec(html)?.[0] ?? '';
    expect(input).not.toBe('');
    expect(input).not.toMatch(/\bvalue=/);
    expect(html).toContain('Déjala vacía para conservar la URL actual.');
    // The warning of AC 21 stands above the field for an approved feed, before any script runs.
    expect(html).toContain('feed-warning');
    expect(html.indexOf('feed-warning')).toBeLessThan(html.indexOf('name="url"'));
    expectNoSecret(html, 'the edit form HTML');
    expectNoSecret(props, 'the edit form props');
  });

  it('the create form carries no address either, and a hidden input holds only the id', async () => {
    const { shop } = await planted();
    await signIn();
    const { default: NewFeedPage } = await import('@/app/admin/(shell)/tiendas/feed/nuevo/page');
    const element = await NewFeedPage({ searchParams: Promise.resolve({ tienda: String(shop.id) }) });
    const html = renderToStaticMarkup(element);
    const input = /<input\b[^>]*\bname="url"[^>]*>/.exec(html)?.[0] ?? '';
    expect(input).not.toMatch(/\bvalue=/);
    for (const hidden of html.match(/<input\b[^>]*type="hidden"[^>]*>/g) ?? []) {
      expect(hidden).not.toMatch(/https?:|apikey|KEY-SENTINEL/);
    }
    for (const leak of [...PAGE_LEAKS, USER, PASS]) expect(html, leak).not.toContain(leak);
  });

  it('a demo feed shows no address field and no stored value, the demo phrase in its place', async () => {
    const shop = await insertShop({ name: 'Tienda Demo Prueba' });
    const demoId = await insertFeed(shop.id, { url: 'demo-feed:feed-uno.csv', isDemo: true });
    const [network] = await getDb().insert(networks).values({ name: 'Red Demo', slug: 'red-d' }).returning({ id: networks.id });
    await getDb().update(feeds).set({ networkId: network.id, sourceType: 'affiliate_network' }).where(sql`${feeds.id} = ${demoId}`);
    await signIn();
    const { default: SourcesPage } = await import('@/app/admin/(shell)/tiendas/page');
    const { default: EditFeedPage } = await import('@/app/admin/(shell)/tiendas/feed/[id]/editar/page');

    const list = renderToStaticMarkup(await SourcesPage({ searchParams: Promise.resolve({}) }));
    const edit = renderToStaticMarkup(await EditFeedPage({ params: Promise.resolve({ id: String(demoId) }) }));

    expect(list).not.toContain('demo-feed:');
    expect(edit).not.toContain('demo-feed:');
    expect(edit).not.toMatch(/\bname="url"/);
    expect(edit).toContain('feed-demo-hint');
    expect(edit).toContain('ninguno (demostración)');
  });

  it('is shown to catch a leak: a stored address that reached the props or the HTML would fail the checks above', () => {
    const element = createElement('div', { data: { url: SECRET_URL } }, createElement('input', { name: 'url', defaultValue: SECRET_URL }));
    expect(propStrings(element).join('\n')).toContain(KEY);
    expect(renderToStaticMarkup(element)).toContain(KEY);
  });
});

// US-3.9 (T3.9.3), AC 35 (guardrail 5): the key planted in a feed address is found nowhere in what the delete
// puts out: the page and the data it hands the list (the confirmation names the host only), every answer of the
// action for a delete, a refusal and a failure, and the captured output. Only the host may appear.
describe('the feed delete carries no part of the address, for a success, a refusal and a failure (S3.9, AC 35)', () => {
  const OWN_URL = SECRET_URL.replace('catalogo.csv', 'otro-borrar.csv');
  const DELETE_LEAKS = [...LEAKS, 'otro-borrar.csv'];
  /** For a rendered page, whose own copy says "https://" in a hint (see PAGE_LEAKS). */
  const PAGE_DELETE_LEAKS = [...PAGE_LEAKS, 'otro-borrar.csv'];

  /** One not approved affiliate feed with the planted address, one offer, in the shop `planted()` made. */
  async function deletable(shopId: number, networkId: number): Promise<number> {
    const [feed] = await getDb()
      .insert(feeds)
      .values({ shopId, networkId, sourceType: 'affiliate_network', ...(await storedAddress(shopId, OWN_URL)), isApproved: false, isDemo: false })
      .returning({ id: feeds.id });
    await rememberStored();
    await insertOffer({ productId: (await insertProduct()).id, feedId: feed.id });
    return feed.id;
  }

  it('the page and the data handed to the list show the host in the confirmation and no other part of the address', async () => {
    const { shop, network } = await planted();
    const feedId = await deletable(shop.id, network.id);
    await signIn();
    const { default: SourcesPage } = await import('@/app/admin/(shell)/tiendas/page');

    const element = await SourcesPage({ searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(element);
    const props = propStrings(element).join('\n');

    expect(props).toContain(`¿Eliminar el feed ${feedId} de Tienda Secreta?`);
    expect(props).toContain('Dominio: feeds.example · Tiene 1 oferta');
    for (const [label, text] of [['html', html], ['props', props]] as const) {
      for (const leak of [...PAGE_DELETE_LEAKS, USER, PASS]) expect(text, `${label} holds ${leak}`).not.toContain(leak);
      expectNoSecret(text, `the ${label}`);
    }
  });

  it('every answer of the action, and the captured output, hold no part of the address', async () => {
    const { shop, network, feedId: approvedFeed } = await planted();
    const feedId = await deletable(shop.id, network.id);
    await signIn();
    await assertTestDatabase();

    const failed = await withFailingDelete('feeds', () => deleteFeedAction(IDLE_DELETE, form({ id: String(feedId) })));
    const answers: FeedDeleteState[] = [
      failed,
      await deleteFeedAction(IDLE_DELETE, form({ id: String(approvedFeed) })),
      await deleteFeedAction(IDLE_DELETE, form({ id: String(feedId) })),
      await deleteFeedAction(IDLE_DELETE, form({ id: String(feedId) })),
      await deleteFeedAction(IDLE_DELETE, form({ id: `https://x.example/?apikey=${KEY}` })),
    ];

    expect(answers.map((answer) => (answer.status === 'refused' ? answer.reason : answer.status))).toEqual([
      'failed',
      'approved',
      'deleted',
      'gone',
      'failed',
    ]);
    const text = JSON.stringify(answers);
    for (const leak of [...DELETE_LEAKS, USER, PASS, 'Tienda Secreta', 'boom']) expect(text, leak).not.toContain(leak);
    expectNoSecret(text, 'the answers');
    expect(output.filter((line) => line.includes('admin-sources'))).toEqual(['admin-sources: failed (P0001)']);
    expectNoSecret(output.join('\n'), 'the captured output', ['Tienda Secreta']);
  });

  it('the deleted feed leaves no trace in the next list read', async () => {
    const { shop, network } = await planted();
    const feedId = await deletable(shop.id, network.id);
    await signIn();

    expect((await deleteFeedAction(IDLE_DELETE, form({ id: String(feedId) }))).status).toBe('deleted');

    const list = await listSourcesForAdmin();
    expect(list.flatMap((row) => row.feeds).map((feed) => feed.id)).not.toContain(feedId);
    expectNoSecret(JSON.stringify(list), 'the list after the delete');
  });
});
