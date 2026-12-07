import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/(public)/api/buscar/route';
import { closeDb, getDb } from '@/db/client';
import { products } from '@/db/schema';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { getPublicCategoryTree } from '@/server/catalogue/category-tree';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import type { SearchPanelAnswer } from '@/server/catalogue/search-panel';
import { parseSearchTerm } from '@/server/catalogue/search-query';
import { normalizePartNumber } from '@/server/matching';

import { insertOilProduct } from '../support/attributes';
import {
  insertCategory,
  insertCollectedFeed,
  insertFeed,
  insertListedProduct,
  insertOffer,
  insertProduct,
  insertShop,
} from '../support/catalogue';
import { idOf } from '../support/category-tree';
import { resetDatabase } from '../support/db';
import { stubLocalFlag } from '../support/local-flag';
import { unusedPort } from '../support/net';

// S19.4 T1 to T6 (ACs 2 to 16, 51, 52, 55, 56): GET /api/buscar, called directly with a Request,
// against a real database with invented rows. The route answers the home panel: the products are
// /buscar's first five, the categories match by the title's word rules, and every row, count, price
// and shop name stays inside the public set. Nothing about the request is stored or logged.

vi.setConfig({ testTimeout: 30_000 });

// The route builds its strings with next-intl; outside a Next request it is a real translator over
// the real message file. Both call forms (namespace, or { locale, namespace }) are accepted.
// `intl.failWith` makes the next calls throw that error, for the route's own failure path (CR-1).
const intl = vi.hoisted(() => ({ failWith: null as Error | null }));
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (options: string | { namespace: string }) => {
      if (intl.failWith !== null) throw intl.failWith;
      return createTranslator({
        locale: 'es-ES',
        messages: all,
        namespace: typeof options === 'string' ? options : options.namespace,
      } as never) as unknown;
    },
  };
});

beforeEach(resetDatabase);
afterEach(async () => {
  intl.failWith = null;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeDb();
});
afterAll(closeDb);

const ORIGIN = 'http://127.0.0.1:3000';

const call = (query: string, init?: RequestInit): Promise<Response> =>
  GET(new Request(`${ORIGIN}/api/buscar${query}`, init));

async function ask(raw: string, extra = ''): Promise<SearchPanelAnswer> {
  const response = await call(`?${new URLSearchParams({ q: raw })}${extra}`);
  expect(response.status).toBe(200);
  return (await response.json()) as SearchPanelAnswer;
}

const productPaths = (answer: SearchPanelAnswer) => answer.products.map((row) => row.path);
const categorySlugs = (answer: SearchPanelAnswer) => answer.categories.map((row) => row.slug);

/** The first five products /buscar lists for the same raw term, with no car, as panel paths. */
async function buscarFirstFive(raw: string): Promise<string[]> {
  const page = await getPublicSearchPage(parseSearchTerm(raw), 1, null);
  return page?.state === 'results' ? page.products.slice(0, 5).map((card) => `/producto/${card.slug}`) : [];
}

/** A public product in the category `categorySlug`, one visible offer per entry, each from its own named shop. */
async function productIn(
  categorySlug: string,
  o: { slug: string; title: string; offers: { shop?: string; price: number }[]; extra?: Partial<typeof products.$inferInsert> },
): Promise<{ id: number; slug: string }> {
  const product = await insertProduct({ slug: o.slug, title: o.title, categoryId: await idOf(categorySlug), ...o.extra });
  for (const offer of o.offers) {
    const shop = await insertShop({ name: offer.shop });
    await insertOffer({ productId: product.id, feedId: await insertFeed(shop.id), priceCents: offer.price });
  }
  return product;
}

const EMPTY: SearchPanelAnswer = { term: '', summary: '', categories: [], products: [] };

// ---------------------------------------------------------------------------
describe('odd terms (T4, ACs 15, 16)', () => {
  it('answers an absent, empty or control-only term with the empty answer, and reads no database', async () => {
    await insertListedProduct({ slug: 'filtro-a', title: 'Filtro A', prices: [1000] });
    const port = await unusedPort();
    await closeDb();
    vi.stubEnv('DATABASE_URL', `postgres://nobody:pw@127.0.0.1:${port}/nothing`);

    for (const query of ['', '?q=', '?q=%20%20%20', '?q=%00%01%1F', '?coche=x']) {
      const response = await call(query);
      expect(response.status, query).toBe(200);
      expect(await response.json(), query).toEqual(EMPTY);
    }
  });

  it('cuts a 150-character term as /buscar does and answers for the cut term', async () => {
    await insertListedProduct({ slug: 'aceite-largo', title: 'Aceite largo', prices: [1000] });
    const raw = `aceite ${'z'.repeat(143)}`;
    const cut = parseSearchTerm(raw);
    expect(Array.from(cut)).toHaveLength(100);

    const answer = await ask(raw);
    expect(answer.term).toBe(cut);
    expect(answer).toEqual(await ask(cut));
    expect(answer.summary).toBe(`Nada para “${cut}”. Prueba con una marca o una viscosidad.`);
  });

  it('takes the first q when the parameter repeats', async () => {
    await insertListedProduct({ slug: 'aceite-uno', title: 'Aceite uno', prices: [1000] });
    const response = await call('?q=aceite&q=zzzz');
    expect(((await response.json()) as SearchPanelAnswer).term).toBe('aceite');
  });
});

// ---------------------------------------------------------------------------
describe('products agree with /buscar (T2, ACs 2, 3, 4)', () => {
  it('lists the first five products of /buscar page 1 for the term, in its order, with its prices and shop counts', async () => {
    const prices = [4200, 900, 1500, 2600, 700, 3100, 1200];
    for (const [i, price] of prices.entries()) {
      await insertListedProduct({ slug: `aceite-${i}`, title: `Aceite sintético ${i}`, prices: [price, price + 500] });
    }
    await insertListedProduct({ slug: 'aceite-oculto', title: 'Aceite oculto', prices: [100], isHidden: true });

    const answer = await ask('aceite');
    expect(productPaths(answer)).toEqual(await buscarFirstFive('aceite'));
    expect(productPaths(answer)).toEqual(
      ['aceite-4', 'aceite-1', 'aceite-6', 'aceite-2', 'aceite-3'].map((slug) => `/producto/${slug}`),
    );
    const page = await getPublicSearchPage('aceite', 1, null);
    const cards = page?.state === 'results' ? page.products.slice(0, 5) : [];
    expect(answer.products.map((row) => [row.title, row.lowestPriceCents, row.shopCount])).toEqual(
      cards.map((card) => [card.title, card.lowestPriceCents, card.shopCount]),
    );
    expect(answer.summary).toBe('5 resultados');
  });

  it('gives no product for a term /buscar finds nothing for', async () => {
    await insertListedProduct({ slug: 'aceite-a', title: 'Aceite A', prices: [1000] });
    expect(await getPublicSearchPage('aceite castrol', 1, null)).toEqual({ state: 'no-results', term: 'aceite castrol' });
    expect((await ask('aceite castrol')).products).toEqual([]);
  });

  it('finds a product by its exact EAN and by its exact part number, first, as /buscar does', async () => {
    const ean = '8410076472540';
    await insertListedProduct({ slug: 'filtro-ean', title: 'Filtro Mann', prices: [2000], extra: { eanNormalised: ean } });
    await insertListedProduct({
      slug: 'filtro-ref',
      title: 'Filtro Bosch',
      prices: [3000],
      extra: { partNumber: 'OC 1234', partNumberNormalised: normalizePartNumber('OC 1234') },
    });
    await insertListedProduct({ slug: 'filtro-oc', title: 'Filtro OC 1234 barato', prices: [100] });

    expect(productPaths(await ask(ean))).toEqual(['/producto/filtro-ean']);
    const byPart = await ask('OC1234');
    expect(productPaths(byPart)).toEqual(await buscarFirstFive('OC1234'));
    expect(productPaths(byPart)[0]).toBe('/producto/filtro-ref');
  });

  it('does not match a word that is only an attribute value, not in the title or the brand', async () => {
    await insertOilProduct({ slug: 'aceite-sin-codigo', viscosity: '5W-30', prices: [1500] });
    expect(await getPublicSearchPage('5w-30', 1, null)).toEqual({ state: 'no-results', term: '5w-30' });
    expect((await ask('5w-30')).products).toEqual([]);
  });

  it('answers the same rows with a car, an unknown car or none: the route reads q only (AC 40)', async () => {
    await insertListedProduct({ slug: 'aceite-a', title: 'Aceite A', prices: [1000] });
    const plain = await ask('aceite');
    expect(plain.products).toHaveLength(1);
    expect(await ask('aceite', `&coche=${VEHICLE_CATALOGUE[0].slug}`)).toEqual(plain);
    expect(await ask('aceite', '&coche=no-existe')).toEqual(plain);
  });
});

// ---------------------------------------------------------------------------
describe('categories, counts, prices and the best shop (T3, ACs 5 to 9, 12)', () => {
  it('matches every word of the name in any order, ignoring case and accents, and not with a missing word', async () => {
    await productIn('filtros-de-habitaculo', { slug: 'filtro-polen', title: 'Filtro de polen', offers: [{ price: 1500 }] });
    expect(categorySlugs(await ask('HABITACULO filtros'))).toEqual(['filtros-de-habitaculo']);
    expect(categorySlugs(await ask('filtro habitáculo'))).toEqual(['filtros-de-habitaculo']);
    expect(categorySlugs(await ask('filtros habitaculo aire'))).toEqual([]);
    // Whole words only (Q-2, Q-3).
    expect(categorySlugs(await ask('habita'))).toEqual([]);
  });

  it('offers both levels in tree order, at most three, only with a public product, and counts a group\'s children', async () => {
    await productIn('aceite-de-motor', { slug: 'aceite-1', title: 'Lubricante sintético', offers: [{ price: 3000 }] });
    await productIn('filtros-de-aceite', { slug: 'filtro-1', title: 'Cartucho uno', offers: [{ price: 1200 }, { price: 900 }] });
    await productIn('filtros-de-aceite', { slug: 'filtro-2', title: 'Cartucho dos', offers: [{ price: 1100 }] });
    await productIn('filtros-de-aire', { slug: 'aire-1', title: 'Panel uno', offers: [{ price: 800 }] });
    await productIn('filtros-de-habitaculo', { slug: 'polen-1', title: 'Panel polen', offers: [{ price: 2500 }] });

    // "aceite" names a child of position 0 and one of position 1; the group's name lacks it.
    const aceite = await ask('aceite');
    expect(categorySlugs(aceite)).toEqual(['aceite-de-motor', 'filtros-de-aceite']);
    expect(aceite.categories.map((row) => [row.productCount, row.lowestPriceCents])).toEqual([
      [1, 3000],
      [2, 900],
    ]);
    expect(aceite.categories[1]).toMatchObject({ path: '/categoria/filtros-de-aceite', name: 'Filtros de aceite', countText: '2 productos' });

    // Four filter categories match "filtros"; combustible holds nothing, so the three offered are the others, in order.
    expect(categorySlugs(await ask('filtros'))).toEqual(['filtros-de-aceite', 'filtros-de-aire', 'filtros-de-habitaculo']);
    await productIn('filtros-de-combustible', { slug: 'gasoil-1', title: 'Cartucho gasoil', offers: [{ price: 1900 }] });
    expect(categorySlugs(await ask('filtros'))).toEqual(['filtros-de-aceite', 'filtros-de-aire', 'filtros-de-combustible']);

    // The group counts every product below it, as the home's department card does, and its lowest price is theirs.
    const group = await ask('mantenimiento coche');
    expect(categorySlugs(group)).toEqual(['mantenimiento-del-coche']);
    const tree = await getPublicCategoryTree();
    const root = tree.find((node) => node.slug === 'mantenimiento-del-coche');
    expect(group.categories[0].productCount).toBe(root?.productCount);
    expect(group.categories[0].productCount).toBe(6);
    expect(group.categories[0].lowestPriceCents).toBe(800);
  });

  it('never offers a third-level category, and counts its products in its parent', async () => {
    await insertCategory({
      slug: 'filtros-de-aceite-especiales',
      name: 'Filtros de aceite especiales',
      parentId: await idOf('filtros-de-aceite'),
    });
    await productIn('filtros-de-aceite-especiales', { slug: 'especial-1', title: 'Cartucho especial', offers: [{ price: 650 }] });
    const answer = await ask('filtros aceite');
    expect(categorySlugs(answer)).toEqual(['filtros-de-aceite']);
    expect(answer.categories[0]).toMatchObject({ productCount: 1, lowestPriceCents: 650 });
  });

  it('names the shop the product page lists first when shops tie at the lowest price, and counts shops not offers', async () => {
    await productIn('filtros-de-aire', {
      slug: 'empate',
      title: 'Panel empate',
      offers: [{ shop: 'Zeta Recambios', price: 1000 }, { shop: 'Alfa Recambios', price: 1000 }, { shop: 'Aaa Cara', price: 1400 }],
    });
    const page = await getPublicProductBySlug('empate');
    const [row] = (await ask('panel empate')).products;
    expect(row.bestShopName).toBe('Alfa Recambios');
    expect(row.bestShopName).toBe(page?.offers[0]?.shopName);
    expect(row).toMatchObject({ shopCount: 3, lowestPriceCents: 1000, metaText: '3 tiendas · mejor en Alfa Recambios' });
  });

  it('writes one shop without "mejor en", and counts two offers of one shop as one shop', async () => {
    const shop = await insertShop({ name: 'Tienda Única' });
    const product = await insertProduct({ slug: 'solo', title: 'Panel solo', categoryId: await idOf('filtros-de-aire') });
    await insertOffer({ productId: product.id, feedId: await insertFeed(shop.id), priceCents: 1300 });
    await insertOffer({ productId: product.id, feedId: await insertFeed(shop.id), priceCents: 1250 });
    const [row] = (await ask('panel solo')).products;
    expect(row).toMatchObject({
      path: '/producto/solo',
      categorySlug: 'filtros-de-aire',
      shopCount: 1,
      bestShopName: 'Tienda Única',
      metaText: '1 tienda · Tienda Única',
      lowestPriceCents: 1250,
    });
  });
});

// ---------------------------------------------------------------------------
describe('only the public set (T1, guardrails 1 and 2, ACs 10 to 13)', () => {
  /** A visible control product in filtros-de-aire: one shop, 2000 cents. */
  const control = () =>
    productIn('filtros-de-aire', { slug: 'repuesto-control', title: 'Repuesto control', offers: [{ shop: 'Tienda Control', price: 2000 }] });

  type Cause = 'hidden' | 'unmapped' | 'no offer' | 'feed' | 'shop' | 'offer hidden' | 'review' | 'removed';

  /** A product alone in filtros-de-habitaculo, made non-public by exactly one cause. */
  async function nonPublic(cause: Cause): Promise<void> {
    const product = await insertProduct({
      slug: 'repuesto-fuera',
      title: 'Repuesto habitaculo',
      categoryId: cause === 'unmapped' ? null : await idOf('filtros-de-habitaculo'),
      isHidden: cause === 'hidden',
    });
    if (cause === 'no offer') return;
    const shop = await insertShop({ name: 'Tienda Oculta', isApproved: cause !== 'shop' });
    const feedId = await insertFeed(shop.id, { isApproved: cause !== 'feed' });
    await insertOffer({
      productId: product.id,
      feedId,
      priceCents: 100,
      isHidden: cause === 'offer hidden',
      inReview: cause === 'review',
      isRemoved: cause === 'removed',
    });
  }

  it.each<Cause>(['hidden', 'unmapped', 'no offer', 'feed', 'shop', 'offer hidden', 'review', 'removed'])(
    'a product that is not public by "%s" is no row, and its category is not offered',
    async (cause) => {
      await control();
      await nonPublic(cause);
      const answer = await ask('repuesto');
      expect(productPaths(answer)).toEqual(['/producto/repuesto-control']);
      expect(productPaths(answer)).toEqual(await buscarFirstFive('repuesto'));
      expect(categorySlugs(await ask('filtros habitaculo'))).toEqual([]);
      // The group counts the control alone, at its price.
      expect((await ask('mantenimiento coche')).categories[0]).toMatchObject({ productCount: 1, lowestPriceCents: 2000 });
    },
  );

  type OfferCause = 'feed' | 'shop' | 'offer hidden' | 'review' | 'removed';

  it.each<OfferCause>(['feed', 'shop', 'offer hidden', 'review', 'removed'])(
    'a cheaper offer that is not visible by "%s" sets no price, shop count or best shop, of the product or its category',
    async (cause) => {
      const product = await control();
      const shop = await insertShop({ name: 'Aaa Oculta', isApproved: cause !== 'shop' });
      await insertOffer({
        productId: product.id,
        feedId: await insertFeed(shop.id, { isApproved: cause !== 'feed' }),
        priceCents: 100,
        isHidden: cause === 'offer hidden',
        inReview: cause === 'review',
        isRemoved: cause === 'removed',
      });
      const answer = await ask('repuesto');
      expect(answer.products[0]).toMatchObject({ shopCount: 1, bestShopName: 'Tienda Control', lowestPriceCents: 2000 });
      expect((await ask('filtros aire')).categories[0]).toMatchObject({ productCount: 1, lowestPriceCents: 2000 });
    },
  );

  /** A marked product (collected feed, S12.2) alone in filtros-de-habitaculo. */
  async function collected(): Promise<void> {
    const { feedId } = await insertCollectedFeed();
    const product = await insertProduct({
      slug: 'repuesto-marcado',
      title: 'Repuesto marcado',
      categoryId: await idOf('filtros-de-habitaculo'),
      isCollected: true,
    });
    await insertOffer({ productId: product.id, feedId, priceCents: 300 });
  }

  it.each(['off', 'on-https'] as const)('keeps a collected product out of every row and count with the flag %s', async (mode) => {
    stubLocalFlag(mode);
    await control();
    await collected();
    expect(productPaths(await ask('repuesto'))).toEqual(['/producto/repuesto-control']);
    expect(categorySlugs(await ask('filtros habitaculo'))).toEqual([]);
    expect((await ask('mantenimiento coche')).categories[0]).toMatchObject({ productCount: 1, lowestPriceCents: 2000 });
  });

  it('counts a collected product like any other with the flag on at a loopback site', async () => {
    stubLocalFlag('on');
    await control();
    await collected();
    const answer = await ask('repuesto');
    expect(productPaths(answer)).toEqual(await buscarFirstFive('repuesto'));
    expect(productPaths(answer)).toEqual(['/producto/repuesto-marcado', '/producto/repuesto-control']);
    expect((await ask('filtros habitaculo')).categories[0]).toMatchObject({ productCount: 1, lowestPriceCents: 300 });
    expect((await ask('mantenimiento coche')).categories[0]).toMatchObject({ productCount: 2, lowestPriceCents: 300 });
  });
});

// ---------------------------------------------------------------------------
describe('no reuse and the response headers (T5, ACs 14, 55)', () => {
  const expectHeaders = (response: Response) => {
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(response.headers.get('set-cookie')).toBeNull();
  };

  it('reads the database on every request: a product hidden between two requests is gone from the second', async () => {
    const product = await insertListedProduct({ slug: 'aceite-a', title: 'Aceite A', prices: [1000] });
    expect(productPaths(await ask('aceite'))).toEqual(['/producto/aceite-a']);
    await getDb().update(products).set({ isHidden: true }).where(eq(products.id, product.id));
    expect(productPaths(await ask('aceite'))).toEqual([]);
  });

  it('sends no-store and noindex, nofollow on a match, an empty term and a failure, and no cookie', async () => {
    await insertListedProduct({ slug: 'aceite-a', title: 'Aceite A', prices: [1000] });
    const match = await call('?q=aceite');
    expect(match.status).toBe(200);
    expectHeaders(match);
    const empty = await call('');
    expect(empty.status).toBe(200);
    expectHeaders(empty);

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const port = await unusedPort();
    await closeDb();
    vi.stubEnv('DATABASE_URL', `postgres://nobody:pw@127.0.0.1:${port}/nothing`);
    const failed = await call('?q=aceite');
    expect(failed.status).toBe(503);
    expectHeaders(failed);
    expect(await failed.text()).toBe('');
  });

  it('answers its own failure, with both headers and no log of the term, when loading the messages throws (CR-1)', async () => {
    await insertListedProduct({ slug: 'filtro-marcador', title: 'Filtro Zorrozaurre', prices: [1000] });
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    intl.failWith = new Error('messages failed for Zorrozaurre');
    const response = await call('?q=Zorrozaurre');
    expect(response.status).toBe(503);
    expectHeaders(response);
    expect(await response.text()).toBe('');
    for (const spy of spies) {
      for (const args of spy.mock.calls) expect(JSON.stringify(args).toLowerCase()).not.toContain('zorrozaurre');
    }
  });
});

// ---------------------------------------------------------------------------
describe('privacy (T6, ACs 51, 52, 56)', () => {
  const MARKER = 'Zorrozaurre';

  const spyConsole = () =>
    (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );

  /** Row counts of every table of the public schema. */
  async function tableCounts(): Promise<Record<string, number>> {
    const db = getDb();
    const tables = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
    );
    const counts: Record<string, number> = {};
    for (const { table_name: name } of tables.rows) {
      const [row] = (await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from "${name}"`))).rows;
      counts[name] = Number(row.n);
    }
    return counts;
  }

  it('logs nothing, sets no cookie and writes no row on a match and on a no match, and reads no header', async () => {
    await insertListedProduct({ slug: 'filtro-marcador', title: `Filtro ${MARKER}`, prices: [1000] });
    const before = await tableCounts();
    const spies = spyConsole();

    const headers = { cookie: 'better-auth.session_token=x', 'x-car-slug': VEHICLE_CATALOGUE[0].slug, referer: `${ORIGIN}/?coche=x` };
    for (const raw of [MARKER, `${MARKER} inexistente`]) {
      const plain = await call(`?q=${encodeURIComponent(raw)}`);
      const withHeaders = await call(`?q=${encodeURIComponent(raw)}`, { headers });
      expect(plain.status).toBe(200);
      expect(plain.headers.get('set-cookie')).toBeNull();
      expect(withHeaders.headers.get('set-cookie')).toBeNull();
      expect(await withHeaders.json()).toEqual(await plain.json());
    }

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(await tableCounts()).toEqual(before);
  });

  it('on a failing database answers 503 and logs fixed-code lines only, never the term', async () => {
    await insertListedProduct({ slug: 'filtro-marcador', title: `Filtro ${MARKER}`, prices: [1000] });
    const db = getDb();
    // The term's own function is gone, so each read fails with a Drizzle error whose message holds the bound term.
    await db.execute(sql`alter function public.search_text_query(text) rename to search_text_query_off`);
    const spies = spyConsole();
    try {
      const response = await call(`?q=${encodeURIComponent(MARKER)}`);
      expect(response.status).toBe(503);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(await response.text()).toBe('');
    } finally {
      await db.execute(sql`alter function public.search_text_query_off(text) rename to search_text_query`);
    }

    const calls = spies.flatMap((spy) => spy.mock.calls);
    expect(calls.length).toBeGreaterThan(0);
    for (const args of calls) {
      expect(args).toHaveLength(1);
      expect(String(args[0])).toMatch(/^search( panel)?: failed \([A-Za-z0-9_]{1,32}\)$/);
      expect(JSON.stringify(args).toLowerCase()).not.toContain(MARKER.toLowerCase());
    }
  });
});
