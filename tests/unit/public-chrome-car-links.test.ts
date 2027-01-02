import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { CAR_HEADER, PATH_HEADER } from '@/server/car/request';
import type { ActiveVehicle } from '@/server/car/vehicles';
import type { FooterCategoryGroup } from '@/server/catalogue/footer-categories';

import { startRequest } from '../support/next-request';

// The change link of the public header, as the server sends it (US-5.7 AC 43, issue #387): with
// a car selected, the change link of the car chip is a plain anchor to `/mi-coche` carrying
// the car's make and model and the current page with `coche` inside `volver`, and it carries no
// top-level `coche`. The render is `PublicChrome` itself, static, with only its inputs mocked at
// module boundaries: the request headers (tests/support/next-request.ts, with the two headers the
// proxy sets), the vehicle read (no database), next-intl/server (a real createTranslator over
// es-ES) and the site name. `getCarContext`, `carLinks`,
// `withCar`, `SiteHeader` and `CarControl` run unmocked, so the href is read out of the markup
// PublicChrome produced. Expected hrefs are written out here, never built by `carLinks`.
//
// What this does not observe: the proxy writing `x-car-slug` and `x-car-path` from the URL (the
// proxy tests and J7 of the e2e do), and the swap of the link for a button once the page
// hydrates (`car-links.spec.ts` J4 does). A static render is the page without script, which is the
// only state where this element is an `<a href>`.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

vi.mock('@/server/car/vehicles', async () => {
  const { VEHICLE_CATALOGUE: catalogue } = await import('@/db/vehicle-catalogue');
  const [entry] = catalogue;
  const vehicle: ActiveVehicle = {
    id: 1,
    slug: entry.slug,
    make: entry.make,
    makeSlug: entry.makeSlug,
    model: entry.model,
    modelSlug: entry.modelSlug,
    generation: entry.generation,
    yearFrom: entry.yearFrom,
    yearTo: entry.yearTo,
    engine: entry.engine,
    fuel: entry.fuel,
    powerCv: entry.powerCv,
  };
  return { readActiveVehicles: async () => [vehicle] };
});

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
  };
});

vi.mock('@/config/site', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/site')>()),
  getSiteName: () => 'Sitio de prueba',
}));

// #517: on /categoria and /buscar the chrome reads the page's own cached loader to build the page's address
// (02-design § Contract). The two loaders are mocked here: a fifth module boundary, no database.
const loads = vi.hoisted(() => ({
  category: { current: null as unknown },
  search: { current: null as unknown },
  categoryCalls: [] as unknown[][],
  searchCalls: [] as unknown[][],
}));
vi.mock('@/server/catalogue/page-loads', () => ({
  loadCategoryPage: async (...args: unknown[]) => {
    loads.categoryCalls.push(args);
    return loads.category.current;
  },
  loadSearchPage: async (...args: unknown[]) => {
    loads.searchCalls.push(args);
    return loads.search.current;
  },
}));

// S20.3: the footer's category read, a sixth module boundary, no database. [] is an empty tree and a failed read alike.
const footerRead = vi.hoisted(() => ({ groups: [] as unknown[] }));
vi.mock('@/server/catalogue/footer-categories', () => ({
  getFooterCategories: async () => footerRead.groups,
}));

const ENTRY = VEHICLE_CATALOGUE[0];
const SLUG = ENTRY.slug;

/** What the category loader returns, reduced to the fields the own address is built from. */
function listed(over: Record<string, unknown> = {}) {
  return {
    slug: 'filtros',
    state: 'results',
    page: 1,
    sort: 'price-asc',
    selectedBrand: null,
    attributeFilter: null,
    priceRange: null,
    // S19.12: the loader's shop list; categoryOwnPath reads the chosen ones.
    shops: [],
    ...over,
  };
}

/** The header of a request the proxy has marked with the car and the page path, rendered to markup. */
async function renderHeader(path: string, missing = false): Promise<string> {
  startRequest({ [CAR_HEADER]: SLUG, [PATH_HEADER]: path });
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { PublicChrome } = await import('@/app/PublicChrome');
  return renderToStaticMarkup(await PublicChrome({ children: null, ...(missing ? { missing: true } : {}) }));
}

/** The anchors of one test id in the markup, as their href with HTML escaping undone. */
function linksOf(html: string, testId: string): string[] {
  return [...html.matchAll(new RegExp(`<a\\b[^>]*data-testid="${testId}"[^>]*>`, 'g'))].map(([tag]) =>
    (/href="([^"]*)"/.exec(tag)?.[1] ?? '').replaceAll('&amp;', '&'),
  );
}

function changeLinks(html: string): string[] {
  return linksOf(html, 'car-change');
}

function expectNoTopLevelCoche(href: string): void {
  const url = new URL(href, 'http://h.invalid');
  expect(url.pathname).toBe('/mi-coche');
  expect(url.searchParams.has('coche')).toBe(false);
  expect(url.searchParams.get('marca')).toBe(ENTRY.makeSlug);
  expect(url.searchParams.get('modelo')).toBe(ENTRY.modelSlug);
}

beforeEach(() => {
  startRequest();
  loads.category.current = null;
  loads.search.current = null;
  footerRead.groups = [];
  loads.categoryCalls.length = 0;
  loads.searchCalls.length = 0;
});

describe('the public header change link, rendered by PublicChrome (US-5.7 AC 43, #387)', () => {
  it('leads to the picker with the car\'s make and model and the page, with the car, in volver (a path with no query)', async () => {
    loads.category.current = listed();
    const hrefs = changeLinks(await renderHeader('/categoria/filtros'));

    expect(hrefs).toEqual([
      `/mi-coche?marca=seat&modelo=seat-leon-iii&volver=%2Fcategoria%2Ffiltros%3Fcoche%3D${SLUG}`,
    ]);
    expectNoTopLevelCoche(hrefs[0]);
    expect(new URL(hrefs[0], 'http://h.invalid').searchParams.get('volver')).toBe(`/categoria/filtros?coche=${SLUG}`);
  });

  it('keeps the page\'s own query inside volver, with the car after it (a path with a query)', async () => {
    loads.category.current = listed({ page: 2 });
    const hrefs = changeLinks(await renderHeader('/categoria/filtros?pagina=2'));

    expect(hrefs).toEqual([
      `/mi-coche?marca=seat&modelo=seat-leon-iii&volver=%2Fcategoria%2Ffiltros%3Fpagina%3D2%26coche%3D${SLUG}`,
    ]);
    expectNoTopLevelCoche(hrefs[0]);
    expect(new URL(hrefs[0], 'http://h.invalid').searchParams.get('volver')).toBe(
      `/categoria/filtros?pagina=2&coche=${SLUG}`,
    );
  });
});

// S20.3 (AC 36, 37, 39, 40, 41): the chip's words and names, as the chrome builds them from the car and the message file.
describe('the header car chip, rendered by PublicChrome (S20.3)', () => {
  const controlOf = (html: string) =>
    /<div role="group" aria-label="Tu coche"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
  const textsOf = (html: string) => html.split(/<[^>]*>/).filter((text) => text !== '');

  it('says the short name and the full name, and names both controls', async () => {
    const control = controlOf(await renderHeader('/producto/filtro-x'));
    expect(textsOf(control)).toEqual(['León III', 'Seat León III 1.6 TDI', '×']);
    expect([...control.matchAll(/<a\b[^>]*aria-label="([^"]*)"/g)].map((m) => m[1])).toEqual([
      'Cambiar mi coche: Seat León III 1.6 TDI',
      'Quitar mi coche',
    ]);
  });

  it('sends the car with a search from the field and from the bar', async () => {
    const html = await renderHeader('/producto/filtro-x');
    const cars = [...html.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)].map(([tag]) => /value="([^"]*)"/.exec(tag)?.[1]);
    expect(cars).toEqual([SLUG, SLUG]);
  });

  it('draws no car control on the picker page, and still draws the search part', async () => {
    const html = await renderHeader('/mi-coche');
    expect(html).not.toContain('data-testid="car-control"');
    expect(html).toContain('data-testid="search-bar-open"');
  });
});

// #517 (T5): volver and remove carry the page's own built address, never the raw request query.
describe('the header car links carry the page\'s own address, not the raw query (#517)', () => {
  it('drops a parameter no page reads and a brand the loader did not select, and keeps the applied sort', async () => {
    loads.category.current = listed({ slug: 'aceite-de-motor', sort: 'price-desc' });
    const html = await renderHeader('/categoria/aceite-de-motor?foo=bar&marca=no-existe&orden=precio-desc');

    expect(changeLinks(html)).toEqual([
      `/mi-coche?marca=seat&modelo=seat-leon-iii&volver=%2Fcategoria%2Faceite-de-motor%3Forden%3Dprecio-desc%26coche%3D${SLUG}`,
    ]);
    expect(linksOf(html, 'car-remove')).toEqual(['/categoria/aceite-de-motor?orden=precio-desc']);
    // The chrome asked the page's own loader, with the page's own eleven arguments (vehicle id 1 is the mocked car).
    expect(loads.categoryCalls).toEqual([['aceite-de-motor', 1, 'no-existe', 'price-desc', 1, null, null, null, null, null, null]]);
  });

  it('brings an accepted filtered query back in canonical order', async () => {
    loads.category.current = listed({
      slug: 'aceite-de-motor',
      page: 2,
      selectedBrand: { slug: 'castrol', label: 'Castrol', productCount: 3 },
      attributeFilter: {
        groups: [],
        selection: { viscosity: '5W-30', volumeMl: null, acea: 'A3/B4' },
        activeKeys: ['viscosity', 'acea'],
        leftOutCount: 0,
      },
    });
    const html = await renderHeader('/categoria/aceite-de-motor?pagina=2&acea=a3-b4&marca=castrol&viscosidad=5w-30');

    const volver = new URL(changeLinks(html)[0], 'http://h.invalid').searchParams.get('volver');
    expect(volver).toBe(
      `/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&acea=a3-b4&pagina=2&coche=${SLUG}`,
    );
    expect(linksOf(html, 'car-remove')).toEqual([
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&acea=a3-b4&pagina=2',
    ]);
  });

  it('carries the search loader\'s cleaned term and nothing else on /buscar', async () => {
    loads.search.current = { state: 'no-results', term: 'filtro' };
    const html = await renderHeader('/buscar?q=++filtro&foo=1');

    const volver = new URL(changeLinks(html)[0], 'http://h.invalid').searchParams.get('volver');
    expect(volver).toBe(`/buscar?q=filtro&coche=${SLUG}`);
    expect(loads.searchCalls).toEqual([['filtro', 1, 1, null, 'price-asc', null]]);
    expect(loads.categoryCalls).toEqual([]);
  });

  it('carries only the pathname of a page that reads no parameter', async () => {
    const html = await renderHeader('/producto/filtro-x?foo=bar');

    const volver = new URL(changeLinks(html)[0], 'http://h.invalid').searchParams.get('volver');
    expect(volver).toBe(`/producto/filtro-x?coche=${SLUG}`);
    expect(linksOf(html, 'car-remove')).toEqual(['/producto/filtro-x']);
    expect(loads.categoryCalls).toEqual([]);
    expect(loads.searchCalls).toEqual([]);
  });

  it('carries only the pathname when the loader finds no page (a 404 inside the layout)', async () => {
    loads.category.current = null;
    const html = await renderHeader('/categoria/filtros?pagina=99&marca=mahle');

    const volver = new URL(changeLinks(html)[0], 'http://h.invalid').searchParams.get('volver');
    expect(volver).toBe(`/categoria/filtros?coche=${SLUG}`);
  });
});

// #517 (T6): the root not-found chrome reads no loader: a missing page read no parameter.
describe('the root not-found chrome (#517)', () => {
  it('carries the pathname only and calls neither loader', async () => {
    const html = await renderHeader('/categoria/filtros?pagina=99&foo=bar', true);

    const volver = new URL(changeLinks(html)[0], 'http://h.invalid').searchParams.get('volver');
    expect(volver).toBe(`/categoria/filtros?coche=${SLUG}`);
    expect(linksOf(html, 'car-remove')).toEqual(['/categoria/filtros']);
    expect(loads.categoryCalls).toEqual([]);
    expect(loads.searchCalls).toEqual([]);
  });
});

// S20.3 (AC 64, 65, 70, 71): the footer as PublicChrome builds it from its one category read.
describe('the public footer, rendered by PublicChrome (S20.3)', () => {
  const GROUPS: FooterCategoryGroup[] = [
    { slug: 'grupo-a', name: 'Grupo A', categories: [{ slug: 'cat-a1', name: 'Cat A1' }] },
    { slug: 'grupo-b', name: 'Grupo B', categories: [] },
  ];

  afterEach(() => {
    vi.useRealTimers();
  });

  /** The footer's markup on a page with no parameter, with the car or without one. */
  async function footerOf(car: string | null, missing = false): Promise<string> {
    startRequest({ ...(car === null ? {} : { [CAR_HEADER]: car }), [PATH_HEADER]: '/producto/filtro-x' });
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { PublicChrome } = await import('@/app/PublicChrome');
    const html = renderToStaticMarkup(await PublicChrome({ children: null, missing }));
    return /<footer[\s\S]*<\/footer>/.exec(html)?.[0] ?? '';
  }
  const hrefs = (html: string) => [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));

  it.each([
    ['a page', false],
    ['the root not-found', true],
  ])('with a car, every group, category and legal link of %s carries coche', async (_, missing) => {
    footerRead.groups = GROUPS;
    expect(hrefs(await footerOf(SLUG, missing))).toEqual([
      `/categoria/grupo-a?coche=${SLUG}`,
      `/categoria/cat-a1?coche=${SLUG}`,
      `/categoria/grupo-b?coche=${SLUG}`,
      `/aviso-legal?coche=${SLUG}`,
      `/privacidad?coche=${SLUG}`,
      `/como-nos-financiamos?coche=${SLUG}`,
    ]);
  });

  it('without a car every link is the plain path', async () => {
    footerRead.groups = GROUPS;
    expect(hrefs(await footerOf(null))).toEqual([
      '/categoria/grupo-a',
      '/categoria/cat-a1',
      '/categoria/grupo-b',
      '/aviso-legal',
      '/privacidad',
      '/como-nos-financiamos',
    ]);
  });

  it('with nothing read draws the legal links alone, in the one navigation left', async () => {
    const html = await footerOf(SLUG);
    expect(hrefs(html)).toEqual([
      `/aviso-legal?coche=${SLUG}`,
      `/privacidad?coche=${SLUG}`,
      `/como-nos-financiamos?coche=${SLUG}`,
    ]);
    expect([...html.matchAll(/<nav\b[^>]*aria-label="([^"]*)"/g)].map((m) => m[1])).toEqual(['Información del sitio']);
    expect(html).not.toContain('Categorías');
  });

  it('ends with the Madrid year, ungrouped, and the configured site name', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T23:30:00Z') });
    expect(await footerOf(null)).toMatch(/>© 2027 Sitio de prueba<\/p>(?:<\/div>)*<\/footer>$/);
  });
});
