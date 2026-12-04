import { readFileSync } from 'node:fs';
import path from 'node:path';

import { eq, sql } from 'drizzle-orm';
import type { Metadata } from 'next';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { offers, products } from '@/db/schema';
import { readProductForAdmin, setOfferHidden } from '@/server/admin/products';
import { setFeedApproval, setShopApproval } from '@/server/admin/sources';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { buildProductJsonLd } from '@/server/catalogue/product-jsonld';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';
import { getSimilarProducts } from '@/server/catalogue/similar-products';

import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';

import { allOffers, insertCategory, insertCollectedFeed, insertFeed, insertOffer, insertProduct, insertShop, vehicleIdBySlug } from '../support/catalogue';
import { sitemapProducts } from '../support/categories';
import { resetDatabase } from '../support/db';
import { allClicks, callGo } from '../support/go';
import { stubLocalFlag } from '../support/local-flag';
import { aFeedOf, importText, mapFeed, MAPPED } from '../support/matching';
import { stubNetworkOff } from '../support/network-off';
import { startRequest } from '../support/next-request';

// S7.7 (US-7.7, T7.7.2), test target 1, the guardrail sweep of AC 31 (D-13), with AC 2, 6, 7, 8, 18, 20, 24 and
// 28 read through the same readers. A product is made by the real import from feed A (the creating feed) and joined
// by an offer of feed B with other text; each side plants a marker word in its title and its description, so a leak
// is a plain string check. State is changed through the real writers (the approval setters, setOfferHidden, a
// removal import, the local-flag stub), never by editing rows. Every shop, feed and product is invented.
//
// The public readers of a product's title or description this build found (§ Readers in scope of the story):
//   1. the product page body (getPublicProductBySlug: title, description)
//   2. the page <title> and meta description (generateMetadata of the product page)
//   3. the JSON-LD (buildProductJsonLd: name, description)
//   4. category rows, price sort (getPublicCategoryPage, 'price-asc')
//   5. category rows, name sort (getPublicCategoryPage, 'name')
//   6. /buscar rows and the /buscar match (getPublicSearchPage)
//   7. similar-product rows (getSimilarProducts of a neighbour)
//   8. category rows and /buscar rows with a car (the with-car listings; the car has no fitment here, so the
//      product is listed as unknown)
// Membership readers (sitemap, /go) follow the shared "public now" rule and are read where the product leaves.

vi.setConfig({ testTimeout: 30_000 });

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof createTranslator>[0]),
  };
});
vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

beforeEach(async () => {
  await resetDatabase();
  stubNetworkOff();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

// The absence checks match a marker case-insensitively, so a reader that changed the case of the text still
// fails. They read every field of `readers()` but `meta.canonical`: it is the one field built from the slug, and
// the slug keeps the creating feed's words in lower case (D-4, accepted), so it may carry a marker that no shown
// text does. Every other field is shown text, and a field added later is covered.
const A = { title: 'Filtro Avefria uno', description: 'Texto Avefria largo', marker: 'Avefria' } as const;
const B = { title: 'Filtro Becada dos', description: 'Texto Becada corto', marker: 'Becada' } as const;
const C = { title: 'Filtro Cerceta tres', description: 'Texto Cerceta medio', marker: 'Cerceta' } as const;

const HEADER = 'id,title,brand,part_number,price,currency,url,description,category';
const csv = (...rows: string[]) => [HEADER, ...rows, ''].join('\n');
const row = (id: string, title: string, description: string, o: { part?: string; brand?: string; price?: string } = {}) =>
  `${id},${title},${o.brand ?? 'Marca Barrido'},${o.part ?? 'PN 900'},${o.price ?? '10.00'},EUR,https://tienda-${id}.example/p/${id},${description},${MAPPED}`;

type World = {
  slug: string;
  productId: number;
  categorySlug: string;
  neighbourSlug: string;
  feeds: Record<string, { feedId: number; shopId: number }>;
  offer: (externalId: string) => number;
};

async function offerIds(): Promise<Record<string, number>> {
  return Object.fromEntries((await allOffers()).map((offer) => [offer.externalId, offer.id]));
}

/**
 * Feed A creates the product (a-1) and a filler (a-2); then each joining feed, in the order given, adds its row of
 * the same key. Feed B also brings a neighbour of the same brand (b-2), whose similar block lists the product.
 */
async function world(joiners: { key: string; text: { title: string; description: string }; collected?: boolean }[] = [{ key: 'b', text: B }]): Promise<World> {
  const a = await aFeedOf('Tienda Alfa');
  const category = await mapFeed(a.feedId);
  await importText({ [a.feedId]: csv(row('a-1', A.title, A.description), row('a-2', 'Filtro relleno', 'Relleno', { part: 'PN 902' })) }, { feedId: a.feedId });
  const feeds: World['feeds'] = { a };
  for (const joiner of joiners) {
    const feed = await aFeedOf(`Tienda ${joiner.key}`, joiner.collected ? { sourceType: 'collected_file' } : {});
    await mapFeed(feed.feedId);
    const rows = [row(`${joiner.key}-1`, joiner.text.title, joiner.text.description, { price: '12.00' })];
    if (joiner.key === 'b') rows.push(row('b-2', 'Filtro vecino', 'Vecino', { part: 'PN 901', price: '30.00' }));
    await importText({ [feed.feedId]: csv(...rows) }, { feedId: feed.feedId });
    feeds[joiner.key] = feed;
  }
  const ids = await offerIds();
  const [product] = await getDb()
    .select({ id: offers.productId })
    .from(offers)
    .where(eq(offers.id, ids['a-1']));
  const slug = await slugOf(product.id);
  return {
    slug,
    productId: product.id,
    categorySlug: category.slug,
    neighbourSlug: '',
    feeds,
    offer: (externalId) => {
      if (ids[externalId] === undefined) throw new Error(`no offer ${externalId}`);
      return ids[externalId];
    },
  };
}

async function neighbourOf(w: World): Promise<string> {
  const id = w.offer('b-2');
  const [neighbour] = await getDb().select({ id: offers.productId }).from(offers).where(eq(offers.id, id));
  return slugOf(neighbour.id);
}

async function slugOf(productId: number): Promise<string> {
  const [found] = await getDb().select({ slug: products.slug }).from(products).where(eq(products.id, productId));
  return found.slug;
}

async function metadataOf(slug: string): Promise<Metadata> {
  startRequest({});
  const mod = await import('@/app/(public)/producto/[slug]/page');
  return mod.generateMetadata({ params: Promise.resolve({ slug }) });
}

/** What each public reader of the product's text says right now, and what a search for `term` lists for it. */
async function readers(w: World, term: string) {
  const page = await getPublicProductBySlug(w.slug);
  const meta = await metadataOf(w.slug);
  const jsonLd = page === null ? null : buildProductJsonLd(page);
  const cardTitle = async (sort: 'price-asc' | 'name') =>
    (await getPublicCategoryPage(w.categorySlug, 1, null, sort))?.products.find((card) => card.slug === w.slug)?.title ?? null;
  const search = await getPublicSearchPage(parseSearchTerm(term), 1);
  const carId = await vehicleIdBySlug(VEHICLE_CATALOGUE[0].slug);
  const carCard = (await getPublicCategoryPage(w.categorySlug, 1, null, 'price-asc', carId))?.products.find((card) => card.slug === w.slug)?.title ?? null;
  const carSearch = await getPublicSearchPage(parseSearchTerm(term), 1, carId);
  const neighbour = w.neighbourSlug === '' ? [] : await getSimilarProducts(w.neighbourSlug);
  return {
    page: page === null ? null : { title: page.title, description: page.description },
    meta: { title: meta.title ?? null, description: meta.description ?? null, canonical: meta.alternates?.canonical ?? null },
    jsonLd: jsonLd === null ? null : { name: jsonLd.name, description: jsonLd.description ?? null },
    priceCard: await cardTitle('price-asc'),
    nameCard: await cardTitle('name'),
    search: search?.state === 'results' ? (search.products.find((card) => card.slug === w.slug)?.title ?? null) : null,
    similar: neighbour.find((similar) => similar.slug === w.slug)?.title ?? null,
    carCard,
    carSearch: carSearch?.state === 'results' ? (carSearch.products.find((card) => card.slug === w.slug)?.title ?? null) : null,
  };
}

/** What the absence checks read: every field of `seen` but the slug-built canonical link, lower-cased. */
function shownText(seen: Awaited<ReturnType<typeof readers>>): string {
  return JSON.stringify({ ...seen, meta: { title: seen.meta.title, description: seen.meta.description } }).toLowerCase();
}

/** Every reader shows `text`, and no reader, no search for the other marker, names `absent`. */
async function expectShows(w: World, text: { title: string; description: string; marker: string }, absent: { marker: string }) {
  const seen = await readers(w, text.marker);
  expect(seen).toMatchObject({
    page: { title: text.title, description: text.description },
    jsonLd: { name: text.title, description: text.description },
    priceCard: text.title,
    nameCard: text.title,
    search: text.title,
    similar: text.title,
    carCard: text.title,
    carSearch: text.title,
  });
  expect(String(seen.meta.title)).toContain(text.title);
  expect(String(seen.meta.description)).toContain(text.title);
  expect(shownText(seen)).not.toContain(absent.marker.toLowerCase());
  // A search for the other feed's marker finds nothing (it is in no shown title).
  expect(await getPublicSearchPage(parseSearchTerm(absent.marker), 1)).toEqual({ state: 'no-results', term: absent.marker });
  return seen;
}

describe('the text comes from a listed offer on every public reader (AC 31, D-13)', () => {
  it('(h) control: nothing disabled, the creating feed A supplies the text everywhere (AC 1)', async () => {
    const w = await world();
    w.neighbourSlug = await neighbourOf(w);
    await expectShows(w, A, B);
  });

  type Disable = { name: string; act: (w: World) => Promise<unknown> };
  const DISABLES: Disable[] = [
    { name: '(a) A\'s feed unapproved', act: (w) => setFeedApproval(w.feeds.a.feedId, false) },
    { name: '(b) A\'s shop unapproved', act: (w) => setShopApproval(w.feeds.a.shopId, false) },
    { name: '(c) A\'s offer hidden', act: (w) => setOfferHidden(w.offer('a-1'), true) },
    {
      name: '(d) A\'s offer removed by an import',
      act: (w) =>
        importText({ [w.feeds.a.feedId]: csv(row('a-2', 'Filtro relleno', 'Relleno', { part: 'PN 902' })) }, { feedId: w.feeds.a.feedId }),
    },
  ];

  it.each(DISABLES)('$name: B\'s text is on every reader and A\'s marker on none (AC 2)', async ({ act }) => {
    const w = await world();
    w.neighbourSlug = await neighbourOf(w);
    await act(w);
    await expectShows(w, B, A);
    // The product is still public through B: its sitemap entry and B's /go stay.
    expect(await sitemapProducts()).toContain(w.slug);
    expect((await callGo(w.offer('b-1'))).status).toBe(302);
  });

  it('(a) the slug, the public address, the canonical link and the sitemap entry do not move (AC 8)', async () => {
    const w = await world();
    w.neighbourSlug = await neighbourOf(w);
    const before = await readers(w, A.marker);
    const slugBefore = (await getPublicProductBySlug(w.slug))?.slug;
    expect(before.meta.canonical).not.toBeNull();

    await setFeedApproval(w.feeds.a.feedId, false);

    expect((await getPublicProductBySlug(w.slug))?.slug).toBe(slugBefore);
    expect((await readers(w, B.marker)).meta.canonical).toBe(before.meta.canonical);
    expect(await sitemapProducts()).toContain(w.slug);
  });

  it('(g) A made listed again: A\'s text returns on the next request, with no import (AC 7)', async () => {
    const w = await world();
    w.neighbourSlug = await neighbourOf(w);
    for (const { act, undo } of [
      { act: () => setFeedApproval(w.feeds.a.feedId, false), undo: () => setFeedApproval(w.feeds.a.feedId, true) },
      { act: () => setShopApproval(w.feeds.a.shopId, false), undo: () => setShopApproval(w.feeds.a.shopId, true) },
      { act: () => setOfferHidden(w.offer('a-1'), true), undo: () => setOfferHidden(w.offer('a-1'), false) },
    ]) {
      await act();
      await expectShows(w, B, A);
      await undo();
      await expectShows(w, A, B);
    }
  });

  it('(f) no listed offer: the product is found nowhere, not even by B\'s text (AC 6)', async () => {
    const w = await world();
    w.neighbourSlug = await neighbourOf(w);
    await setOfferHidden(w.offer('a-1'), true);
    await setOfferHidden(w.offer('b-1'), true);

    const seen = await readers(w, B.marker);
    expect(seen).toEqual({
      page: null,
      meta: { title: null, description: null, canonical: null },
      jsonLd: null,
      priceCard: null,
      nameCard: null,
      search: null,
      similar: null,
      carCard: null,
      carSearch: null,
    });
    expect(await getPublicSearchPage(parseSearchTerm(A.marker), 1)).toEqual({ state: 'no-results', term: A.marker });
    expect(await sitemapProducts()).not.toContain(w.slug);
  });
});

describe('the collected wall: a collected offer never supplies the text of an unmarked product (AC 18, 20, guardrail 2)', () => {
  /**
   * Hand-written feed H creates the product, a collected feed (A, the marker this sweep watches) joins it, then B joins.
   * A's offer is stored before B's, so only the wall keeps A from supplying the text once H is off.
   */
  async function walled() {
    const h = await aFeedOf('Tienda Halcon');
    const category = await mapFeed(h.feedId);
    await importText({ [h.feedId]: csv(row('h-1', 'Filtro Halcon cero', 'Texto Halcon', { part: 'PN 950' })) }, { feedId: h.feedId });
    const collected = await aFeedOf('Tienda recopilada', { sourceType: 'collected_file' });
    await importText({ [collected.feedId]: csv(row('a-1', A.title, '', { part: 'PN 950' })) }, { feedId: collected.feedId });
    const b = await aFeedOf('Tienda Beta');
    await mapFeed(b.feedId);
    await importText(
      { [b.feedId]: csv(row('b-1', B.title, B.description, { part: 'PN 950' }), row('b-2', 'Filtro vecino', 'Vecino', { part: 'PN 951', price: '30.00' })) },
      { feedId: b.feedId },
    );
    const ids = await offerIds();
    const [product] = await getDb().select({ id: offers.productId }).from(offers).where(eq(offers.id, ids['h-1']));
    const slug = await slugOf(product.id);
    const w: World = {
      slug,
      productId: product.id,
      categorySlug: category.slug,
      neighbourSlug: '',
      feeds: { h, a: collected, b },
      offer: (externalId) => ids[externalId],
    };
    w.neighbourSlug = await neighbourOf(w);
    // The collected row joined the unmarked product (US-12.2 AC 29), stored before B's.
    expect(ids['a-1']).toBeLessThan(ids['b-1']);
    expect((await allOffers()).find((offer) => offer.id === ids['a-1'])?.productId).toBe(product.id);
    await setFeedApproval(h.feedId, false);
    return w;
  }

  it.each(['on', 'off'] as const)('(e) flag %s: B\'s text everywhere, the collected offer\'s marker nowhere (AC 18)', async (mode) => {
    const w = await walled();
    stubLocalFlag(mode);
    await expectShows(w, B, A);
  });

  it('(e) the same text with the flag on and off (AC 18)', async () => {
    const w = await walled();
    stubLocalFlag('on');
    const on = await readers(w, B.marker);
    stubLocalFlag('off');
    const off = await readers(w, B.marker);
    expect(on.page).toEqual(off.page);
    expect(on.page).toEqual({ title: B.title, description: B.description });
  });

  it('an unmarked product whose only listed offers are collected is not public with the flag on, and the admin reads product_no_text (AC 20)', async () => {
    const w = await walled();
    await setOfferHidden(w.offer('b-1'), true);
    stubLocalFlag('on');

    const seen = await readers(w, A.marker);
    expect(seen).toMatchObject({ page: null, jsonLd: null, priceCard: null, nameCard: null, search: null, similar: null });
    expect(shownText(seen)).not.toContain(A.marker.toLowerCase());
    expect(await sitemapProducts()).not.toContain(w.slug);
    expect((await callGo(w.offer('a-1'))).status).toBe(404);
    expect(await readProductForAdmin(w.productId)).toMatchObject({ publicNow: false, reason: 'product_no_text' });
  });
});

describe('a product with no text offer is on no public surface (AC 6)', () => {
  it('its page, category rows, search, similar rows, sitemap and /go all leave it out, while a control with text stays', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const category = await insertCategory({ slug: 'cat-muda' });
    const noText = await insertProduct({ slug: 'sin-texto', title: 'Filtro Garceta mudo', brand: 'Marca Muda', brandNormalised: 'MARCA MUDA', categoryId: category.id });
    const silent = await insertOffer({ productId: noText.id, feedId, title: null });
    const control = await insertProduct({ slug: 'con-texto', title: 'Filtro Garceta control', brand: 'Marca Muda', brandNormalised: 'MARCA MUDA', categoryId: category.id });
    const spoken = await insertOffer({ productId: control.id, feedId });

    expect(await getPublicProductBySlug('sin-texto')).toBeNull();
    expect(await getPublicProductBySlug('con-texto')).not.toBeNull();
    for (const sort of ['price-asc', 'name'] as const) {
      const listed = await getPublicCategoryPage('cat-muda', 1, null, sort);
      expect(listed?.products.map((card) => card.slug), sort).toEqual(['con-texto']);
      expect(listed?.productCount, sort).toBe(1);
    }
    const search = await getPublicSearchPage(parseSearchTerm('Garceta'), 1);
    expect(search?.state === 'results' ? search.products.map((card) => card.slug) : []).toEqual(['con-texto']);
    expect((await getSimilarProducts('con-texto')).map((similar) => similar.slug)).toEqual([]);
    expect(await sitemapProducts()).toEqual(['con-texto']);
    expect((await callGo(silent)).status).toBe(404);
    expect(await allClicks()).toHaveLength(0);
    expect((await callGo(spoken)).status).toBe(302);
  });
});

describe('an offer stores its text while not listed, and the text shows only once it is (AC 24, R-7)', () => {
  type Condition = { name: string; set: (w: World) => Promise<unknown>; lift: (w: World) => Promise<unknown> };
  const CONDITIONS: Condition[] = [
    { name: 'its shop unapproved', set: (w) => setShopApproval(w.feeds.c.shopId, false), lift: (w) => setShopApproval(w.feeds.c.shopId, true) },
    { name: 'its feed unapproved', set: (w) => setFeedApproval(w.feeds.c.feedId, false), lift: (w) => setFeedApproval(w.feeds.c.feedId, true) },
    { name: 'it is hidden', set: (w) => setOfferHidden(w.offer('c-1'), true), lift: (w) => setOfferHidden(w.offer('c-1'), false) },
    {
      // The importer has no writer of the review state, so it is set by hand (testing pack).
      name: 'it is in review',
      set: (w) => getDb().update(offers).set({ inReview: true }).where(eq(offers.id, w.offer('c-1'))),
      lift: (w) => getDb().update(offers).set({ inReview: false }).where(eq(offers.id, w.offer('c-1'))),
    },
  ];

  it.each(CONDITIONS)('$name: before, B supplies the text and C\'s marker is nowhere; after, C supplies it', async ({ set, lift }) => {
    // A creates, C joins, then B joins: C is stored before B, so it supplies the text whenever it is listed.
    const w = await world([
      { key: 'c', text: C },
      { key: 'b', text: B },
    ]);
    w.neighbourSlug = await neighbourOf(w);
    await setFeedApproval(w.feeds.a.feedId, false);
    await set(w);
    expect((await allOffers()).find((offer) => offer.id === w.offer('c-1'))).toMatchObject({ title: C.title, description: C.description });

    await expectShows(w, B, C);
    await lift(w);
    await expectShows(w, C, B);
  });

  it('a collected offer that joined an unmarked product stores its text and shows it with the flag off and on: never', async () => {
    const w = await world([
      { key: 'c', text: { title: C.title, description: '' }, collected: true },
      { key: 'b', text: B },
    ]);
    w.neighbourSlug = await neighbourOf(w);
    await setFeedApproval(w.feeds.a.feedId, false);
    expect((await allOffers()).find((offer) => offer.id === w.offer('c-1'))?.title).toBe(C.title);
    for (const mode of ['off', 'on'] as const) {
      stubLocalFlag(mode);
      await expectShows(w, B, C);
    }
  });
});

describe('a collected product shows the text of its own collected offers, with the flag on only (AC 19)', () => {
  it('the title of its collected offer, no description, and nothing with the flag off', async () => {
    const { feedId } = await insertCollectedFeed();
    const marked = await insertProduct({ slug: 'recopilado', title: 'Titulo guardado', description: 'Descripcion guardada', isCollected: true });
    await insertOffer({ productId: marked.id, feedId, title: 'Filtro Becada recopilado', description: null });

    stubLocalFlag('on');
    expect(await getPublicProductBySlug('recopilado')).toMatchObject({ title: 'Filtro Becada recopilado', description: null });
    stubLocalFlag('off');
    expect(await getPublicProductBySlug('recopilado')).toBeNull();
  });
});

describe('across the 0012 backfill, before the first import (AC 28)', () => {
  const backfill = readFileSync(path.resolve(process.cwd(), 'src/db/migrations/0012_offer_text.sql'), 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => /^(--[^\n]*\n\s*)*update\b/i.test(statement));

  it('a confirmed creating offer shows the stored text again; an undecidable product with no other text offer is not public', async () => {
    expect(backfill).toHaveLength(1);
    const T0 = new Date('2026-10-01T10:00:00.123Z');
    const T1 = new Date('2026-10-02T11:00:00.654Z');
    const feedId = await insertFeed((await insertShop()).id);
    const confirmed = await insertProduct({ slug: 'confirmado', title: 'Titulo guardado', description: 'Descripcion guardada', createdAt: T0 });
    await insertOffer({ productId: confirmed.id, feedId, title: null, createdAt: T0 });
    const undecidable = await insertProduct({ slug: 'indecidible', title: 'Titulo indecidible', createdAt: T0 });
    await insertOffer({ productId: undecidable.id, feedId, title: null, createdAt: T1 });
    // Before the backfill (the columns added, nothing filled): neither has a text offer.
    expect(await getPublicProductBySlug('confirmado')).toBeNull();

    await getDb().execute(sql.raw(backfill[0]));

    expect(await getPublicProductBySlug('confirmado')).toMatchObject({ title: 'Titulo guardado', description: 'Descripcion guardada' });
    expect(await getPublicProductBySlug('indecidible')).toBeNull();
    expect(await readProductForAdmin(undecidable.id)).toMatchObject({ reason: 'product_no_text' });
  });
});
