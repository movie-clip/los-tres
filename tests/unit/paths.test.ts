import { describe, expect, it } from 'vitest';

import { NO_ATTRIBUTE_SELECTION } from '@/server/catalogue/category-query';
import {
  absoluteUrl,
  categoryFormFields,
  categoryListingParams,
  categoryListingPath,
  categoryPath,
  productPath,
  SEARCH_PATH,
  searchPath,
  withCar,
} from '@/server/catalogue/paths';

describe('catalogue paths', () => {
  it('builds the product path', () => {
    expect(productPath('filtro-a')).toBe('/producto/filtro-a');
  });

  it('builds the bare category path for page 1 and by default', () => {
    expect(categoryPath('filtros')).toBe('/categoria/filtros');
    expect(categoryPath('filtros', 1)).toBe('/categoria/filtros');
  });

  it('adds ?pagina=n only for pages after the first', () => {
    expect(categoryPath('filtros', 2)).toBe('/categoria/filtros?pagina=2');
    expect(categoryPath('filtros', 17)).toBe('/categoria/filtros?pagina=17');
  });

  it('joins an origin and a path without a double slash', () => {
    expect(absoluteUrl('https://example.test', '/producto/x')).toBe('https://example.test/producto/x');
    expect(absoluteUrl('https://example.test', '/')).toBe('https://example.test/');
  });
});

describe('categoryListingPath (S11.4)', () => {
  it('is the bare category path with no state, and for the default state', () => {
    expect(categoryListingPath('filtros', {})).toBe('/categoria/filtros');
    expect(categoryListingPath('filtros', { brand: null, sort: 'price-asc', page: 1 })).toBe('/categoria/filtros');
  });

  it('omits a page below 2, so page 1 never shows ?pagina=1', () => {
    expect(categoryListingPath('filtros', { page: 0 })).toBe('/categoria/filtros');
    expect(categoryListingPath('filtros', { page: 1 })).toBe('/categoria/filtros');
    expect(categoryListingPath('filtros', { page: 2 })).toBe('/categoria/filtros?pagina=2');
  });

  it('writes the per-litre sort as precio-litro and carries it beside the brand and the selection (S17.2 AC 26)', () => {
    expect(categoryListingPath('aceite-de-motor', { sort: 'price-per-litre' })).toBe('/categoria/aceite-de-motor?orden=precio-litro');
    expect(
      categoryListingPath('aceite-de-motor', {
        brand: 'castrol',
        attributes: { ...NO_ATTRIBUTE_SELECTION, viscosity: '5W-30', volumeMl: 4000 },
        sort: 'price-per-litre',
        page: 2,
      }),
    ).toBe('/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&volumen=4000&orden=precio-litro&pagina=2');
    expect(categoryListingParams({ sort: 'price-per-litre' })).toEqual([['orden', 'precio-litro']]);
  });

  it('writes the public sort value, not the code name', () => {
    expect(categoryListingPath('filtros', { sort: 'price-desc' })).toBe('/categoria/filtros?orden=precio-desc');
    expect(categoryListingPath('filtros', { sort: 'name' })).toBe('/categoria/filtros?orden=nombre');
  });

  it('writes the brand slug', () => {
    expect(categoryListingPath('filtros', { brand: 'mann-filter' })).toBe('/categoria/filtros?marca=mann-filter');
  });

  it('orders the parameters marca, orden, pagina whatever the order of the keys', () => {
    expect(categoryListingPath('filtros', { page: 3, sort: 'name', brand: 'mahle' })).toBe(
      '/categoria/filtros?marca=mahle&orden=nombre&pagina=3',
    );
    expect(categoryListingPath('filtros', { brand: 'mahle', sort: 'name', page: 3 })).toBe(
      '/categoria/filtros?marca=mahle&orden=nombre&pagina=3',
    );
  });

  it('drops only the defaults in a mixed state', () => {
    expect(categoryListingPath('filtros', { brand: 'bosch', sort: 'price-asc', page: 2 })).toBe(
      '/categoria/filtros?marca=bosch&pagina=2',
    );
    expect(categoryListingPath('filtros', { brand: null, sort: 'price-desc', page: 2 })).toBe(
      '/categoria/filtros?orden=precio-desc&pagina=2',
    );
  });

  it('leaves categoryPath as the canonical-only builder: pagina and nothing else', () => {
    expect(categoryPath('filtros', 2)).toBe('/categoria/filtros?pagina=2');
  });
});

// S15.5 (05-design § Link builder, ACs 19 to 24): the listing link with the engine-oil selection.
describe('categoryListingParams and categoryListingPath with a selection (S15.5)', () => {
  const ALL = { viscosity: '5W-30', volumeMl: 4500, acea: 'A3/B4' };
  const CAT = 'aceite-de-motor';

  it('writes the URL values of a selection: lower case, millilitres, a hyphen in the ACEA token', () => {
    expect(categoryListingPath(CAT, { attributes: ALL })).toBe(
      '/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4500&acea=a3-b4',
    );
    expect(categoryListingPath(CAT, { attributes: { ...NO_ATTRIBUTE_SELECTION, acea: 'C3' } })).toBe(
      '/categoria/aceite-de-motor?acea=c3',
    );
  });

  it('orders the parameters marca, viscosidad, volumen, acea, orden, pagina whatever the order of the keys', () => {
    const expected = '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&volumen=4500&acea=a3-b4&orden=nombre&pagina=3';
    expect(categoryListingPath(CAT, { brand: 'castrol', attributes: ALL, sort: 'name', page: 3 })).toBe(expected);
    expect(categoryListingPath(CAT, { page: 3, sort: 'name', attributes: ALL, brand: 'castrol' })).toBe(expected);
    expect(categoryListingParams({ page: 3, sort: 'name', attributes: ALL, brand: 'castrol' }).map(([name]) => name)).toEqual([
      'marca',
      'viscosidad',
      'volumen',
      'acea',
      'orden',
      'pagina',
    ]);
  });

  it('carries no parameter for a group with no selection (AC 24)', () => {
    const only = (attributes: Partial<typeof ALL>) => categoryListingPath(CAT, { attributes: { ...NO_ATTRIBUTE_SELECTION, ...attributes } });
    expect(only({ viscosity: '10W-40' })).toBe('/categoria/aceite-de-motor?viscosidad=10w-40');
    expect(only({ volumeMl: 5000 })).toBe('/categoria/aceite-de-motor?volumen=5000');
    expect(only({ viscosity: '10W-40', acea: 'C3' })).toBe('/categoria/aceite-de-motor?viscosidad=10w-40&acea=c3');
  });

  it('is the bare path for no selection, for an absent selection and for the default state', () => {
    expect(categoryListingPath(CAT, { attributes: NO_ATTRIBUTE_SELECTION })).toBe('/categoria/aceite-de-motor');
    expect(categoryListingPath(CAT, { attributes: undefined })).toBe('/categoria/aceite-de-motor');
    expect(
      categoryListingPath(CAT, { brand: null, sort: 'price-asc', page: 1, attributes: NO_ATTRIBUTE_SELECTION }),
    ).toBe('/categoria/aceite-de-motor');
    expect(categoryListingParams({ attributes: NO_ATTRIBUTE_SELECTION })).toEqual([]);
  });

  it('keeps the sort and the brand beside a selection and drops only the defaults', () => {
    expect(categoryListingPath(CAT, { brand: 'mobil', sort: 'price-asc', attributes: { ...NO_ATTRIBUTE_SELECTION, viscosity: '5W-30' } })).toBe(
      '/categoria/aceite-de-motor?marca=mobil&viscosidad=5w-30',
    );
    expect(categoryListingPath(CAT, { sort: 'price-desc', attributes: { ...NO_ATTRIBUTE_SELECTION, volumeMl: 4000 } })).toBe(
      '/categoria/aceite-de-motor?volumen=4000&orden=precio-desc',
    );
  });

  it('puts coche last and once, whether the link has a selection or not (AC 24)', () => {
    const link = categoryListingPath(CAT, { brand: 'castrol', attributes: ALL, sort: 'name', page: 2 });
    expect(withCar(link, 'seat-leon')).toBe(`${link}&coche=seat-leon`);
    expect(withCar(`${link}&coche=otro`, 'seat-leon')).toBe(`${link}&coche=seat-leon`);
    expect(withCar(categoryListingPath(CAT, {}), 'seat-leon')).toBe('/categoria/aceite-de-motor?coche=seat-leon');
    expect(withCar(link, null)).toBe(link);
  });

  it('builds a change of selection without pagina, and the pagination of the same state with it (AC 19, AC 21)', () => {
    const state = { brand: 'castrol', sort: 'name' as const, attributes: ALL };
    // An option link: the listing state with the new selection and no page, so it lands on page 1.
    expect(categoryListingPath(CAT, { ...state, attributes: { ...ALL, viscosity: '10W-40' } })).toBe(
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=10w-40&volumen=4500&acea=a3-b4&orden=nombre',
    );
    // A pagination link: the same state with the page.
    expect(categoryListingPath(CAT, { ...state, page: 2 })).toBe(
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&volumen=4500&acea=a3-b4&orden=nombre&pagina=2',
    );
  });

  it('removes one selection and keeps the others, the brand and the sort (AC 20)', () => {
    const state = { brand: 'castrol', sort: 'price-desc' as const };
    expect(categoryListingPath(CAT, { ...state, attributes: { ...ALL, volumeMl: null } })).toBe(
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&acea=a3-b4&orden=precio-desc',
    );
  });

  it('is the one builder of the sort form: the hidden fields are the link without orden and pagina (AC 23)', () => {
    const hidden = categoryListingParams({ brand: 'castrol', attributes: ALL });
    expect(hidden).toEqual([
      ['marca', 'castrol'],
      ['viscosidad', '5w-30'],
      ['volumen', '4500'],
      ['acea', 'a3-b4'],
    ]);
    // The form adds `orden` itself and never sends `pagina`: link and form cannot disagree on the rest.
    const link = categoryListingParams({ brand: 'castrol', attributes: ALL, sort: 'name', page: 4 });
    expect(link.slice(0, hidden.length)).toEqual(hidden);
    expect(link.slice(hidden.length)).toEqual([
      ['orden', 'nombre'],
      ['pagina', '4'],
    ]);
  });

  it('writes a value the URL form can carry as it is: no escape in any of the three', () => {
    const link = categoryListingPath(CAT, { attributes: ALL });
    expect(link).not.toContain('%');
  });

  it('leaves categoryPath the canonical-only builder: a selection never reaches it (AC 54)', () => {
    expect(categoryPath(CAT)).toBe('/categoria/aceite-de-motor');
    expect(categoryPath(CAT, 2)).toBe('/categoria/aceite-de-motor?pagina=2');
  });
});

// S17.1 (AC 39): the links of the one filter panel, its strip and "Borrar filtros" are built by these same functions, so
// the URL contract is the one above: no new parameter, the order marca, viscosidad, volumen, acea, orden, pagina, then
// coche last and once; a change of choice never carries pagina. The page wiring is in
// tests/unit/category-filters-components.test.ts, which reads the hrefs a rendered page writes.
describe('the links of the filter panel (S17.1, AC 39)', () => {
  const CAT = 'aceite-de-motor';
  const ATTRS = { viscosity: '5W-30', volumeMl: 4500, acea: 'A3/B4' };
  const CAR = 'seat-leon';

  it('removes the brand and keeps every attribute, the sort and the car (AC 15, 23)', () => {
    expect(withCar(categoryListingPath(CAT, { brand: null, sort: 'name', attributes: ATTRS }), CAR)).toBe(
      '/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4500&acea=a3-b4&orden=nombre&coche=seat-leon',
    );
  });

  it('sets a brand and keeps every attribute, the sort and the car, with the brand first (AC 16)', () => {
    expect(withCar(categoryListingPath(CAT, { brand: 'mobil', sort: 'price-desc', attributes: ATTRS }), CAR)).toBe(
      '/categoria/aceite-de-motor?marca=mobil&viscosidad=5w-30&volumen=4500&acea=a3-b4&orden=precio-desc&coche=seat-leon',
    );
  });

  it('is the listing with no brand and no attribute for "Borrar filtros", keeping the sort and the car (AC 24, D-3)', () => {
    expect(categoryListingPath(CAT, { sort: 'name' })).toBe('/categoria/aceite-de-motor?orden=nombre');
    expect(withCar(categoryListingPath(CAT, { sort: 'name' }), CAR)).toBe('/categoria/aceite-de-motor?orden=nombre&coche=seat-leon');
    expect(withCar(categoryListingPath(CAT, { sort: 'price-asc' }), CAR)).toBe('/categoria/aceite-de-motor?coche=seat-leon');
    expect(categoryListingPath(CAT, { sort: 'price-asc' })).toBe('/categoria/aceite-de-motor');
  });

  it('carries no pagina on a link built without a page, however deep the listing the visitor is on (AC 15, 16, 39)', () => {
    for (const state of [
      { brand: 'castrol', sort: 'name' as const, attributes: ATTRS },
      { brand: null, sort: 'name' as const, attributes: ATTRS },
      { sort: 'name' as const },
    ]) {
      expect(namesOfPath(withCar(categoryListingPath(CAT, state), CAR))).not.toContain('pagina');
    }
    // The pagination of the same state is the one link that carries it.
    expect(namesOfPath(categoryListingPath(CAT, { brand: 'castrol', sort: 'name', attributes: ATTRS, page: 3 }))).toEqual([
      'marca',
      'viscosidad',
      'volumen',
      'acea',
      'orden',
      'pagina',
    ]);
  });

  it('keeps the order of the parameters for every mix of brand and attributes, with coche last and once (AC 39)', () => {
    const order = ['marca', 'viscosidad', 'volumen', 'acea', 'orden', 'coche'];
    const brands = [null, 'castrol'];
    const attributeSets = [
      NO_ATTRIBUTE_SELECTION,
      { ...NO_ATTRIBUTE_SELECTION, viscosity: '5W-30' },
      { ...NO_ATTRIBUTE_SELECTION, volumeMl: 4500, acea: 'C3' },
      ATTRS,
    ];
    for (const brand of brands) {
      for (const attributes of attributeSets) {
        // Even when the link already holds a coche of another car, the selected car replaces it once, at the end.
        const link = withCar(`${categoryListingPath(CAT, { brand, sort: 'name', attributes })}&coche=otro`, CAR);
        const names = namesOfPath(link);
        expect(names, link).toEqual(order.filter((name) => names.includes(name)));
        expect(names.at(-1), link).toBe('coche');
        expect(names.filter((name) => name === 'coche'), link).toHaveLength(1);
        expect(names, link).toContain('orden');
      }
    }
  });

  it('adds no parameter beyond the seven of the contract, whatever the state (AC 39)', () => {
    const names = namesOfPath(
      withCar(categoryListingPath(CAT, { brand: 'castrol', sort: 'name', page: 2, attributes: ATTRS }), CAR),
    );
    expect([...names].sort()).toEqual(['acea', 'coche', 'marca', 'orden', 'pagina', 'viscosidad', 'volumen']);
  });
});

/** The parameter names of a path or a path with a query, in order. */
function namesOfPath(link: string): string[] {
  return [...new URL(link, 'http://h.invalid').searchParams.keys()];
}

// S19.12 TT-5 (AC 1, 2, 4, 6; 05-design D9): the chosen shops ride every listing link as repeated `tienda`,
// sorted by slug by the builder, after `acea` and before `orden`.
describe('the shop filter in the listing links (S19.12)', () => {
  const OIL = 'aceite-de-motor';
  const ATTRS = { viscosity: '5W-30', volumeMl: 4000, acea: 'C3' };

  it('writes one tienda per shop, after acea and before orden and pagina', () => {
    expect(categoryListingParams({ brand: 'castrol', attributes: ATTRS, shops: ['norauto', 'autodoc'], sort: 'name', page: 2 })).toEqual([
      ['marca', 'castrol'],
      ['viscosidad', '5w-30'],
      ['volumen', '4000'],
      ['acea', 'c3'],
      ['tienda', 'autodoc'],
      ['tienda', 'norauto'],
      ['orden', 'nombre'],
      ['pagina', '2'],
    ]);
    expect(categoryListingPath(OIL, { shops: ['b-2', 'a'] })).toBe('/categoria/aceite-de-motor?tienda=a&tienda=b-2');
  });

  it('sorts the shops by code unit, so any order a caller passes gives one address (AC 4)', () => {
    const one = categoryListingPath(OIL, { shops: ['a1', 'b', 'a'] });
    expect(one).toBe('/categoria/aceite-de-motor?tienda=a&tienda=a1&tienda=b');
    expect(categoryListingPath(OIL, { shops: ['b', 'a', 'a1'] })).toBe(one);
  });

  it('does not reorder the caller array', () => {
    const shops = ['b', 'a'];
    categoryListingParams({ shops });
    expect(shops).toEqual(['b', 'a']);
  });

  it('writes nothing for no shop', () => {
    expect(categoryListingPath(OIL, { shops: [] })).toBe('/categoria/aceite-de-motor');
    expect(categoryListingParams({ sort: 'name', shops: [] })).toEqual([['orden', 'nombre']]);
  });

  it('keeps a repeated tienda through withCar, coche last', () => {
    const link = categoryListingPath(OIL, { shops: ['autodoc', 'norauto'], sort: 'name' });
    expect(withCar(link, 'seat-leon')).toBe('/categoria/aceite-de-motor?tienda=autodoc&tienda=norauto&orden=nombre&coche=seat-leon');
    expect(withCar(`${link}&coche=otro`, 'seat-leon')).toBe(withCar(link, 'seat-leon'));
    expect(withCar(link, null)).toBe(link);
  });
});

// S17.7 test target 3 (AC 37, 41 to 44): a listing link carries the applied range, only as its valid ends, after the
// attributes and before the shops; the Precio form's hidden fields carry the rest of the listing and never the range.
describe('the price range in the listing links and the form fields (S17.7)', () => {
  const FULL = {
    brand: 'castrol',
    attributes: { viscosity: '5W-30', volumeMl: 4000, acea: 'C3' },
    price: { fromCents: 1950, toCents: 123450 },
    shops: ['norauto', 'autodoc'],
    sort: 'price-desc',
    page: 3,
  } as const;

  it('writes both ends, dots for cents, between acea and tienda', () => {
    expect(categoryListingPath('aceite-de-motor', FULL)).toBe(
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&volumen=4000&acea=c3&precio_desde=19.50&precio_hasta=1234.50&tienda=autodoc&tienda=norauto&orden=precio-desc&pagina=3',
    );
  });

  it('writes a single end alone, zero included, and nothing without a range', () => {
    expect(categoryListingPath('filtros', { price: { fromCents: 5000, toCents: null } })).toBe('/categoria/filtros?precio_desde=50');
    expect(categoryListingPath('filtros', { price: { fromCents: null, toCents: 0 } })).toBe('/categoria/filtros?precio_hasta=0');
    expect(categoryListingPath('filtros', { price: null })).toBe('/categoria/filtros');
  });

  it('gives the form every other selection, the sort and the car, never a price key or the page', () => {
    expect(categoryFormFields(FULL, 'seat-leon')).toEqual([
      ['marca', 'castrol'],
      ['viscosidad', '5w-30'],
      ['volumen', '4000'],
      ['acea', 'c3'],
      ['tienda', 'autodoc'],
      ['tienda', 'norauto'],
      ['orden', 'precio-desc'],
      ['coche', 'seat-leon'],
    ]);
    expect(categoryFormFields({ price: FULL.price, page: 2 }, null)).toEqual([]);
  });
});

describe('searchPath (S5.4, AC 21, 22)', () => {
  it('is the bare search path for an empty term, and keeps a page above 1', () => {
    expect(SEARCH_PATH).toBe('/buscar');
    expect(searchPath({ term: '' })).toBe('/buscar');
    expect(searchPath({ term: '', page: 3 })).toBe('/buscar?pagina=3');
  });

  it('omits the page for page 1 and for none, and puts it after q for later pages', () => {
    expect(searchPath({ term: 'filtro' })).toBe('/buscar?q=filtro');
    expect(searchPath({ term: 'filtro', page: 1 })).toBe('/buscar?q=filtro');
    expect(searchPath({ term: 'filtro', page: 2 })).toBe('/buscar?q=filtro&pagina=2');
  });

  it('encodes the term so it round-trips through URLSearchParams', () => {
    for (const term of ['5W-30 aceite', 'a&b=c', '100%', 'año ñ', '<b>x</b>', '😀']) {
      const url = new URL(searchPath({ term, page: 2 }), 'https://example.test');
      expect(url.searchParams.get('q')).toBe(term);
      expect(url.searchParams.get('pagina')).toBe('2');
      expect(url.pathname).toBe('/buscar');
    }
    expect(searchPath({ term: 'a b&c' })).toBe('/buscar?q=a+b%26c');
  });

  // S17.8 (ACs 3, 4, 7, 8): one address per choice.
  it('writes q, marca, tienda, orden and pagina in that order, the shops sorted', () => {
    expect(
      searchPath({ term: 'filtro', page: 2, sort: 'price-desc', shops: ['norauto', 'autodoc'], brand: 'bosch' }),
    ).toBe('/buscar?q=filtro&marca=bosch&tienda=autodoc&tienda=norauto&orden=precio-desc&pagina=2');
    expect(searchPath({ term: 'filtro', sort: 'name' })).toBe('/buscar?q=filtro&orden=nombre');
  });

  it('writes nothing for no brand, no shop, the default sort and page 1', () => {
    expect(searchPath({ term: 'filtro', brand: null, shops: [], sort: 'price-asc', page: 1 })).toBe('/buscar?q=filtro');
  });

  it('writes no brand, shop or sort for an empty term', () => {
    expect(searchPath({ term: '', brand: 'bosch', shops: ['autodoc'], sort: 'name' })).toBe('/buscar');
    expect(searchPath({ term: '', brand: 'bosch', page: 3 })).toBe('/buscar?pagina=3');
  });

  it('takes the car last (AC 8)', () => {
    expect(withCar(searchPath({ term: 'filtro', shops: ['autodoc'], page: 2 }), 'seat-leon')).toBe(
      '/buscar?q=filtro&tienda=autodoc&pagina=2&coche=seat-leon',
    );
  });
});
