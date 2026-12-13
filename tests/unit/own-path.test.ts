import { describe, expect, it, vi } from 'vitest';

import type { PublicCategoryPage } from '@/server/catalogue/category-page';
import {
  categoryOwnPath,
  pathOnly,
  resolveOwnPath,
  searchOwnPath,
  type OwnPathReaders,
} from '@/server/catalogue/own-path';
import type { PublicSearchPage } from '@/server/catalogue/search-page';

// #517: a page's own address is its path plus only the parameters it read, with the values it accepted, in the
// builders' order (02-design § Rules per page). It is what every car link's volver and remove carry. Expected
// addresses are written out here, never built by the code under test.

// The state rides along as the loader returns it; the path does not depend on it (S18.1: no empty-category case).
type CategoryInput = Parameters<typeof categoryOwnPath>[0] & Pick<PublicCategoryPage, 'state'>;

const MAHLE = { slug: 'mahle', label: 'Mahle', productCount: 3 };
const CASTROL = { slug: 'castrol', label: 'Castrol', productCount: 4 };

function category(over: Partial<CategoryInput> = {}): CategoryInput {
  return {
    slug: 'filtros',
    state: 'results',
    page: 1,
    sort: 'price-asc',
    selectedBrand: null,
    attributeFilter: null,
    shops: [],
    priceRange: null,
    ...over,
  };
}

function oilFilter(selection: { viscosity: string | null; volumeMl: number | null; acea: string | null }) {
  return {
    groups: [],
    selection,
    activeKeys: [],
    leftOutCount: 0,
  } as unknown as PublicCategoryPage['attributeFilter'];
}

describe('categoryOwnPath (T3)', () => {
  it('is the bare listing with no brand, the default sort, page 1 and no selection', () => {
    expect(categoryOwnPath(category())).toBe('/categoria/filtros');
  });

  it('carries the brand the loader selected, the sort it applied and a page above 1', () => {
    expect(categoryOwnPath(category({ selectedBrand: MAHLE, sort: 'price-desc', page: 3 }))).toBe(
      '/categoria/filtros?marca=mahle&orden=precio-desc&pagina=3',
    );
  });

  it('has no brand when the loader selected none (an unknown marca)', () => {
    expect(categoryOwnPath(category({ selectedBrand: null, sort: 'name' }))).toBe('/categoria/filtros?orden=nombre');
  });

  it('carries the applied attribute selection in canonical order, re-encoded', () => {
    expect(
      categoryOwnPath(
        category({
          slug: 'aceite-de-motor',
          selectedBrand: CASTROL,
          sort: 'price-per-litre',
          page: 2,
          attributeFilter: oilFilter({ viscosity: '5W-30', volumeMl: 4500, acea: 'A3/B4' }),
        }),
      ),
    ).toBe(
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&volumen=4500&acea=a3-b4&orden=precio-litro&pagina=2',
    );
  });

  it('keeps the selection of a no-match page, so the visitor returns to that same page', () => {
    expect(
      categoryOwnPath(
        category({ slug: 'aceite-de-motor', state: 'no-match', attributeFilter: oilFilter({ viscosity: null, volumeMl: null, acea: 'C3' }) }),
      ),
    ).toBe('/categoria/aceite-de-motor?acea=c3');
  });

  it('builds the all-left-out page the same way', () => {
    expect(categoryOwnPath(category({ state: 'all-left-out', selectedBrand: MAHLE }))).toBe('/categoria/filtros?marca=mahle');
  });

  // S19.12 TT-5 (AC 6): only the shops the loader validated as chosen, by slug, sorted, after acea and before orden.
  it('carries only the chosen shops of the loader, sorted by slug, never a strip shop that is not chosen', () => {
    const shop = (slug: string, chosen: boolean) => ({
      slug,
      name: slug.toUpperCase(),
      productCount: chosen ? 0 : 3,
      cheapestCount: 0,
      cheapestTag: null,
      chosen,
    });
    expect(
      categoryOwnPath(
        category({
          slug: 'aceite-de-motor',
          sort: 'name',
          page: 2,
          attributeFilter: oilFilter({ viscosity: null, volumeMl: null, acea: 'C3' }),
          shops: [shop('norauto', true), shop('amazon', false), shop('autodoc', true)],
        }),
      ),
    ).toBe('/categoria/aceite-de-motor?acea=c3&tienda=autodoc&tienda=norauto&orden=nombre&pagina=2');
    expect(categoryOwnPath(category({ shops: [shop('amazon', false)] }))).toBe('/categoria/filtros');
  });

  // S17.7 test target 3 (AC 37, 41): the range the loader applied, never what was typed.
  it('carries the range the loader applied', () => {
    expect(categoryOwnPath(category({ selectedBrand: MAHLE, priceRange: { fromCents: 1950, toCents: null }, sort: 'name' }))).toBe(
      '/categoria/filtros?marca=mahle&precio_desde=19.50&orden=nombre',
    );
  });
});

describe('searchOwnPath (T3)', () => {
  it('is /buscar for an empty query', () => {
    expect(searchOwnPath({ state: 'empty-query', term: '' })).toBe('/buscar');
  });

  /** A search result with no choice, as the loader returns it; `over` sets what a case is about. */
  const search = (over: Record<string, unknown>) =>
    ({ state: 'results', term: 'aceite', page: 1, sort: 'price-asc', selectedBrand: null, shops: [], ...over }) as unknown as PublicSearchPage;
  const shop = (slug: string, chosen: boolean) => ({ slug, name: slug.toUpperCase(), productCount: 3, cheapestCount: 0, cheapestTag: null, chosen });
  const CHOICE = { selectedBrand: CASTROL, shops: [shop('norauto', true), shop('amazon', false), shop('autodoc', true)], sort: 'name' };

  it('carries the validated brand, the chosen shops and the applied sort in results, with the page (S17.8 ACs 8, 10)', () => {
    expect(searchOwnPath(search({ ...CHOICE, page: 2 }))).toBe(
      '/buscar?q=aceite&marca=castrol&tienda=autodoc&tienda=norauto&orden=nombre&pagina=2',
    );
    expect(searchOwnPath(search({ shops: [shop('amazon', false)] }))).toBe('/buscar?q=aceite');
  });

  it('carries the same choice in filter-empty, which has no page (S17.8 AC 10)', () => {
    expect(searchOwnPath(search({ ...CHOICE, state: 'filter-empty', page: undefined }))).toBe(
      '/buscar?q=aceite&marca=castrol&tienda=autodoc&tienda=norauto&orden=nombre',
    );
  });

  it('carries the loader\'s term, and a page above 1 in results', () => {
    const results = search({ term: 'aceite 5w30', page: 2 });
    expect(searchOwnPath(results)).toBe('/buscar?q=aceite+5w30&pagina=2');
  });

  it('omits page 1 in results', () => {
    const results = search({});
    expect(searchOwnPath(results)).toBe('/buscar?q=aceite');
  });

  it('carries only the term with no results and with every match left out', () => {
    expect(searchOwnPath({ state: 'no-results', term: 'xyz' })).toBe('/buscar?q=xyz');
    expect(searchOwnPath({ state: 'all-left-out', term: 'filtro', leftOutCount: 2 })).toBe('/buscar?q=filtro');
  });
});

describe('pathOnly', () => {
  it('is the text before the first ?, or null for null', () => {
    expect(pathOnly(null)).toBeNull();
    expect(pathOnly('/categoria/x')).toBe('/categoria/x');
    expect(pathOnly('/categoria/x?pagina=99&a=?')).toBe('/categoria/x');
  });
});

describe('resolveOwnPath (T4)', () => {
  function readers(o: { category?: unknown; search?: unknown; throws?: boolean } = {}) {
    const fake = {
      category: vi.fn(async () => {
        if (o.throws) throw new Error('category: failed');
        return (o.category ?? null) as PublicCategoryPage | null;
      }),
      search: vi.fn(async () => {
        if (o.throws) throw new Error('search: failed');
        return (o.search ?? null) as PublicSearchPage | null;
      }),
    };
    return fake as typeof fake & OwnPathReaders;
  }

  it('calls the search reader with the page\'s six arguments and builds from its result', async () => {
    const fake = readers({ search: { state: 'results', term: 'filtro', page: 2, sort: 'price-asc', selectedBrand: null, shops: [] } });
    const own = await resolveOwnPath('/buscar', { q: '  filtro ', pagina: '02', foo: 'x' }, 7, fake);

    expect(fake.search).toHaveBeenCalledTimes(1);
    expect(fake.search).toHaveBeenCalledWith('filtro', 2, 7, null, 'price-asc', null);
    expect(fake.category).not.toHaveBeenCalled();
    expect(own).toBe('/buscar?q=filtro&pagina=2');
  });

  it('passes the search reader the parsed brand, sort and shops, and drops what the reader did not take (S17.8 ACs 8, 10)', async () => {
    const fake = readers({ search: { state: 'results', term: 'filtro', page: 1, sort: 'price-desc', selectedBrand: null, shops: [] } });
    const own = await resolveOwnPath(
      '/buscar',
      { q: 'filtro', marca: 'no-existe', orden: 'precio-desc', tienda: ['norauto', 'autodoc'], viscosidad: '5w-30' },
      null,
      fake,
    );
    expect(fake.search).toHaveBeenCalledWith('filtro', 1, null, 'no-existe', 'price-desc', 'autodoc,norauto');
    expect(own).toBe('/buscar?q=filtro&orden=precio-desc');
  });

  it('calls the category reader with exactly the page\'s eleven arguments and builds from its result', async () => {
    const fake = readers({
      category: category({
        slug: 'aceite-de-motor',
        sort: 'price-desc',
        attributeFilter: oilFilter({ viscosity: '5W-30', volumeMl: null, acea: null }),
      }),
    });
    const own = await resolveOwnPath(
      '/categoria/aceite-de-motor',
      { foo: 'bar', marca: 'no-existe', orden: 'precio-desc', viscosidad: '5w-30' },
      null,
      fake,
    );

    expect(fake.category).toHaveBeenCalledTimes(1);
    expect(fake.category).toHaveBeenCalledWith('aceite-de-motor', 1, 'no-existe', 'price-desc', null, '5W-30', null, null, null, null, null);
    expect(fake.search).not.toHaveBeenCalled();
    expect(own).toBe('/categoria/aceite-de-motor?viscosidad=5w-30&orden=precio-desc');
  });

  it('decodes the slug as the page receives it', async () => {
    const fake = readers();
    await resolveOwnPath('/categoria/filtros%2Daire', {}, 3, fake);
    expect(fake.category).toHaveBeenCalledWith('filtros-aire', 1, null, 'price-asc', 3, null, null, null, null, null, null);
  });

  it('passes the parsed shops as the ninth argument, one sorted key (S19.12 AC 4)', async () => {
    const fake = readers();
    await resolveOwnPath('/categoria/filtros', { tienda: ['norauto', '!!', 'autodoc', 'norauto'] }, null, fake);
    expect(fake.category).toHaveBeenCalledWith('filtros', 1, null, 'price-asc', null, null, null, null, 'autodoc,norauto', null, null);
  });

  it('passes the range as the last two arguments, swapped and without a bad end (S17.7 AC 5, 8)', async () => {
    const fake = readers();
    await resolveOwnPath('/categoria/filtros', { precio_desde: '90', precio_hasta: '19,5' }, null, fake);
    await resolveOwnPath('/categoria/filtros', { precio_desde: 'abc', precio_hasta: '40' }, null, fake);
    expect(fake.category.mock.calls.map((args: unknown[]) => args.slice(9))).toEqual([[1950, 9000], [null, 4000]]);
  });

  it('gives the pathname for an undecodable slug, with no reader called', async () => {
    const fake = readers();
    expect(await resolveOwnPath('/categoria/%E0%A4%A', { pagina: '2' }, null, fake)).toBe('/categoria/%E0%A4%A');
    expect(fake.category).not.toHaveBeenCalled();
    expect(fake.search).not.toHaveBeenCalled();
  });

  it.each([
    ['/categoria/filtros', { pagina: '99' }],
    ['/buscar', { q: 'filtro', pagina: '99' }],
  ])('gives the pathname when the reader returns null for %s', async (pathname, query) => {
    expect(await resolveOwnPath(pathname, query, null, readers())).toBe(pathname);
  });

  it.each([
    ['/categoria/filtros', { marca: 'mahle' }],
    ['/buscar', { q: 'filtro' }],
  ])('gives the pathname when the reader throws for %s', async (pathname, query) => {
    expect(await resolveOwnPath(pathname, query, null, readers({ throws: true }))).toBe(pathname);
  });

  it.each(['/', '/producto/filtro-x', '/aviso-legal', '/privacidad', '/como-nos-financiamos', '/mi-coche', '/categoria/a/b', '/nada'])(
    'gives %s itself with no reader called',
    async (pathname) => {
      const fake = readers();
      expect(await resolveOwnPath(pathname, { foo: 'bar', q: 'x', marca: 'mahle' }, 1, fake)).toBe(pathname);
      expect(fake.category).not.toHaveBeenCalled();
      expect(fake.search).not.toHaveBeenCalled();
    },
  );
});
