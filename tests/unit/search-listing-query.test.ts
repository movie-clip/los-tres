import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SEARCH_SORT,
  parseSearchListingQuery,
  SEARCH_SORTS,
  searchPageArgs,
} from '@/server/catalogue/search-listing-query';

// S17.8 (ACs 1, 2, 4, 5, 6): what /buscar reads from its address. Shape only: whether a brand or a shop is a choice
// for the term is the loader's decision (search-choice.test.ts, search-filters.test.ts).

describe('parseSearchListingQuery (S17.8)', () => {
  it('reads an address with only a term as no choice, page 1 and the default sort', () => {
    expect(parseSearchListingQuery({ q: '  filtro  aceite ' })).toEqual({
      term: 'filtro aceite',
      page: 1,
      brand: null,
      sort: 'price-asc',
      shops: [],
    });
    expect(parseSearchListingQuery({})).toMatchObject({ term: '', page: 1 });
  });

  it('reads one brand; a repeated, empty, upper-case or malformed marca is absent (AC 1)', () => {
    expect(parseSearchListingQuery({ q: 'a', marca: 'mann-filter' }).brand).toBe('mann-filter');
    for (const marca of [['bosch', 'mahle'], ['bosch', 'bosch'], '', 'Bosch', 'bosch_1', '-bosch', ' bosch']) {
      expect(parseSearchListingQuery({ q: 'a', marca }).brand, JSON.stringify(marca)).toBeNull();
    }
  });

  it('reads tienda as a set: repeated once, any order the same, malformed dropped, at most 32 (AC 2)', () => {
    expect(parseSearchListingQuery({ q: 'a', tienda: 'norauto' }).shops).toEqual(['norauto']);
    expect(parseSearchListingQuery({ q: 'a', tienda: ['norauto', '!!', 'autodoc', 'norauto', ''] }).shops).toEqual(['autodoc', 'norauto']);
    const many = Array.from({ length: 40 }, (_, n) => `tienda-${String(n).padStart(2, '0')}`);
    const read = parseSearchListingQuery({ q: 'a', tienda: [...many].reverse() }).shops;
    expect(read).toHaveLength(32);
    expect([read[0], read[31]]).toEqual(['tienda-00', 'tienda-31']);
  });

  it.each([
    ['precio-desc', 'price-desc'],
    ['nombre', 'name'],
    [undefined, 'price-asc'],
    ['', 'price-asc'],
    ['precio-asc', 'price-asc'],
    ['precio-litro', 'price-asc'],
    ['relevancia', 'price-asc'],
    ['NOMBRE', 'price-asc'],
    [['nombre', 'nombre'], 'price-asc'],
  ])('reads orden %j as %s (AC 4)', (orden, sort) => {
    expect(parseSearchListingQuery({ q: 'a', orden }).sort).toBe(sort);
  });

  it('offers three sorts in the page order, the default first (AC 5)', () => {
    expect(SEARCH_SORTS).toEqual(['price-asc', 'price-desc', 'name']);
    expect(DEFAULT_SEARCH_SORT).toBe('price-asc');
  });

  it('ignores the engine-oil keys: the query with them is the query without (AC 6)', () => {
    const withKeys = { q: 'aceite', marca: 'castrol', viscosidad: '5w-30', volumen: '4500', acea: 'c3' };
    expect(parseSearchListingQuery(withKeys)).toEqual(parseSearchListingQuery({ q: 'aceite', marca: 'castrol' }));
  });
});

describe('searchPageArgs (S17.8)', () => {
  it('is always six primitives, nulls explicit, the shops one string', () => {
    expect(searchPageArgs(parseSearchListingQuery({ q: 'filtro' }), null)).toEqual(['filtro', 1, null, null, 'price-asc', null]);
    expect(
      searchPageArgs(
        parseSearchListingQuery({ q: 'filtro', pagina: '3', marca: 'bosch', orden: 'nombre', tienda: ['norauto', 'autodoc'] }),
        7,
      ),
    ).toEqual(['filtro', 3, 7, 'bosch', 'name', 'autodoc,norauto']);
  });
});
