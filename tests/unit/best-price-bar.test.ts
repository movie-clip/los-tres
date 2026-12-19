import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { BestPriceBar, BestPriceBarSpacer, BestPriceBarView, type BestPriceBarProps } from '@/components/BestPriceBar';
import { BEST_LINE_ID, isBarShown, watchBestLine } from '@/components/best-price-bar';
import type { PublicProductPage } from '@/server/catalogue/product-page';

const { productHolder } = vi.hoisted(() => ({ productHolder: { current: null as unknown } }));

// The real product page over mocked readers (the product-page-attributes.test.ts set): no database.
vi.mock('next-intl/server', async () => {
  const { createTranslator: create } = await import('use-intl/core');
  const real = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: 'Product') => create({ locale: 'es-ES', messages: real, namespace }),
  };
});
vi.mock('@/server/car/context', async () => {
  const state = await import('@/server/car/state');
  return {
    getCarContext: async () => ({ state: 'none', path: null }),
    openedWithCoche: state.openedWithCoche,
    selectedSlug: state.selectedSlug,
  };
});
vi.mock('@/server/catalogue/product-fit', () => ({
  getProductFit: async () => ({ banner: null, vehicles: [] }),
}));
vi.mock('@/server/catalogue/product-page', () => ({
  getPublicProductBySlug: async () => productHolder.current,
}));
vi.mock('@/server/catalogue/similar-products', () => ({
  getSimilarProducts: async () => [],
}));

// S19.13 T19.13.3 (ACs 36 to 44, 49, 50): the phone's best-price bar. The rule that shows it is pure: the bar is
// shown only once the first best line has gone above the window, never while it is in view or still below it.
// The watcher wires that rule to an IntersectionObserver passed in, so a fake observer proves it with no DOM.

type Entry = { isIntersecting: boolean; boundingClientRect: { bottom: number } };

const entry = (isIntersecting: boolean, bottom: number): Entry => ({ isIntersecting, boundingClientRect: { bottom } });

describe('isBarShown (AC 36)', () => {
  it('shows the bar once the line has gone above the window', () => {
    expect(isBarShown(entry(false, -40))).toBe(true);
    expect(isBarShown(entry(false, 0))).toBe(true);
  });

  it('hides the bar while the line is in view, even partly', () => {
    expect(isBarShown(entry(true, 300))).toBe(false);
    expect(isBarShown(entry(true, 1))).toBe(false);
  });

  it('hides the bar while the line is still below the window', () => {
    expect(isBarShown(entry(false, 1200))).toBe(false);
    expect(isBarShown(entry(false, 1))).toBe(false);
  });
});

/** A fake IntersectionObserver: records what it was asked and lets the test deliver entries. */
function fakeObserver() {
  const made: {
    callback: (entries: Entry[]) => void;
    options: IntersectionObserverInit | undefined;
    observed: Element[];
    disconnected: number;
  }[] = [];
  class Fake {
    constructor(callback: (entries: Entry[]) => void, options?: IntersectionObserverInit) {
      made.push({ callback, options, observed: [], disconnected: 0 });
    }
    observe(target: Element) {
      made[made.length - 1].observed.push(target);
    }
    disconnect() {
      made[made.length - 1].disconnected += 1;
    }
    unobserve() {}
    takeRecords() {
      return [];
    }
  }
  return { Observer: Fake as unknown as typeof IntersectionObserver, made };
}

describe('watchBestLine (AC 36, 41)', () => {
  const line = { id: BEST_LINE_ID } as unknown as Element;

  it('observes the one line with threshold 0', () => {
    const { Observer, made } = fakeObserver();
    watchBestLine(line, () => {}, Observer);
    expect(made).toHaveLength(1);
    expect(made[0].observed).toEqual([line]);
    expect(made[0].options?.threshold).toBe(0);
  });

  it('reports the rule of the last entry of each delivery', () => {
    const { Observer, made } = fakeObserver();
    const seen: boolean[] = [];
    watchBestLine(line, (shown) => seen.push(shown), Observer);
    made[0].callback([entry(true, 400)]);
    made[0].callback([entry(false, -10)]);
    made[0].callback([entry(false, -10), entry(true, 20)]);
    made[0].callback([entry(true, 20), entry(false, 900)]);
    expect(seen).toEqual([false, true, false, false]);
  });

  it('reports nothing for an empty delivery', () => {
    const { Observer, made } = fakeObserver();
    const seen: boolean[] = [];
    watchBestLine(line, (shown) => seen.push(shown), Observer);
    made[0].callback([]);
    expect(seen).toEqual([]);
  });

  it('returns the disconnect of its observer', () => {
    const { Observer, made } = fakeObserver();
    const stop = watchBestLine(line, () => {}, Observer);
    expect(made[0].disconnected).toBe(0);
    stop();
    expect(made[0].disconnected).toBe(1);
  });

  it('names the first best line by one fixed id', () => {
    expect(BEST_LINE_ID).toBe('mejor-precio');
  });
});

const BAR: BestPriceBarProps = {
  caption: 'Mejor precio · Tienda Uno',
  price: '11,49\u00a0€',
  link: { href: '/go/7', accessibleName: 'Ir a Tienda Uno', label: 'Ir a Tienda Uno' },
};

/** The bar's one anchor, by its test id. */
const anchorOf = (html: string) => /<a\b[^>]*data-testid="best-price-bar-go"[^>]*>/.exec(html)?.[0] ?? '';
const rootOf = (html: string) => /^<div\b[^>]*>/.exec(html)?.[0] ?? '';

describe('BestPriceBar (AC 37, 40, 41, 43, 49, 50)', () => {
  it('renders nothing on the server: no bar, no spacer, nothing in the tab order (AC 40)', () => {
    expect(renderToStaticMarkup(createElement(BestPriceBar, BAR))).toBe('');
  });

  it('is the island: a client file whose view takes no hook', () => {
    const source = readFileSync('src/components/BestPriceBar.tsx', 'utf8');
    expect(source).toMatch(/^'use client';/);
    expect(source).not.toMatch(/next\/link/);
  });

  it('when hidden, is inert and says so, so its link cannot be reached or read (AC 41)', () => {
    const html = renderToStaticMarkup(createElement(BestPriceBarView, { ...BAR, shown: false }));
    const root = rootOf(html);
    expect(root).toContain('data-testid="best-price-bar"');
    expect(root).toContain('data-shown="false"');
    expect(root).toMatch(/\sinert=""/);
  });

  it('when shown, is not inert, is not announced and is no landmark (AC 43)', () => {
    const html = renderToStaticMarkup(createElement(BestPriceBarView, { ...BAR, shown: true }));
    const root = rootOf(html);
    expect(root).toContain('data-shown="true"');
    expect(root).not.toMatch(/\sinert/);
    expect(html).not.toMatch(/aria-live|role=|<(?:aside|nav|section|footer|header)\b|tabindex|autofocus/i);
  });

  // #719 fault on main: the spacer was drawn while the bar was hidden, a 100 px blank strip under the footer.
  it('draws the spacer only while the bar is shown, so nothing sits under the footer while it is hidden (AC 42)', () => {
    expect(renderToStaticMarkup(createElement(BestPriceBarSpacer, { shown: false }))).toBe('');
    const html = renderToStaticMarkup(createElement(BestPriceBarSpacer, { shown: true }));
    expect(html).toMatch(/^<div\b[^>]*aria-hidden="true"[^>]*><\/div>$/);
  });

  it('shows the caption, the price and the line anchor with the same attributes (AC 37, 49, 50)', () => {
    const html = renderToStaticMarkup(createElement(BestPriceBarView, { ...BAR, shown: true }));
    expect(html).toContain('Mejor precio · Tienda Uno');
    expect(html).toContain('11,49\u00a0€');
    const anchor = anchorOf(html);
    expect(anchor).toContain('href="/go/7"');
    expect(anchor).toContain('rel="sponsored nofollow"');
    expect(anchor).toContain('aria-label="Ir a Tienda Uno"');
    expect(anchor).not.toMatch(/target=|noreferrer|referrerpolicy/i);
    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(html).toContain('>Ir a Tienda Uno\u00a0</span>');
  });
});

const offer = (offerId: number, priceCents: number, isBestPrice: boolean) => ({
  offerId,
  shopName: `Tienda ${offerId}`,
  priceCents,
  priceUpdatedAt: new Date('2026-10-01T10:00:00Z'),
  isBestPrice,
});

const product = (offers: PublicProductPage['offers'], shopCount: number, savingCents: number | null): PublicProductPage => ({
  slug: 'filtro-prueba',
  title: 'Filtro de prueba',
  brand: 'MarcaF',
  partNumber: 'REF-1',
  ean: null,
  description: null,
  offers,
  categorySlug: 'filtro-de-aire',
  categoryTrail: [{ slug: 'filtro-de-aire', name: 'Filtro de aire' }],
  demoOnly: false,
  indexable: true,
  attributes: null,
  pricePerLitreCents: null,
  shopCount,
  savingCents,
});

async function pageElement(page: PublicProductPage): Promise<ReactElement> {
  productHolder.current = page;
  const { default: ProductPage } = await import('@/app/(public)/producto/[slug]/page');
  return ProductPage({ params: Promise.resolve({ slug: page.slug }) });
}

/** The props of every BestPriceBar element in the page's own tree (the island is a direct child of main). */
function barProps(node: ReactNode): BestPriceBarProps[] {
  if (Array.isArray(node)) return node.flatMap(barProps);
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode } & BestPriceBarProps;
  const own = node.type === BestPriceBar ? [props] : [];
  return own.concat(barProps(props.children));
}

/** The /go address inside the line that carries the best line id, and how many times the id appears. */
const idLine = (html: string) => ({
  count: html.match(new RegExp(String.raw`\sid="${BEST_LINE_ID}"`, 'g'))?.length ?? 0,
  href: new RegExp(String.raw`<div\b[^>]*\sid="${BEST_LINE_ID}"[\s\S]*?href="([^"]+)"`).exec(html)?.[1] ?? null,
});

describe('the product page hands the bar the first best line (AC 37, 38, 40)', () => {
  it('passes the island the first best line: its shop in the caption, its price and its very link', async () => {
    const element = await pageElement(product([offer(1, 1149, true), offer(2, 1299, false)], 2, 150));
    expect(barProps(element)).toEqual([
      {
        caption: 'Mejor precio · Tienda 1',
        price: '11,49\u00a0€',
        link: { href: '/go/1', accessibleName: 'Ir a Tienda 1', label: 'Ir a Tienda 1' },
      },
    ]);
    const html = renderToStaticMarkup(element);
    expect(idLine(html)).toEqual({ count: 1, href: '/go/1' });
    // Server output: the island draws nothing, so there is no bar and no spacer (AC 40).
    expect(html).not.toContain('best-price-bar');
  });

  it('names the first of several tied best lines, and puts the id on that line only', async () => {
    const element = await pageElement(
      product([offer(4, 1000, true), offer(5, 1000, true), offer(6, 1400, false)], 3, 400),
    );
    expect(barProps(element).map((props) => [props.caption, props.link.href])).toEqual([['Mejor precio · Tienda 4', '/go/4']]);
    expect(idLine(renderToStaticMarkup(element))).toEqual({ count: 1, href: '/go/4' });
  });

  it('draws no bar and sets no id with no best line: all prices equal', async () => {
    const element = await pageElement(product([offer(1, 1000, false), offer(2, 1000, false)], 2, 0));
    expect(barProps(element)).toEqual([]);
    expect(idLine(renderToStaticMarkup(element)).count).toBe(0);
  });

  it('draws no bar and sets no id with no best line: one shop', async () => {
    const element = await pageElement(product([offer(1, 1000, false)], 1, null));
    expect(barProps(element)).toEqual([]);
    expect(idLine(renderToStaticMarkup(element)).count).toBe(0);
  });
});
