import { isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import type { offers } from '@/db/schema';
import { BestPriceBar, type BestPriceBarProps } from '@/components/BestPriceBar';
import { BEST_LINE_ID } from '@/components/best-price-bar';
import { buildProductJsonLd } from '@/server/catalogue/product-jsonld';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { buildShopsView } from '@/server/catalogue/shop-lines';

import { insertFeed, insertOffer, insertProduct, insertShop } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { BACKSTOP_MODES, stubLocalFlag, type LocalFlagMode } from '../support/local-flag';
import { startRequest } from '../support/next-request';

// The product page's own request: `getCarContext` reads headers, the translator needs a request.
vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof createTranslator>[0]),
  };
});

vi.setConfig({ testTimeout: 30_000 });

// S19.13 (AC 52, guardrail 1): the shops block, the "Desde" fact, the spread, the note's age, the best line, the
// bar and the structured data are all made from the one public read, so an offer that is not public is in none
// of them. Each non-public offer below is the cheapest AND the oldest of its product: if one of them reached any
// of those figures, the lowest price, the spread, "Desde", the first best line or the oldest time would move.

const OLDEST = new Date('2026-10-05T08:30:00Z');
const FRESH = new Date('2026-10-10T09:00:00Z');
const STALE = new Date('2026-01-01T00:00:00Z');

/** Each way an offer is not public, with the shop name that would show if it leaked. */
const CAUSES = [
  { name: 'hidden', shop: 'Tienda Oculta', offer: { isHidden: true } },
  { name: 'removed', shop: 'Tienda Retirada', offer: { isRemoved: true } },
  { name: 'in review', shop: 'Tienda En Revision', offer: { inReview: true } },
  { name: 'from an unapproved feed', shop: 'Tienda Feed Sin Aprobar', feedApproved: false },
  { name: 'from an unapproved shop', shop: 'Tienda Sin Aprobar', shopApproved: false },
  { name: 'collected', shop: 'Tienda Coleccion', collected: true },
] as const satisfies readonly {
  name: string;
  shop: string;
  offer?: Partial<typeof offers.$inferInsert>;
  feedApproved?: boolean;
  shopApproved?: boolean;
  collected?: boolean;
}[];

const NON_PUBLIC_SHOPS: string[] = CAUSES.map((cause) => cause.shop);

type World = { visible: { shop: string; offerId: number }[]; nonPublic: Map<string, number> };

/** The cheapest, oldest offer of every cause, added to a product beside its visible ones. */
async function addNonPublicOffers(productId: number): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  for (const cause of CAUSES) {
    const shop = await insertShop({
      name: cause.shop,
      isApproved: 'shopApproved' in cause ? cause.shopApproved : undefined,
    });
    const feedId = await insertFeed(shop.id, {
      isApproved: 'feedApproved' in cause ? cause.feedApproved : undefined,
      sourceType: 'collected' in cause ? 'collected_file' : undefined,
    });
    ids.set(
      cause.shop,
      await insertOffer({
        productId,
        feedId,
        priceCents: 100,
        priceUpdatedAt: STALE,
        ...('offer' in cause ? cause.offer : {}),
      }),
    );
  }
  return ids;
}

async function visibleOffer(productId: number, shop: string, priceCents: number, updated: Date) {
  const feedId = await insertFeed((await insertShop({ name: shop })).id);
  return { shop, offerId: await insertOffer({ productId, feedId, priceCents, priceUpdatedAt: updated }) };
}

const DISTINCT = 'guarda-tiendas';
const EQUAL = 'guarda-iguales';
const worlds = new Map<string, World>();

beforeAll(async () => {
  await resetDatabase();
  // Two visible shops at two prices, the cheaper one the fresher.
  const distinct = await insertProduct({ slug: DISTINCT, title: 'Producto guarda tiendas' });
  worlds.set(DISTINCT, {
    visible: [
      await visibleOffer(distinct.id, 'Tienda Visible A', 2000, FRESH),
      await visibleOffer(distinct.id, 'Tienda Visible B', 3000, OLDEST),
    ],
    nonPublic: await addNonPublicOffers(distinct.id),
  });
  // Two visible shops at one price: no best line and no bar, unless a non-public cheaper line leaks one in.
  const equal = await insertProduct({ slug: EQUAL, title: 'Producto guarda iguales' });
  worlds.set(EQUAL, {
    visible: [
      await visibleOffer(equal.id, 'Tienda Igual A', 2500, OLDEST),
      await visibleOffer(equal.id, 'Tienda Igual B', 2500, FRESH),
    ],
    nonPublic: await addNonPublicOffers(equal.id),
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

async function read(slug: string) {
  const page = await getPublicProductBySlug(slug);
  if (page === null) throw new Error(`${slug} has no public page`);
  return { page, view: buildShopsView(page) };
}

/** The element props of every `type` element in the page's own tree. */
function propsOf<P>(node: unknown, type: unknown): P[] {
  if (Array.isArray(node)) return node.flatMap((child) => propsOf<P>(child, type));
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: unknown };
  return (node.type === type ? [props as P] : []).concat(propsOf<P>(props.children, type));
}

async function pageElement(slug: string): Promise<ReactElement> {
  startRequest();
  const { default: ProductPage } = await import('@/app/(public)/producto/[slug]/page');
  return ProductPage({ params: Promise.resolve({ slug }) });
}

describe('the shops view holds public offers only (AC 52, guardrail 1)', () => {
  it('is made of the two visible lines: the lowest, the spread, "Desde", the first best line and the oldest time are theirs', async () => {
    const { visible } = worlds.get(DISTINCT)!;
    const { page, view } = await read(DISTINCT);
    expect(view.lines.map((line) => [line.shopName, line.offerId, line.priceCents])).toEqual([
      ['Tienda Visible A', visible[0].offerId, 2000],
      ['Tienda Visible B', visible[1].offerId, 3000],
    ]);
    expect(view.lowestCents).toBe(2000);
    expect(view.spread).toEqual({ kind: 'amount', cents: 1000 });
    expect(view.from).toEqual({ priceCents: 2000, shopName: 'Tienda Visible A' });
    expect(view.firstBest?.offerId).toBe(visible[0].offerId);
    expect(view.oldestUpdatedAt).toEqual(OLDEST);
    expect(page.shopCount).toBe(2);
  });

  it.each(CAUSES.map((cause) => [cause.name, cause.shop]))(
    'an offer %s is in no line, no figure and no structured data',
    async (_name, shop) => {
      const { page, view } = await read(DISTINCT);
      expect(view.lines.map((line) => line.shopName)).not.toContain(shop);
      expect(view.from?.shopName).not.toBe(shop);
      expect(view.firstBest?.shopName).not.toBe(shop);
      expect(JSON.stringify({ page, view })).not.toContain(shop);
      expect(view.oldestUpdatedAt.getTime()).toBeGreaterThan(STALE.getTime());
      const json = buildProductJsonLd(page);
      expect(json?.offers).toMatchObject({ lowPrice: '20.00', highPrice: '30.00', offerCount: 2 });
      expect(JSON.stringify(json)).not.toContain(shop);
    },
  );

  it.each(['off', ...BACKSTOP_MODES] as LocalFlagMode[])(
    'flag mode %s: the collected offer stays out of every figure of the view',
    async (mode) => {
      stubLocalFlag(mode);
      const { view } = await read(DISTINCT);
      expect(view.lines.map((line) => line.shopName)).toEqual(['Tienda Visible A', 'Tienda Visible B']);
      expect(view.lowestCents).toBe(2000);
      expect(view.spread).toEqual({ kind: 'amount', cents: 1000 });
      expect(view.oldestUpdatedAt).toEqual(OLDEST);
    },
  );

  it('non-vacuity: with the flag on beside a loopback origin the collected offer is a line, so the cases above are its absence', async () => {
    stubLocalFlag('on');
    const { view } = await read(DISTINCT);
    expect(view.lines.map((line) => line.shopName)).toContain('Tienda Coleccion');
    expect(view.lowestCents).toBe(100);
    expect(view.lines.map((line) => line.shopName)).not.toContain('Tienda Oculta');
    expect(view.lines.map((line) => line.shopName)).not.toContain('Tienda Sin Aprobar');
  });

  it('two visible shops at one price are the same-price case, with no best line, however cheap the hidden ones are', async () => {
    const { view } = await read(EQUAL);
    expect(view.lines.map((line) => line.shopName)).toEqual(['Tienda Igual A', 'Tienda Igual B']);
    expect(view.spread).toEqual({ kind: 'same' });
    expect(view.firstBest).toBeNull();
    expect(view.lines.every((line) => line.emphasis === 'lowest')).toBe(true);
    expect(view.oldestUpdatedAt).toEqual(OLDEST);
  });
});

describe('the rendered page and its bar hold public offers only (AC 52)', () => {
  it('hands the bar the first visible best line: its shop, its price and its own /go address', async () => {
    const { visible } = worlds.get(DISTINCT)!;
    const element = await pageElement(DISTINCT);
    expect(propsOf<BestPriceBarProps>(element, BestPriceBar)).toEqual([
      {
        caption: 'Mejor precio · Tienda Visible A',
        price: '20,00 €',
        link: { href: `/go/${visible[0].offerId}`, accessibleName: 'Ir a Tienda Visible A', label: 'Ir a Tienda Visible A' },
      },
    ]);
    const html = renderToStaticMarkup(element);
    expect(html.match(new RegExp(String.raw`\sid="${BEST_LINE_ID}"`, 'g'))).toHaveLength(1);
  });

  it.each(['distinct', 'equal'] as const)('draws no non-public shop and no non-public /go address (%s prices)', async (kind) => {
    const slug = kind === 'distinct' ? DISTINCT : EQUAL;
    const world = worlds.get(slug)!;
    const html = renderToStaticMarkup(await pageElement(slug));
    for (const shop of NON_PUBLIC_SHOPS) expect(html, shop).not.toContain(shop);
    for (const [shop, offerId] of world.nonPublic) expect(html, shop).not.toContain(`/go/${offerId}"`);
    for (const { offerId } of world.visible) expect(html).toContain(`href="/go/${offerId}"`);
  });

  it('draws no bar and no best line id when the visible prices are equal, whatever a non-public line costs', async () => {
    const element = await pageElement(EQUAL);
    expect(propsOf<BestPriceBarProps>(element, BestPriceBar)).toEqual([]);
    expect(renderToStaticMarkup(element)).not.toContain(`id="${BEST_LINE_ID}"`);
  });
});
