import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import {
  buildSearchPanelAnswer,
  type SearchPanelCategory,
  type SearchPanelData,
} from '@/server/catalogue/search-panel';
import type { SearchPanelProduct } from '@/server/catalogue/search-page';

import messages from '../../messages/es-ES.json';
import { normaliseSpaces } from '../support/messages';

// S19.4 T8 (ACs 17, 32, 33, 45): the route builds every finished string of the panel on the server
// with the real message file, so the client draws text and never a plural, a grouped number or a price.

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Home' });

const category = (o: Partial<SearchPanelCategory> = {}): SearchPanelCategory => ({
  slug: 'filtros-de-aceite',
  name: 'Filtros de aceite',
  productCount: 1,
  lowestPriceCents: 1250,
  ...o,
});

const product = (o: Partial<SearchPanelProduct> = {}): SearchPanelProduct => ({
  slug: 'filtro-bosch-1',
  title: 'Filtro de aceite Bosch',
  categorySlug: 'filtros-de-aceite',
  shopCount: 1,
  bestShopName: 'Tienda Sol',
  lowestPriceCents: 899,
  ...o,
});

const data = (o: Partial<SearchPanelData> = {}): SearchPanelData => ({ categories: [], products: [], ...o });

describe('buildSearchPanelAnswer (S19.4 T8)', () => {
  it('answers an empty term with empty lists and an empty summary', () => {
    expect(buildSearchPanelAnswer(t, '', data())).toEqual({ term: '', summary: '', categories: [], products: [] });
  });

  it('writes the no-match sentence with the cleaned term when both lists are empty (AC 17)', () => {
    const answer = buildSearchPanelAnswer(t, 'castrol 5w', data());
    expect(answer.summary).toBe('Nada para “castrol 5w”. Prueba con una marca o una viscosidad.');
    expect(answer.categories).toEqual([]);
    expect(answer.products).toEqual([]);
    expect(answer.term).toBe('castrol 5w');
  });

  it('counts the rows drawn, categories and products together (AC 45)', () => {
    expect(buildSearchPanelAnswer(t, 'aceite', data({ products: [product()] })).summary).toBe('1 resultado');
    expect(buildSearchPanelAnswer(t, 'aceite', data({ categories: [category()] })).summary).toBe('1 resultado');
    const eight = data({
      categories: [category({ slug: 'a' }), category({ slug: 'b' }), category({ slug: 'c' })],
      products: [1, 2, 3, 4, 5].map((n) => product({ slug: `p-${n}` })),
    });
    expect(buildSearchPanelAnswer(t, 'aceite', eight).summary).toBe('8 resultados');
  });

  it('writes a product meta line with one shop and with several (AC 32, Q-12)', () => {
    const one = buildSearchPanelAnswer(t, 'filtro', data({ products: [product({ shopCount: 1 })] }));
    expect(one.products[0].metaText).toBe('1 tienda · Tienda Sol');
    const three = buildSearchPanelAnswer(t, 'filtro', data({ products: [product({ shopCount: 3 })] }));
    expect(three.products[0].metaText).toBe('3 tiendas · mejor en Tienda Sol');
  });

  it('writes a category count with the es-ES grouping always (AC 33)', () => {
    const answer = buildSearchPanelAnswer(
      t,
      'aceite',
      data({
        categories: [
          category({ slug: 'uno', productCount: 1 }),
          category({ slug: 'mil', productCount: 1234 }),
          category({ slug: 'doce-mil', productCount: 12345 }),
        ],
      }),
    );
    expect(answer.categories.map((row) => row.countText)).toEqual(['1 producto', '1.234 productos', '12.345 productos']);
  });

  it('carries the addresses, the drawing keys, the integer cents and the price text of each row', () => {
    const answer = buildSearchPanelAnswer(
      t,
      'aceite',
      data({ categories: [category()], products: [product({ lowestPriceCents: 123450 })] }),
    );
    expect(answer.categories).toEqual([
      {
        path: '/categoria/filtros-de-aceite',
        slug: 'filtros-de-aceite',
        name: 'Filtros de aceite',
        productCount: 1,
        countText: '1 producto',
        lowestPriceCents: 1250,
        priceText: expect.any(String),
      },
    ]);
    expect(normaliseSpaces(answer.categories[0].priceText)).toBe('12,50 €');
    expect(answer.products).toEqual([
      {
        path: '/producto/filtro-bosch-1',
        title: 'Filtro de aceite Bosch',
        categorySlug: 'filtros-de-aceite',
        shopCount: 1,
        bestShopName: 'Tienda Sol',
        metaText: '1 tienda · Tienda Sol',
        lowestPriceCents: 123450,
        priceText: expect.any(String),
      },
    ]);
    expect(normaliseSpaces(answer.products[0].priceText)).toBe('1.234,50 €');
  });
});
