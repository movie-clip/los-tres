import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it, vi } from 'vitest';

import { SHOPS_FIGURE_MIN, toHomeFigures } from '@/server/catalogue/home-catalogue';

import messages from '../../messages/es-ES.json';

// The two reads behind the home reach the database; this file tests only the pure function and the
// two figures messages, so the modules that would open a pool are mocked (what the reads return is
// tests/integration/home-catalogue.test.ts).
vi.mock('@/server/catalogue/category-tree', () => ({ getPublicCategoryTree: vi.fn() }));
vi.mock('@/server/catalogue/shop-count', () => ({ countPublicShops: vi.fn() }));

// S17.4 ACs 21, 26, 27, 31 (the figures sentence in each state) and the contract of
// `toHomeFigures` (06-design § Contract). The sentence is the real es-ES message rendered by the
// real message formatter, the way the page renders it (`t.rich`, `<b>` as `strong`).

type Translate = {
  (key: string, values?: Record<string, unknown>): string;
  rich: (key: string, values: Record<string, unknown>) => ReactNode;
};

const t = createTranslator({
  locale: 'es-ES',
  messages,
  namespace: 'Home',
} as Parameters<typeof createTranslator>[0]) as unknown as Translate;

const bold = (chunks: ReactNode) => createElement('strong', null, chunks);

/** The figures sentence as the page draws it, as markup. */
function sentence(key: 'figuresBoth' | 'figuresProducts', values: { products: number; shops?: number }): string {
  return renderToStaticMarkup(createElement(Fragment, null, t.rich(key, { ...values, b: bold })));
}

const textOf = (html: string): string => html.replace(/<[^>]+>/g, '');
const boldOf = (html: string): string[] => [...html.matchAll(/<strong>([^<]*)<\/strong>/g)].map(([, text]) => text);

/** Groups as the tree reader gives them, reduced to what the figure reads. */
const groups = (...counts: number[]) => counts.map((productCount) => ({ productCount }));

describe('toHomeFigures (S18.3 05-design § Contract "Home figure")', () => {
  it('is null without a group, whatever the shop count says', () => {
    expect(toHomeFigures([], 0)).toBeNull();
    expect(toHomeFigures([], 7)).toBeNull();
  });

  it.each([0, 1])('keeps the products and hides the shops figure for %i shop(s) (S17.4 AC 26, 27)', (shops) => {
    expect(toHomeFigures(groups(12), shops)).toEqual({ products: 12, shops: null });
  });

  it('gives the shops figure from the threshold up', () => {
    expect(toHomeFigures(groups(12), SHOPS_FIGURE_MIN)).toEqual({ products: 12, shops: SHOPS_FIGURE_MIN });
    expect(toHomeFigures(groups(12), SHOPS_FIGURE_MIN + 5)).toEqual({ products: 12, shops: SHOPS_FIGURE_MIN + 5 });
  });

  it('carries the one group count as given, one product included', () => {
    expect(toHomeFigures(groups(1), 3)).toEqual({ products: 1, shops: 3 });
  });

  it('sums every group, not the first one only (S18.3 AC 19, 20)', () => {
    expect(toHomeFigures(groups(12, 3), 2)).toEqual({ products: 15, shops: 2 });
    expect(toHomeFigures(groups(1, 1, 1), 0)).toEqual({ products: 3, shops: null });
    expect(toHomeFigures(groups(2, 40, 7), 5)).toEqual({ products: 49, shops: 5 });
  });

  it('keeps the shops threshold whatever the number of groups', () => {
    expect(toHomeFigures(groups(4, 6), 1)).toEqual({ products: 10, shops: null });
    expect(toHomeFigures(groups(4, 6), SHOPS_FIGURE_MIN)).toEqual({ products: 10, shops: SHOPS_FIGURE_MIN });
  });

  it('pins the threshold of the shops figure at two shops (D-2)', () => {
    expect(SHOPS_FIGURE_MIN).toBe(2);
  });
});

describe('the figures sentence (ACs 21, 26, 27, 31)', () => {
  it('with two or more shops reads "N productos de M tiendas", N and M in bold, as one phrase (AC 21)', () => {
    const html = sentence('figuresBoth', { products: 50, shops: 4 });
    expect(textOf(html)).toBe('50 productos de 4 tiendas');
    expect(boldOf(html)).toEqual(['50', '4']);
    // One sentence in one text flow: no cell, no list, no paragraph of its own.
    expect(html).not.toMatch(/<(p|ul|li|div|span|table)\b/);
  });

  it('with fewer than two shops reads "N productos" and names no shop (AC 26)', () => {
    const html = sentence('figuresProducts', { products: 50 });
    expect(textOf(html)).toBe('50 productos');
    expect(boldOf(html)).toEqual(['50']);
    expect(textOf(html)).not.toMatch(/tienda/i);
  });

  it('takes the singular noun for one product, in both messages (AC 27)', () => {
    expect(textOf(sentence('figuresProducts', { products: 1 }))).toBe('1 producto');
    expect(textOf(sentence('figuresBoth', { products: 1, shops: 2 }))).toBe('1 producto de 2 tiendas');
  });

  it('takes the plural noun for two products and for a large number', () => {
    expect(textOf(sentence('figuresProducts', { products: 2 }))).toBe('2 productos');
    expect(textOf(sentence('figuresProducts', { products: 12345 }))).toBe('12.345 productos');
  });

  it('never writes the shops count as a singular or an empty figure', () => {
    // The page chooses the message by `figures.shops === null`; the "both" message is only ever
    // given two or more shops, and its shop noun is the plural.
    expect(textOf(sentence('figuresBoth', { products: 5, shops: SHOPS_FIGURE_MIN }))).toBe('5 productos de 2 tiendas');
  });

  it.each([1234, 12345, 1234567])(
    'formats %i as the site formats every other count, in the products and in the shops figure (AC 31)',
    (n) => {
      // `Home.productCount` is the count the tile and the "Ver todo el catálogo" link use.
      const siteFormat = t('productCount', { count: n }).replace(/ productos?$/, '');
      const html = sentence('figuresBoth', { products: n, shops: n });
      expect(boldOf(html)).toEqual([siteFormat, siteFormat]);
    },
  );

  it('formats a large figure with the Spanish grouping, not as a bare number (AC 31)', () => {
    const html = sentence('figuresBoth', { products: 1234567, shops: 12345 });
    expect(boldOf(html)).toEqual(['1.234.567', '12.345']);
  });
});
