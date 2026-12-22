import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import messages from '../../messages/es-ES.json';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import type { CarContext } from '@/server/car/state';
import type { CategoryProductCard, PublicCategoryPage } from '@/server/catalogue/category-page';
import { NO_ATTRIBUTE_SELECTION } from '@/server/catalogue/category-query';
import { buildFilterGroups } from '@/server/catalogue/filter-groups';

// S19.5 (T19.5.5), TT-6 and TT-7: the category page's flat toolbar. TT-6 is the sort switch as plain links (the
// options and their order by filter set, what each link keeps and drops, the one current, the fallback, the
// per-litre note's rule); TT-7 is the count slot (the plain count with no car, the car counts line with one, never
// the page indicator, the VAT sentence kept). The real page is rendered over a mocked loader and car context with
// the real es-ES message file, so every expected string here is a literal of the spec, not a rebuild of the code.

const { carHolder, categoryHolder } = vi.hoisted(() => ({
  carHolder: { current: null as unknown },
  categoryHolder: { current: null as unknown },
}));

vi.mock('next-intl/server', async () => {
  const { createTranslator: create } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      create({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof create>[0]),
  };
});
vi.mock('@/server/car/context', async () => {
  const state = await import('@/server/car/state');
  return {
    getCarContext: async () => carHolder.current,
    openedWithCoche: state.openedWithCoche,
    selectedSlug: state.selectedSlug,
  };
});
vi.mock('@/server/catalogue/page-loads', () => ({
  loadCategoryPage: async () => categoryHolder.current,
  loadSearchPage: async () => null,
}));
vi.mock('@/server/catalogue/category-tree', () => ({ getPublicSubcategories: async () => [] }));
vi.mock('@/server/car/vehicles', () => ({ readActiveVehicles: async () => [] }));

const OIL = 'aceite-de-motor';
const ENTRY = VEHICLE_CATALOGUE[0];
const SLUG = ENTRY.slug;
const NO_CAR: CarContext = { state: 'none', path: null };
const SELECTED: CarContext = {
  state: 'selected',
  vehicle: {
    id: 1,
    slug: SLUG,
    makeSlug: ENTRY.makeSlug,
    modelSlug: ENTRY.modelSlug,
    name: `${ENTRY.make} ${ENTRY.model}`,
    model: ENTRY.model,
    generation: ENTRY.generation,
    powerCv: ENTRY.powerCv,
  },
  path: null,
};

const card = (slug: string, fitGroup: CategoryProductCard['fitGroup'] = null): PublicCategoryPage['products'][number] => ({
  slug,
  title: `Aceite ${slug}`,
  brand: 'Castrol',
  lowestPriceCents: 1999,
  offerCount: 2,
  shopCount: 2,
  lines: [
    { offerId: 1, shopName: 'Tienda A', priceCents: 1999, isBestPrice: true },
    { offerId: 2, shopName: 'Tienda B', priceCents: 2499, isBestPrice: false },
  ],
  savingCents: 500,
  hiddenShopCount: 0,
  cheapestHidden: null,
  samePrice: false,
  categorySlug: OIL,
  partNumber: null,
  fitGroup,
  oil: { viscosity: null, volumeMl: null, acea: null, pricePerLitreCents: null, isBestPerLitre: false },
  compare: { lowestOffer: { offerId: 1, shopName: 'Tienda A' }, oilDetail: { oilType: null, approvals: null } },
});

/** A page of aceite-de-motor as the loader returns it: four sorts, no selection, one page, no car. */
function oilPage(over: Partial<PublicCategoryPage> = {}): PublicCategoryPage {
  return {
    slug: OIL,
    name: 'Aceite de motor',
    ancestors: [{ slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche' }],
    page: 1,
    pageCount: 1,
    productCount: 3,
    categoryProductCount: 3,
    state: 'results',
    fit: null,
    products: [card('uno'), card('dos'), card('tres')],
    brands: [],
    selectedBrand: null,
    sort: 'price-asc',
    sorts: ['price-asc', 'price-per-litre', 'price-desc', 'name'],
    demoOnly: false,
    indexable: true,
    attributeFilter: null,
    withoutVolumeCount: 0,
    priceRange: null,
    priceBounds: null,
    shops: [],
    ...over,
  };
}

/** A category with no filter set: three sorts, no per-litre. */
const filterPage = (over: Partial<PublicCategoryPage> = {}): PublicCategoryPage =>
  oilPage({ slug: 'filtros-de-aceite', name: 'Filtros de aceite', sorts: ['price-asc', 'price-desc', 'name'], ...over });

async function renderPage(
  category: PublicCategoryPage,
  query: Record<string, string> = {},
  car: CarContext = NO_CAR,
): Promise<string> {
  carHolder.current = car;
  categoryHolder.current = category;
  const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
  return renderToStaticMarkup(
    await CategoryPage({ params: Promise.resolve({ slug: category.slug }), searchParams: Promise.resolve(query) }),
  );
}

// Reading markup.
const decode = (value: string) => value.replaceAll('&amp;', '&');
const openingTags = (html: string): string[] => [...html.matchAll(/<[a-zA-Z][^>]*>/g)].map((match) => match[0]);
const attr = (tag: string, name: string): string | null => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return found === null ? null : decode(found[1]);
};
const text = (html: string) => decode(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
const count = (html: string, needle: string): number => html.split(needle).length - 1;

/** The element that carries `data-testid="<id>"`, from its opening tag to its own closing tag, nesting counted. */
function elementOf(html: string, testId: string): string {
  const at = html.indexOf(`data-testid="${testId}"`);
  if (at === -1) return '';
  const start = html.lastIndexOf('<', at);
  const name = /^<([a-z]+)/.exec(html.slice(start))?.[1] ?? '';
  const tags = new RegExp(`<(/?)${name}\\b[^>]*>`, 'g');
  tags.lastIndex = start;
  let depth = 0;
  for (let match = tags.exec(html); match !== null; match = tags.exec(html)) {
    depth += match[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(start, match.index + match[0].length);
  }
  throw new Error(`${testId} is not closed`);
}

/** The sort switch: the group, and each option link as label, data-sort, href, current. */
function sortOf(html: string) {
  const group = openingTags(html).find((tag) => tag.includes('data-testid="category-sort"')) ?? '';
  const links = [...html.matchAll(/<a\b([^>]*data-testid="category-sort-option"[^>]*)>([\s\S]*?)<\/a>/g)].map((match) => ({
    tag: `<a ${match[1]}>`,
    label: text(match[2]),
    inner: match[2],
    sort: attr(`<a ${match[1]}>`, 'data-sort'),
    href: attr(`<a ${match[1]}>`, 'href'),
    current: attr(`<a ${match[1]}>`, 'aria-current'),
  }));
  return { group, links };
}

describe('TT-6: the sort links (AC 24 to 29)', () => {
  it('offers the four sorts of the engine-oil filter set, in order, as a group named "Ordenar por"', async () => {
    const { group, links } = sortOf(await renderPage(oilPage()));
    expect(attr(group, 'role')).toBe('group');
    expect(attr(group, 'aria-label')).toBe('Ordenar por');
    expect(links.map((link) => link.label)).toEqual(['Menor precio', 'Menor precio por litro', 'Mayor precio', 'Nombre (A a Z)']);
    expect(links.map((link) => link.sort)).toEqual(['precio-asc', 'precio-litro', 'precio-desc', 'nombre']);
  });

  it('offers three on a category with no filter set: per litre is absent, not disabled', async () => {
    const html = await renderPage(filterPage());
    const { links } = sortOf(html);
    expect(links.map((link) => link.label)).toEqual(['Menor precio', 'Mayor precio', 'Nombre (A a Z)']);
    expect(html).not.toContain('Menor precio por litro');
    expect(html).not.toContain('precio-litro');
  });

  it('writes the default as the clean address and each other sort as its orden alone, with nothing else', async () => {
    const { links } = sortOf(await renderPage(oilPage()));
    expect(links.map((link) => link.href)).toEqual([
      '/categoria/aceite-de-motor',
      '/categoria/aceite-de-motor?orden=precio-litro',
      '/categoria/aceite-de-motor?orden=precio-desc',
      '/categoria/aceite-de-motor?orden=nombre',
    ]);
  });

  it('keeps the brand, the attributes and the car on every link and drops the page', async () => {
    const category = oilPage({
      page: 2,
      pageCount: 3,
      productCount: 60,
      sort: 'name',
      brands: [
        { slug: 'castrol', label: 'Castrol', productCount: 2 },
        { slug: 'mobil', label: 'Mobil', productCount: 1 },
      ],
      selectedBrand: { slug: 'castrol', label: 'Castrol', productCount: 2 },
      attributeFilter: buildFilterGroups(
        { viscosity: [{ value: '5W-30', count: 2 }], volume: [], acea: [], leftOutCount: 0 },
        { ...NO_ATTRIBUTE_SELECTION, viscosity: '5W-30' },
      ),
      fit: { fitsCount: 2, unknownCount: 0, leftOutCount: 0 },
      products: [card('uno', 'fits'), card('dos', 'fits')],
    });
    const { links } = sortOf(
      await renderPage(category, { marca: 'castrol', viscosidad: '5w-30', orden: 'nombre', pagina: '2' }, SELECTED),
    );
    expect(links.map((link) => link.href)).toEqual([
      `/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&coche=${SLUG}`,
      `/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&orden=precio-litro&coche=${SLUG}`,
      `/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&orden=precio-desc&coche=${SLUG}`,
      `/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&orden=nombre&coche=${SLUG}`,
    ]);
  });

  it.each([
    ['price-asc', 'precio-asc'],
    ['price-per-litre', 'precio-litro'],
    ['price-desc', 'precio-desc'],
    ['name', 'nombre'],
  ] as const)('marks only the applied sort %s current, with an aria-hidden check and no other', async (sort, value) => {
    const { links } = sortOf(await renderPage(oilPage({ sort })));
    expect(links.filter((link) => link.current === 'true').map((link) => link.sort)).toEqual([value]);
    for (const link of links) {
      expect(link.current === null || link.current === 'true', link.tag).toBe(true);
      const check = /<span\b[^>]*aria-hidden="true"[^>]*><\/span>/.test(link.inner);
      expect(check, String(link.sort)).toBe(link.current === 'true');
    }
  });

  it('shows the first segment current when the loader fell back from a sort the category does not offer', async () => {
    // The loader answers the default for precio-litro on a category with no filter set; the page draws what it says.
    const { links } = sortOf(await renderPage(filterPage({ sort: 'price-asc' }), { orden: 'precio-litro' }));
    expect(links.map((link) => link.current)).toEqual(['true', null, null]);
  });

  it('is plain links: no form, select, button or field, and nothing to sort with no result', async () => {
    const html = await renderPage(oilPage());
    const sort = elementOf(html, 'category-sort');
    expect(sort).not.toBe('');
    expect(sort).not.toMatch(/<form\b|<select\b|<button\b|<input\b/);
    expect(html).not.toMatch(/<select\b/);
    expect(html).not.toContain('>Ordenar<');
    const empty = await renderPage(oilPage({ state: 'no-match', productCount: 0, products: [] }));
    expect(count(empty, 'data-testid="category-sort"')).toBe(0);
  });

  describe('the per-litre note (AC 28)', () => {
    const NOTE = 'Los productos sin volumen indicado aparecen al final.';

    it('shows under the toolbar with per litre chosen and a listed product with no volume', async () => {
      const html = await renderPage(oilPage({ sort: 'price-per-litre', withoutVolumeCount: 2 }), { orden: 'precio-litro' });
      expect(count(html, 'data-testid="category-sort-note"')).toBe(1);
      expect(text(elementOf(html, 'category-sort-note'))).toBe(NOTE);
      expect(html.indexOf('data-testid="category-toolbar"')).toBeLessThan(html.indexOf('data-testid="category-sort-note"'));
      expect(elementOf(html, 'category-toolbar')).not.toContain('category-sort-note');
    });

    it('is absent with per litre chosen and every listed product holding a volume', async () => {
      const html = await renderPage(oilPage({ sort: 'price-per-litre', withoutVolumeCount: 0 }));
      expect(html).not.toContain('category-sort-note');
    });

    it.each(['price-asc', 'price-desc', 'name'] as const)('is absent on %s though products lack a volume', async (sort) => {
      const html = await renderPage(oilPage({ sort, withoutVolumeCount: 5 }));
      expect(html).not.toContain('category-sort-note');
      expect(html).not.toContain(NOTE);
    });
  });
});

// S20.5 (AC 21 to 23, 43; amends S19.5 AC 31): the plain count leaves the toolbar for the meta line under the h1.
describe('TT-7: the count slot (AC 31 to 34; S20.5 AC 21 to 23, 43)', () => {
  const summaries = (html: string) => count(html, 'data-testid="category-summary"');

  it.each([
    [1, '1 producto · Precios con IVA incluido'],
    [3, '3 productos · Precios con IVA incluido'],
    [999, '999 productos · Precios con IVA incluido'],
    [1000, '1.000 productos · Precios con IVA incluido'],
    [1291, '1.291 productos · Precios con IVA incluido'],
    [12345, '12.345 productos · Precios con IVA incluido'],
  ])('writes the plain count of %i in the meta line under the h1 with no car, none in the toolbar: "%s"', async (productCount, expected) => {
    const html = await renderPage(oilPage({ productCount }));
    expect(summaries(html)).toBe(1);
    const toolbar = elementOf(html, 'category-toolbar');
    expect(toolbar).not.toContain('category-summary');
    expect(text(toolbar)).not.toMatch(/productos?|IVA/);
    expect(html.indexOf('</h1>')).toBeLessThan(html.indexOf('data-testid="category-summary"'));
    expect(html.indexOf('data-testid="category-summary"')).toBeLessThan(html.indexOf('data-testid="category-toolbar"'));
    expect(text(elementOf(html, 'category-summary'))).toBe(expected);
  });

  it('never carries the page in the count; the indicator stays in the pagination', async () => {
    const html = await renderPage(oilPage({ page: 2, pageCount: 3, productCount: 60 }), { pagina: '2' });
    expect(text(elementOf(html, 'category-summary'))).toBe('60 productos · Precios con IVA incluido');
    expect(text(elementOf(html, 'category-toolbar'))).not.toMatch(/Página/);
    expect(text(elementOf(html, 'pagination'))).toContain('Página 2 de 3');
  });

  it('with a car, puts the counts line under the toolbar in place of the plain count, without the page', async () => {
    const category = oilPage({
      page: 2,
      pageCount: 3,
      productCount: 60,
      fit: { fitsCount: 1291, unknownCount: 14, leftOutCount: 1 },
      products: [card('uno', 'fits'), card('dos', 'unknown')],
    });
    const html = await renderPage(category, { pagina: '2' }, SELECTED);
    expect(summaries(html)).toBe(1);
    const toolbar = elementOf(html, 'category-toolbar');
    expect(toolbar).not.toContain('category-summary');
    expect(text(toolbar)).not.toContain('IVA incl.');
    expect(html.indexOf('data-testid="category-toolbar"')).toBeLessThan(html.indexOf('data-testid="category-summary"'));
    expect(text(elementOf(html, 'category-summary'))).toBe('1.291 compatibles · 14 sin datos · 1 no compatible oculto');
  });

  it('keeps the VAT statement under the title with and without a car: the sentence alone with a car, the meta line without', async () => {
    const withCar = oilPage({ fit: { fitsCount: 1, unknownCount: 0, leftOutCount: 0 }, products: [card('uno', 'fits')] });
    const car = await renderPage(withCar, {}, SELECTED);
    expect(text(car)).toContain(messages.Product.vatIncluded);
    expect(car.indexOf(messages.Product.vatIncluded)).toBeLessThan(car.indexOf('data-testid="category-toolbar"'));
    const noCar = await renderPage(oilPage());
    expect(text(noCar)).not.toContain(messages.Product.vatIncluded);
    expect(noCar.indexOf('Precios con IVA incluido')).toBeLessThan(noCar.indexOf('data-testid="category-toolbar"'));
    for (const html of [car, noCar]) expect(text(html)).not.toContain('IVA incl.');
  });

  it('draws no toolbar, no count and no counts line with no result', async () => {
    const empty = oilPage({ state: 'no-match', productCount: 0, products: [] });
    const html = await renderPage(empty);
    expect(html).not.toContain('data-testid="category-toolbar"');
    expect(summaries(html)).toBe(0);
    const leftOut = oilPage({ state: 'all-left-out', productCount: 0, products: [], fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 } });
    const withCar = await renderPage(leftOut, {}, SELECTED);
    expect(withCar).not.toContain('data-testid="category-toolbar"');
    expect(summaries(withCar)).toBe(0);
  });
});
