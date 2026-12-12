import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { feeds, networks, shops } from '@/db/schema';
import { readProductForAdmin } from '@/server/admin/products';
import { deleteFeed } from '@/server/admin/sources';
import { seedDemoData } from '@/server/seed';

import messages from '../../messages/es-ES.json';
import { DEMO_COUNTS } from '../fixtures/demo';
import { SITE_ORIGIN, createAdmin, signInForCookie } from '../support/admin';
import { insertFeed, insertOffer, insertProduct, insertShop, storedAddress } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { propValues } from '../support/element-props';
import { DELETE_NOTE, deleteOffences } from '../support/delete-offences';
import { insertFeedOfKind } from '../support/feed-delete';
import { startAdminRequest } from '../support/next-request';
import { sourceRowOf } from '../support/source-rows';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// US-3.1 / T3.1.3, ACs 6, 9, 13, 18, 21, 26, 37 and 38 on the server-rendered pages: the
// sources list and the six form routes, rendered from the real page modules with a real
// translator, so the markup is what the browser's first response carries.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
  };
});

const copy = messages.Admin.Sources;
const form = messages.Admin.Form;

beforeEach(async () => {
  await resetDatabase();
  await createAdmin();
  const { cookie } = await signInForCookie();
  startAdminRequest({ cookie, origin: SITE_ORIGIN });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

const html = (element: unknown) => renderToStaticMarkup(element as never);
const noSearch = Promise.resolve({});

async function sourcesPage(searchParams: Record<string, string | string[] | undefined> = {}) {
  const { default: Page } = await import('@/app/admin/(shell)/tiendas/page');
  return html(await Page({ searchParams: Promise.resolve(searchParams) }));
}

/** The digest Next puts on a thrown notFound(), whatever its version prefix. */
async function notFoundOf(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
  } catch (error) {
    return /404|NOT_FOUND/.test(String((error as { digest?: unknown }).digest ?? ''));
  }
  return false;
}

let networkCount = 0;
async function aNetwork(name = 'Red Uno', slug = `red-uno-${(networkCount += 1)}`): Promise<number> {
  const [row] = await getDb().insert(networks).values({ name, slug }).returning({ id: networks.id });
  return row.id;
}

describe('the notice after a save (AC 43)', () => {
  it('any other value, an empty one or an injected one shows no notice and echoes nothing', async () => {
    for (const aviso of ['', 'otro', 'Red-creada', '<script>alert(1)</script>', 'https://evil.example']) {
      const page = await sourcesPage({ aviso });
      expect(page, aviso).not.toContain('data-testid="admin-notice"');
      expect(page, aviso).not.toContain('evil.example');
      expect(page, aviso).not.toContain('alert(1)');
    }
  });

  it('takes the first of a repeated parameter', async () => {
    expect(await sourcesPage({ aviso: ['red-guardada', 'feed-creado'] })).toContain(copy.noticeNetworkSaved);
  });
});

describe('the seeded page marks the demo rows and offers no delete (AC 34, 35; S3.9 AC 8, D-21)', () => {
  it('shows the Demo mark on the demo shops, feeds and network, the demo note on each demo feed, and no delete control anywhere', async () => {
    await seedDemoData(getDb());
    const page = await sourcesPage();
    // The demo shops, their feeds and the demo network.
    expect(page.match(/data-testid="demo-mark"/g)).toHaveLength(DEMO_COUNTS.shops + DEMO_COUNTS.feeds + 1);
    expect(page).toContain(`>${copy.demoMark}<`);
    expect(page).toContain(copy.domainNone);
    // One note per demo feed, the demo line and never the disable-first one, even on an approved demo feed.
    const notes = page.match(DELETE_NOTE) ?? [];
    expect(notes).toHaveLength(DEMO_COUNTS.feeds);
    for (const note of notes) expect(note).toContain(`>${copy.feedDeleteDemoNote}<`);
    expect(page).not.toContain(copy.feedDeleteDisableFirst);
    expect(deleteOffences(page)).toEqual([]);
  });
});

describe('the network and shop forms (AC 9, 13, 26, 41)', () => {
  it('a malformed, absent or unknown id is the admin not-found screen on every edit route', async () => {
    const { default: EditNetwork } = await import('@/app/admin/(shell)/tiendas/red/[id]/editar/page');
    const { default: EditShop } = await import('@/app/admin/(shell)/tiendas/tienda/[id]/editar/page');
    const { default: EditFeed } = await import('@/app/admin/(shell)/tiendas/feed/[id]/editar/page');
    for (const Page of [EditNetwork, EditShop, EditFeed]) {
      for (const id of ['abc', '0', '-1', '1.5', '2147483648', '2000000000', '99999', '']) {
        expect(await notFoundOf(() => Page({ params: Promise.resolve({ id }) })), `${Page.name} ${id}`).toBe(true);
      }
    }
  });

  it('a shop upload feed has no edit form: its id is not found', async () => {
    const shop = await insertShop();
    const [upload] = await getDb()
      .insert(feeds)
      .values({ shopId: shop.id, sourceType: 'shop_upload', url: 'upload.csv', isApproved: false, isDemo: false })
      .returning({ id: feeds.id });
    const { default: EditFeed } = await import('@/app/admin/(shell)/tiendas/feed/[id]/editar/page');
    expect(await notFoundOf(() => EditFeed({ params: Promise.resolve({ id: String(upload.id) }) }))).toBe(true);
    // And the list offers no edit link for it.
    const page = await sourcesPage();
    expect(page).not.toContain(`/admin/tiendas/feed/${upload.id}/editar`);
    expect(page).toContain(copy.domainUnavailable);
    expect(page).not.toContain('upload.csv');
  });
});

describe('the feed create form (AC 15, 38, 41)', () => {
  async function newFeed(searchParams: Record<string, string | string[] | undefined> = {}) {
    const { default: Page } = await import('@/app/admin/(shell)/tiendas/feed/nuevo/page');
    return html(await Page({ searchParams: Promise.resolve(searchParams) }));
  }

  it('?tienda= preselects that shop, and an unknown or malformed one preselects nothing', async () => {
    const one = await insertShop({ name: 'Una' });
    const two = await insertShop({ name: 'Dos' });
    await aNetwork();
    expect(await newFeed({ tienda: String(two.id) })).toContain(`<option value="${two.id}" selected="">Dos</option>`);
    expect(await newFeed({ tienda: String(one.id) })).toContain(`<option value="${one.id}" selected="">Una</option>`);
    for (const tienda of ['99999', 'abc', '0', '']) {
      const page = await newFeed({ tienda });
      expect(page, tienda).toContain(`<option value="" selected="">${form.Feed.shopPrompt}</option>`);
    }
  });
});

describe('the feed edit form (AC 18, 21, 22, 26)', () => {
  it('shows the shop as text, the network as a select, the host and an empty address field with its hint', async () => {
    const shop = await insertShop({ name: 'Tienda de edición' });
    const networkId = await aNetwork();
    const [feed] = await getDb()
      .insert(feeds)
      .values({
        shopId: shop.id,
        networkId,
        sourceType: 'affiliate_network',
        ...(await storedAddress(shop.id, 'https://feeds.example/f.csv')),
        isApproved: false,
        isDemo: false,
      })
      .returning({ id: feeds.id });
    const { default: Page } = await import('@/app/admin/(shell)/tiendas/feed/[id]/editar/page');
    const page = html(await Page({ params: Promise.resolve({ id: String(feed.id) }) }));
    expect(page).toContain('data-testid="source-shop-fixed"');
    expect(page).toContain('Tienda de edición');
    expect(page).not.toContain('name="shopId"');
    expect(page).toContain('name="networkId"');
    expect(page).toContain(`${form.Feed.currentDomainLabel}`);
    expect(page).toContain('feeds.example');
    expect(page).toContain(form.Feed.urlHintEdit);
    expect(page).toContain(`<h1`);
    expect(page).toContain(form.Feed.headingEdit.replace('{id}', String(feed.id)));
  });
});

describe('the shops table is untouched by a page render', () => {
  it('rendering every page writes nothing', async () => {
    await seedDemoData(getDb());
    const before = {
      shops: await getDb().select().from(shops).orderBy(shops.id),
      feeds: await getDb().select().from(feeds).orderBy(feeds.id),
    };
    await sourcesPage();
    const { default: NewFeed } = await import('@/app/admin/(shell)/tiendas/feed/nuevo/page');
    await NewFeed({ searchParams: noSearch });
    expect({
      shops: await getDb().select().from(shops).orderBy(shops.id),
      feeds: await getDb().select().from(feeds).orderBy(feeds.id),
    }).toEqual(before);
  });
});

// US-2.6 (T-2.6.3b), ACs 1, 3, 20 to 22: the real page over the real reader, the lines and the paused notes. The
// exact lines for 0, 1, many and 1.000 or more are tests/unit/sources-page-counts.test.ts (the reader replaced);
// here the numbers come from stored rows, and each note is compared with the S2.5 reason of the offer it speaks of.

describe('the paused notes agree with the shared rule and with the second count (S2.6, ACs 20 to 22)', () => {
  // The offer reason a note speaks of (S2.5): the two notes about the shop name its approval, the one about the feeds
  // names the feeds' approval.
  const REASON_OF_NOTE: Record<string, string> = {
    [copy.shopNotePaused]: 'offer_shop_not_approved',
    [copy.feedNotePaused]: 'offer_shop_not_approved',
    [copy.shopNoteNoApprovedFeed]: 'offer_feed_not_approved',
  };

  async function offerOf(feedId: number, slug: string) {
    const product = await insertProduct({ slug });
    const offerId = await insertOffer({ productId: product.id, feedId });
    return { productId: product.id, offerId };
  }

  async function reasonOf(productId: number, offerId: number): Promise<string | null> {
    const detail = await readProductForAdmin(productId);
    return detail?.offers.find((offer) => offer.id === offerId)?.reason ?? null;
  }

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])('shop approved %s, feed approved %s: each note as before, agreeing with the offer reason and the second count', async (shopApproved, feedApproved) => {
    const shop = await insertShop({ isApproved: shopApproved });
    const feedId = await insertFeed(shop.id, { isApproved: feedApproved });
    const { productId, offerId } = await offerOf(feedId, `nota-${Number(shopApproved)}-${Number(feedApproved)}`);

    const page = await sourcesPage();
    const shopRow = sourceRowOf(page, 'shop', shop.id);
    const feedRow = sourceRowOf(page, 'feed', feedId);

    // AC 20: the conditions of the notes, as the story states them.
    expect(feedRow.note).toBe(feedApproved && !shopApproved ? copy.feedNotePaused : null);
    expect(shopRow.note).toBe(
      !shopApproved
        ? feedApproved
          ? copy.shopNotePaused
          : null
        : !feedApproved
          ? copy.shopNoteNoApprovedFeed
          : null,
    );

    // AC 21: wherever a note says why, the offer reads that reason on /admin/productos/[id].
    const reason = await reasonOf(productId, offerId);
    for (const note of [shopRow.note, feedRow.note]) {
      if (note !== null) expect(reason, note).toBe(REASON_OF_NOTE[note]);
    }

    // AC 22: a row whose note says its offers are not shown reads 0 on the site; the first count is untouched.
    const live = shopApproved && feedApproved;
    expect(reason === null).toBe(live);
    for (const row of [shopRow, feedRow]) {
      expect(row.meta).toMatch(live ? / · 1 ofertas? · 1 en el sitio ahora$/ : / · 1 ofertas? · 0 en el sitio ahora$/);
      if (row.note !== null) expect(row.meta).toMatch(/ · 0 en el sitio ahora$/);
    }
  });

  it('a shop not approved with one approved feed and one not: the shop note and the approved feed note only, 0 on every line', async () => {
    const shop = await insertShop({ isApproved: false });
    const approved = await insertFeed(shop.id, { isApproved: true });
    const unapproved = await insertFeed(shop.id, { isApproved: false });
    const first = await offerOf(approved, 'nota-dos-feeds-a');
    const second = await offerOf(unapproved, 'nota-dos-feeds-b');

    const page = await sourcesPage();

    expect(sourceRowOf(page, 'shop', shop.id).note).toBe(copy.shopNotePaused);
    expect(sourceRowOf(page, 'feed', approved).note).toBe(copy.feedNotePaused);
    expect(sourceRowOf(page, 'feed', unapproved).note).toBeNull();
    expect(await reasonOf(first.productId, first.offerId)).toBe('offer_shop_not_approved');
    expect(await reasonOf(second.productId, second.offerId)).toBe('offer_shop_not_approved');
    for (const row of [sourceRowOf(page, 'shop', shop.id), sourceRowOf(page, 'feed', approved), sourceRowOf(page, 'feed', unapproved)]) {
      expect(row.meta).toMatch(/ en el sitio ahora$/);
      expect(row.meta).toMatch(/ · 0 en el sitio ahora$/);
    }
  });

  it('an approved shop whose feeds are all not approved says so, and its offers read the feed reason', async () => {
    const shop = await insertShop();
    const one = await insertFeed(shop.id, { isApproved: false });
    const two = await insertFeed(shop.id, { isApproved: false });
    const first = await offerOf(one, 'nota-sin-feed-a');
    const second = await offerOf(two, 'nota-sin-feed-b');

    const page = await sourcesPage();

    expect(sourceRowOf(page, 'shop', shop.id).note).toBe(copy.shopNoteNoApprovedFeed);
    expect(sourceRowOf(page, 'feed', one).note).toBeNull();
    expect(sourceRowOf(page, 'feed', two).note).toBeNull();
    expect(await reasonOf(first.productId, first.offerId)).toBe('offer_feed_not_approved');
    expect(await reasonOf(second.productId, second.offerId)).toBe('offer_feed_not_approved');
    expect(sourceRowOf(page, 'shop', shop.id).meta).toMatch(/ · 2 ofertas · 0 en el sitio ahora$/);
  });

  it('a shop with no feed has no note, and an approved one with an approved feed has none either', async () => {
    const bare = await insertShop();
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    await offerOf(feedId, 'nota-ninguna');

    const page = await sourcesPage();

    expect(sourceRowOf(page, 'shop', bare.id).note).toBeNull();
    expect(sourceRowOf(page, 'shop', shop.id).note).toBeNull();
    expect(sourceRowOf(page, 'feed', feedId).note).toBeNull();
  });
});

// US-3.9 (T3.9.3), ACs 8, 11, 22 to 26, 29 and 30 on the real page over the real reader: which feed row has the
// delete control, which has the note that says why not, and what the confirmation says, read from the data the
// page hands the list (the confirmation is not in the first markup: it opens on a press, a browser-side step the
// J9 journey drives). The client behaviour of the panel and the shop-box line is the component unit tests.

type DeletionView =
  | { kind: 'note'; note: string }
  | { kind: 'control'; label: string; ariaLabel: string; confirmTitle: string; confirmBody: string; confirmYes: string; confirmYesPending: string; cancel: string };

const sourcesT = createTranslator({ locale: 'es-ES', messages, namespace: 'Admin.Sources' } as never) as unknown as (
  key: string,
  values?: Record<string, unknown>,
) => string;

/** The delete view the page built for each feed, by feed id. */
async function deletionViews(): Promise<Map<number, DeletionView>> {
  const { default: Page } = await import('@/app/admin/(shell)/tiendas/page');
  const element = await Page({ searchParams: noSearch });
  const shopViews = propValues(element, 'shops')[0] as { feeds: { id: number; deletion: DeletionView }[] }[];
  return new Map(shopViews.flatMap((shop) => shop.feeds.map((feed) => [feed.id, feed.deletion] as const)));
}

describe('the confirmation names the feed and counts every offer row (AC 23, 24, 25)', () => {
  const body = (source: string, offers: number, file = false) =>
    sourcesT(file ? 'confirmDeleteFeedBodyFile' : 'confirmDeleteFeedBody', { source, offers, offersText: String(offers) });

  it('an affiliate feed of 3 offer rows, one removed: the list says 2 and the confirmation says 3, by host and never the address', async () => {
    const shop = await insertShop({ name: 'Tienda Contada' });
    const url = 'https://tienda-feed.example:8443/privado/KEY-SENTINEL-p4g3/f.csv?apikey=KEY-SENTINEL-p4g3';
    const { feedId } = await insertFeedOfKind(shop.id, 'affiliate_network', { url });
    for (const [slug, isRemoved] of [['conta-uno', false], ['conta-dos', false], ['conta-tres', true]] as const) {
      await insertOffer({ productId: (await insertProduct({ slug })).id, feedId, isRemoved });
    }

    const page = await sourcesPage();
    const view = (await deletionViews()).get(feedId);

    expect(sourceRowOf(page, 'feed', feedId).meta).toMatch(/ · 2 ofertas · /);
    expect(view).toMatchObject({
      kind: 'control',
      confirmTitle: sourcesT('confirmDeleteFeedTitle', { id: feedId, shop: 'Tienda Contada' }),
      confirmBody: body('Dominio: tienda-feed.example', 3),
    });
    const text = JSON.stringify(view);
    expect(text).toContain('Tiene 3 ofertas, contando las que el feed ya no trae.');
    expect(text).toContain('No se puede deshacer.');
    for (const leak of ['KEY-SENTINEL', 'apikey', '8443', '/privado/', 'f.csv', 'https']) expect(text, leak).not.toContain(leak);
  });

  it('a host that cannot be read and a file name that is not one say "no disponible", and the delete stays allowed', async () => {
    const shop = await insertShop();
    const upload = (await insertFeedOfKind(shop.id, 'shop_upload', { url: 'subida.csv' })).feedId;
    const badFile = (await insertFeedOfKind(shop.id, 'catalogue_file', { url: 'https://nombre.example/malo.csv' })).feedId;

    const views = await deletionViews();

    expect(views.get(upload)).toMatchObject({ kind: 'control', confirmBody: body(`Dominio: ${copy.domainUnavailable}`, 0) });
    expect(views.get(badFile)).toMatchObject({ kind: 'control', confirmBody: body(`Archivo: ${copy.fileUnavailable}`, 0, true) });
    expect(JSON.stringify(views.get(badFile))).not.toContain('nombre.example');
  });
});

// US-10.3 (T10.3.5), ACs 20 and 22: the host is opened from the sealed address on each read.
describe('the host of a sealed address, with the key that sealed it and with another one', () => {
  async function editPage(feedId: number) {
    const { default: Page } = await import('@/app/admin/(shell)/tiendas/feed/[id]/editar/page');
    return html(await Page({ params: Promise.resolve({ id: String(feedId) }) }));
  }
  const confirmOf = async (feedId: number) => {
    const view = (await deletionViews()).get(feedId);
    return view?.kind === 'control' ? view.confirmBody : null;
  };

  it('shows it in lower case on the list, the confirmation and the edit page, and "no disponible" under another valid key', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const shop = await insertShop();
    const { feedId } = await insertFeedOfKind(shop.id, 'affiliate_network', { url: 'HTTPS://Tienda-Feed.example/Ruta/f.csv' });
    const { feedId: fileId } = await insertFeedOfKind(shop.id, 'catalogue_file', { url: 'catalogo.csv' });
    const demoId = await insertFeed(shop.id, { url: 'demo-feed:uno.csv', isDemo: true });

    for (const page of [sourceRowOf(await sourcesPage(), 'feed', feedId).html, await confirmOf(feedId), await editPage(feedId)]) {
      expect(page).toContain('tienda-feed.example');
      expect(page).not.toMatch(/Tienda-Feed|Ruta|f\.csv|sealed:/);
    }
    const others = async () => {
      const page = await sourcesPage();
      return [sourceRowOf(page, 'feed', fileId), sourceRowOf(page, 'feed', demoId), await confirmOf(fileId)];
    };
    const before = await others();

    vi.stubEnv('DATA_ENCRYPTION_KEY', 'otra-clave-de-prueba-0123456789abcdef0123456789');

    for (const page of [sourceRowOf(await sourcesPage(), 'feed', feedId).html, await confirmOf(feedId), await editPage(feedId)]) {
      expect(page).toContain(copy.domainUnavailable);
      expect(page).not.toMatch(/tienda-feed\.example|sealed:/i);
    }
    expect(await others()).toEqual(before);
    expect(JSON.stringify(before)).toContain('catalogo.csv');
  });
});

describe('a deleted feed is gone from the next render, and no result is stored (AC 16, 29)', () => {
  it('shows no row, no result line and no "feed gone" text for it, and its shop with no feed', async () => {
    const shop = await insertShop({ name: 'Tienda sin feed tras borrar' });
    const { feedId } = await insertFeedOfKind(shop.id, 'shop_upload');
    expect(await sourcesPage()).toContain(`data-testid="source-feed-${feedId}"`);

    expect((await deleteFeed(feedId)).status).toBe('deleted');

    const page = await sourcesPage();
    expect(page).not.toContain(`data-testid="source-feed-${feedId}"`);
    expect(page).not.toContain('data-testid="shop-delete-result"');
    expect(page).not.toContain(copy.deleteGone);
    expect(page).not.toMatch(/Feed \d+ eliminado/);
    expect(page).toContain('Tienda sin feed tras borrar');
    expect(page).toContain('data-testid="shop-no-feeds"');
    expect(page).toContain(copy.shopNoFeeds);
  });
});
