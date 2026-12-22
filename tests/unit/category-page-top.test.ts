import { describe, expect, it, vi } from 'vitest';

import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import type { ActiveVehicle } from '@/server/car/vehicles';
import type { CategoryProductCard, PublicCategoryPage } from '@/server/catalogue/category-page';
import type { CarContext } from '@/server/car/state';

// S19.5 (T19.5.3; TT-3, TT-4, TT-5 of 05-design): the category page top, as the real page renders it with no
// script: the breadcrumb, the h1 and the fit line with its car action, in every car state. The loader, the car
// context, the subcategory read and the vehicle read are mocked at module boundaries; the header's car props
// (getCarControlProps), carLinks, categoryOwnPath and the es-ES messages run unmocked. The copy is asserted as
// literals of the approved spec (03-ux.md § Copy, D-2 Q6 and Q7), not read from the message file.

const { carHolder, categoryHolder } = vi.hoisted(() => ({
  carHolder: { current: null as unknown },
  categoryHolder: { current: null as unknown },
}));

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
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
vi.mock('@/server/car/vehicles', async () => {
  const { VEHICLE_CATALOGUE: catalogue } = await import('@/db/vehicle-catalogue');
  const vehicles: ActiveVehicle[] = catalogue.slice(0, 2).map((entry, index) => ({
    id: index + 1,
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
  }));
  return { readActiveVehicles: async () => vehicles };
});
vi.mock('@/server/catalogue/category-page', () => ({
  getPublicCategoryPage: async () => categoryHolder.current,
}));
vi.mock('@/server/catalogue/category-tree', () => ({ getPublicSubcategories: async () => [] }));
vi.mock('@/server/catalogue/search-page', () => ({ getPublicSearchPage: async () => null }));
vi.mock('@/db/client', () => ({
  getDb: () => {
    throw new Error('the category page top reached the database');
  },
  closeDb: async () => undefined,
}));

// Seat León III 1.6 TDI, 115 CV.
const ENTRY = VEHICLE_CATALOGUE[0];
const CAR_NAME = 'Seat León III 1.6 TDI';

const NO_CAR: CarContext = { state: 'none', path: null };
const UNRECOGNISED: CarContext = { state: 'unrecognised', raw: 'no-existe', path: null };
const UNAVAILABLE: CarContext = { state: 'unavailable', path: null };
const SELECTED: CarContext = {
  state: 'selected',
  vehicle: {
    id: 1,
    slug: ENTRY.slug,
    makeSlug: ENTRY.makeSlug,
    modelSlug: ENTRY.modelSlug,
    name: CAR_NAME,
    model: ENTRY.model,
    generation: ENTRY.generation,
    powerCv: ENTRY.powerCv,
  },
  path: null,
};

const card = (fitGroup: CategoryProductCard['fitGroup']): PublicCategoryPage['products'][number] => ({
  slug: 'aceite-uno',
  title: 'Aceite uno 5W-30',
  brand: 'Castrol',
  lowestPriceCents: 2999,
  offerCount: 2,
  shopCount: 2,
  lines: [
    { offerId: 1, shopName: 'Tienda A', priceCents: 2999, isBestPrice: true },
    { offerId: 2, shopName: 'Tienda B', priceCents: 3499, isBestPrice: false },
  ],
  savingCents: 500,
  hiddenShopCount: 0,
  cheapestHidden: null,
  samePrice: false,
  categorySlug: 'aceite-de-motor',
  partNumber: null,
  fitGroup,
  oil: null,
  compare: { lowestOffer: { offerId: 1, shopName: 'Tienda A' }, oilDetail: null },
});

type Shape = {
  slug?: string;
  name?: string;
  ancestors?: { slug: string; name: string }[];
  state?: PublicCategoryPage['state'];
  fit?: PublicCategoryPage['fit'];
  brand?: boolean;
  sort?: PublicCategoryPage['sort'];
  shops?: PublicCategoryPage['shops'];
  count?: number;
  demoOnly?: boolean;
};

/** A category as the loader returns it; `fit` only matters with a selected car. */
function category(o: Shape = {}): PublicCategoryPage {
  const castrol = { slug: 'castrol', label: 'Castrol', productCount: 2 };
  const mobil = { slug: 'mobil', label: 'Mobil', productCount: 1 };
  const state = o.state ?? 'results';
  const fit = o.fit ?? null;
  const listed = state === 'results';
  return {
    slug: o.slug ?? 'aceite-de-motor',
    name: o.name ?? 'Aceite de motor',
    ancestors: o.ancestors ?? [{ slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche' }],
    page: 1,
    pageCount: 1,
    productCount: listed ? (o.count ?? 2) : 0,
    categoryProductCount: 3,
    state,
    fit,
    products: listed ? [card(fit === null ? null : fit.fitsCount > 0 ? 'fits' : 'unknown')] : [],
    brands: [castrol, mobil],
    selectedBrand: o.brand === true ? castrol : null,
    sort: o.sort ?? 'price-asc',
    sorts: ['price-asc', 'price-desc', 'name'],
    demoOnly: o.demoOnly ?? false,
    indexable: true,
    attributeFilter: null,
    withoutVolumeCount: null,
    priceRange: null,
    priceBounds: null,
    shops: o.shops ?? [],
  };
}

/** An invented shop of the strip, as the loader returns it. */
const shop = (slug: string, chosen: boolean): PublicCategoryPage['shops'][number] => ({
  slug,
  name: `Tienda ${slug}`,
  productCount: 1,
  cheapestCount: 0,
  cheapestTag: null,
  chosen,
});

const FITS = { fitsCount: 1, unknownCount: 1, leftOutCount: 1 };
const NO_FIT = { fitsCount: 0, unknownCount: 2, leftOutCount: 1 };

async function render(c: PublicCategoryPage, car: CarContext, request: Record<string, string> = {}): Promise<string> {
  carHolder.current = car;
  categoryHolder.current = c;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
  return renderToStaticMarkup(
    await CategoryPage({ params: Promise.resolve({ slug: c.slug }), searchParams: Promise.resolve(request) }),
  );
}

const unescape = (text: string) =>
  text.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>');
const textOf = (html: string) => unescape(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const attr = (tag: string, name: string) => {
  const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return value === undefined ? null : unescape(value);
};

/** The element that carries the test id, from its opening tag to its matching close, as HTML. */
function byTestId(html: string, testId: string): string | null {
  const at = html.indexOf(`data-testid="${testId}"`);
  if (at === -1) return null;
  const start = html.lastIndexOf('<', at);
  const tag = /^<([a-z0-9]+)/.exec(html.slice(start))?.[1] ?? '';
  let depth = 0;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
  re.lastIndex = start;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    depth += m[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return null;
}

function h1(html: string): string {
  return textOf(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '');
}

/** The breadcrumb as its links and its current crumb. */
function crumbs(html: string) {
  const nav = byTestId(html, 'breadcrumb');
  expect(nav, 'the breadcrumb is drawn').not.toBeNull();
  const links = [...(nav ?? '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attributes, inner]) => ({
    name: textOf(inner),
    href: attr(` ${attributes}`, 'href'),
  }));
  const current = /<span\b[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/span>/.exec(nav ?? '')?.[1];
  return { links, current: current === undefined ? null : textOf(current) };
}

// ---------------------------------------------------------------------------
// TT-5: the breadcrumb (AC 1, 2; D-2 Q5; row A-7)
// ---------------------------------------------------------------------------

describe('the breadcrumb on a category page (TT-5, AC 1, 2)', () => {
  it('reads "Inicio" then the root name as the current page on a root, never as a link', async () => {
    const html = await render(category({ slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche', ancestors: [] }), NO_CAR);

    expect(crumbs(html)).toEqual({
      links: [{ name: 'Inicio', href: '/' }],
      current: 'Mantenimiento del coche',
    });
  });

  it('reads "Inicio", the root, then the child as the current page on a child', async () => {
    const html = await render(category(), NO_CAR);

    expect(crumbs(html)).toEqual({
      links: [
        { name: 'Inicio', href: '/' },
        { name: 'Mantenimiento del coche', href: '/categoria/mantenimiento-del-coche' },
      ],
      current: 'Aceite de motor',
    });
  });

  it('lists every ancestor root first on a three-level category', async () => {
    const ancestors = [
      { slug: 'raiz', name: 'Raíz' },
      { slug: 'rama', name: 'Rama' },
    ];
    const html = await render(category({ slug: 'hoja', name: 'Hoja', ancestors }), NO_CAR);

    expect(crumbs(html)).toEqual({
      links: [
        { name: 'Inicio', href: '/' },
        { name: 'Raíz', href: '/categoria/raiz' },
        { name: 'Rama', href: '/categoria/rama' },
      ],
      current: 'Hoja',
    });
  });

  it('keeps the selected car in every crumb link, "Inicio" included', async () => {
    const html = await render(category({ fit: FITS }), SELECTED);

    expect(crumbs(html).links.map((link) => link.href)).toEqual([
      `/?coche=${ENTRY.slug}`,
      `/categoria/mantenimiento-del-coche?coche=${ENTRY.slug}`,
    ]);
  });

  it('is drawn in the no-match and the all-left-out states too', async () => {
    const noMatch = await render(category({ state: 'no-match' }), NO_CAR);
    const allOut = await render(category({ state: 'all-left-out', fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 } }), SELECTED);

    expect(crumbs(noMatch).current).toBe('Aceite de motor');
    expect(crumbs(allOut).current).toBe('Aceite de motor');
  });
});

// ---------------------------------------------------------------------------
// TT-3: the h1 and the fit line by car state (AC 3 to 9, 11, 14; D-2 Q6, Q7; D-3 A4)
// ---------------------------------------------------------------------------

describe('the h1 and the fit line by car state (TT-3)', () => {
  it('with a car and a fit: the h1 names the model and generation, the line the car and its power, with a check (AC 3, 6)', async () => {
    const html = await render(category({ fit: FITS }), SELECTED);

    expect(h1(html)).toBe('Aceite de motor para tu León III');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const line = byTestId(html, 'category-fit-line');
    expect(line).not.toBeNull();
    expect(attr(line ?? '', 'data-fit')).toBe('fits');
    // The check is a text mark hidden from assistive technology; the words carry the meaning.
    expect(line).toMatch(/<span\b[^>]*aria-hidden="true"[^>]*>✓<\/span>/);
    expect(textOf(line ?? '')).toBe(`✓Compatible con ${CAR_NAME} 115 CVCambiar`);
  });

  it('with a car and no fit: "Sin productos compatibles con {car}", no check, no power, "Cambiar" (AC 7)', async () => {
    const html = await render(category({ fit: NO_FIT }), SELECTED);

    expect(h1(html)).toBe('Aceite de motor para tu León III');
    const line = byTestId(html, 'category-fit-line') ?? '';
    expect(attr(line, 'data-fit')).toBe('none');
    expect(textOf(line)).toBe(`Sin productos compatibles con ${CAR_NAME}Cambiar`);
    expect(line).not.toContain('✓');
    expect(line).not.toContain('Compatible');
  });

  it('with a car, no fit and one chosen shop: "…en la tienda elegida" (#601 7a, D-6)', async () => {
    const html = await render(category({ fit: NO_FIT, shops: [shop('uno', true), shop('dos', false)] }), SELECTED);

    const line = byTestId(html, 'category-fit-line') ?? '';
    expect(attr(line, 'data-fit')).toBe('none');
    expect(textOf(line)).toBe(`Sin productos compatibles con ${CAR_NAME} en la tienda elegidaCambiar`);
  });

  it('with a car, no fit and two chosen shops: "…en las tiendas elegidas" (#601 7a, D-6)', async () => {
    const html = await render(
      category({ fit: NO_FIT, shops: [shop('uno', true), shop('dos', true), shop('tres', false)] }),
      SELECTED,
    );

    const line = byTestId(html, 'category-fit-line') ?? '';
    expect(textOf(line)).toBe(`Sin productos compatibles con ${CAR_NAME} en las tiendas elegidasCambiar`);
  });

  it('with a car, no fit and shops none of which is chosen: the line without a shop filter (D-6)', async () => {
    const html = await render(category({ fit: NO_FIT, shops: [shop('uno', false), shop('dos', false)] }), SELECTED);

    expect(textOf(byTestId(html, 'category-fit-line') ?? '')).toBe(`Sin productos compatibles con ${CAR_NAME}Cambiar`);
  });

  it('with a car and every product left out: the no-fit line (AC 7)', async () => {
    const html = await render(
      category({ state: 'all-left-out', fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 } }),
      SELECTED,
    );

    const line = byTestId(html, 'category-fit-line') ?? '';
    expect(attr(line, 'data-fit')).toBe('none');
    expect(textOf(line)).toBe(`Sin productos compatibles con ${CAR_NAME}Cambiar`);
  });

  it('with no car: the h1 is the name, the line asks to choose one "primero", with "Elegir" (AC 4, 8)', async () => {
    const html = await render(category(), NO_CAR);

    expect(h1(html)).toBe('Aceite de motor');
    const line = byTestId(html, 'category-fit-line') ?? '';
    expect(attr(line, 'data-fit')).toBe('choose');
    expect(textOf(line)).toBe('Elige tu coche para ver primero lo compatibleElegir');
    expect(html).not.toContain('data-testid="car-notice"');
  });

  it('with an unrecognised car: the car notice first in main, then as with no car (AC 4, 8)', async () => {
    const html = await render(category(), UNRECOGNISED);

    expect(html).toMatch(/^<main\b[^>]*><p\b[^>]*data-testid="car-notice"/);
    expect(h1(html)).toBe('Aceite de motor');
    const line = byTestId(html, 'category-fit-line') ?? '';
    expect(attr(line, 'data-fit')).toBe('choose');
    expect(textOf(line)).toBe('Elige tu coche para ver primero lo compatibleElegir');
  });

  it('with the vehicle list unavailable: no line, no car notice, the h1 is the name (AC 4, 9)', async () => {
    const html = await render(category(), UNAVAILABLE);

    expect(h1(html)).toBe('Aceite de motor');
    expect(html).not.toContain('category-fit-line');
    expect(html).not.toContain('category-car-action');
    expect(html).not.toContain('data-testid="car-notice"');
  });

  it('prints no oil specification, no count and no listing link in the line (AC 11)', async () => {
    const html = await render(category({ fit: FITS, brand: true }), SELECTED, { marca: 'castrol' });

    const line = byTestId(html, 'category-fit-line') ?? '';
    expect(textOf(line)).not.toMatch(/\d+W-?\d+|ACEA|VW \d|\d+ L\b|producto/);
    // Its one link is the car action, which leads to the picker.
    const hrefs = [...line.matchAll(/href="([^"]*)"/g)].map(([, href]) => href);
    expect(hrefs).toHaveLength(1);
    expect(hrefs[0]).toMatch(/^\/mi-coche\?/);
  });

  // S20.5 (AC 24, US-19.5 AC 14 amended): the DOM order stays; the VAT sentence is now the meta line's.
  it('runs breadcrumb, h1, meta line, fit line, in that order (AC 5, 14; S20.5 AC 24)', async () => {
    for (const html of [await render(category({ fit: FITS }), SELECTED), await render(category(), NO_CAR)]) {
      const at = (needle: string) => html.indexOf(needle);
      expect(at('data-testid="breadcrumb"')).toBeGreaterThan(-1);
      expect(at('data-testid="breadcrumb"')).toBeLessThan(at('<h1'));
      expect(at('<h1')).toBeLessThan(at('Precios con IVA incluido'));
      expect(at('Precios con IVA incluido')).toBeLessThan(at('data-testid="category-fit-line"'));
    }
  });
});

// ---------------------------------------------------------------------------
// S20.5: the meta line (AC 21 to 23), the no-fits note (AC 29), the back-link breadcrumb (AC 16, 17), the demo
// notice's fold (AC 10 to 13)
// ---------------------------------------------------------------------------

describe('the meta line under the title (S20.5 AC 21 to 23)', () => {
  /** The paragraph directly after the h1. */
  const meta = (html: string) => textOf(/<\/h1>\s*<p\b[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? '');

  it('with results and no car reads "{n} productos · Precios con IVA incluido", singular and grouped', async () => {
    expect(meta(await render(category(), NO_CAR))).toBe('2 productos · Precios con IVA incluido');
    expect(meta(await render(category({ count: 1 }), NO_CAR))).toBe('1 producto · Precios con IVA incluido');
    expect(meta(await render(category({ count: 1000 }), NO_CAR))).toBe('1.000 productos · Precios con IVA incluido');
    expect(meta(await render(category(), UNRECOGNISED))).toBe('2 productos · Precios con IVA incluido');
  });

  it('with a car, or with no result, reads the VAT sentence alone', async () => {
    expect(meta(await render(category({ fit: FITS }), SELECTED))).toBe('Precios con IVA incluido.');
    expect(meta(await render(category({ state: 'no-match' }), NO_CAR))).toBe('Precios con IVA incluido.');
    expect(
      meta(await render(category({ state: 'all-left-out', fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 } }), SELECTED)),
    ).toBe('Precios con IVA incluido.');
  });

  it('says IVA once, before the first card, and never "IVA incl."', async () => {
    for (const html of [await render(category(), NO_CAR), await render(category({ fit: FITS }), SELECTED)]) {
      const text = textOf(html);
      expect(text.match(/IVA/g)).toHaveLength(1);
      expect(text).not.toContain('IVA incl.');
      expect(html.indexOf('IVA incluido')).toBeLessThan(html.indexOf('data-testid="category-card"'));
    }
  });

  it('carries the count test id only when it holds the count; with a car the counts line keeps it', async () => {
    const noCar = await render(category(), NO_CAR);
    expect(noCar.match(/data-testid="category-summary"/g)).toHaveLength(1);
    expect(textOf(byTestId(noCar, 'category-summary') ?? '')).toBe('2 productos · Precios con IVA incluido');
    const withCar = await render(category({ fit: FITS }), SELECTED);
    expect(withCar.match(/data-testid="category-summary"/g)).toHaveLength(1);
    expect(textOf(byTestId(withCar, 'category-summary') ?? '')).toMatch(/compatible/);
  });
});

describe('the no-fits note on the category page (S20.5 AC 29)', () => {
  it('draws no second note when the car line already says nothing fits', async () => {
    const html = await render(category({ fit: NO_FIT }), SELECTED);
    expect(attr(byTestId(html, 'category-fit-line') ?? '', 'data-fit')).toBe('none');
    expect(html).not.toContain('data-testid="listing-note"');
    expect(textOf(html)).not.toContain('No hay productos compatibles');
  });
});

describe('the breadcrumb back-link form and the demo notice fold (S20.5 AC 10, 16, 17)', () => {
  const navClasses = (html: string) => /<nav\b[^>]*class="([^"]*)"[^>]*data-testid="breadcrumb"/.exec(html)?.[1] ?? '';

  it('passes the back-link form on a root and on a child, the current page still marked current', async () => {
    const child = await render(category(), NO_CAR);
    const root = await render(category({ slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche', ancestors: [] }), NO_CAR);
    for (const html of [child, root]) {
      expect(navClasses(html).split(' ')).toHaveLength(2);
      expect(crumbs(html).current).not.toBeNull();
    }
  });

  it('draws the demo notice folded behind the short line, closed in the served HTML', async () => {
    const html = await render(category({ demoOnly: true }), NO_CAR);
    const note = /<div\b[^>]*role="note"[^>]*>[\s\S]*?<\/details><\/div>/.exec(html)?.[0] ?? '';
    expect(note).toMatch(/<details\b(?![^>]*\sopen)[^>]*><summary\b[^>]*>[\s\S]*Datos de demostración: no son reales/);
    expect(note).toContain('Esta página muestra datos de demostración');
  });
});

// ---------------------------------------------------------------------------
// TT-4: "Cambiar" and "Elegir" without script (AC 10, 52, 54)
// ---------------------------------------------------------------------------

describe('the car action without script (TT-4, AC 10)', () => {
  const actionTag = (html: string) => {
    const line = byTestId(html, 'category-fit-line') ?? '';
    const tag = /<(a|button)\b[^>]*data-testid="category-car-action"[^>]*>/.exec(line);
    expect(tag, 'the car action is in the line').not.toBeNull();
    return tag?.[0] ?? '';
  };

  it('"Cambiar" is a link to the picker at the car, returning to this listing with its brand, sort and car', async () => {
    const html = await render(category({ fit: FITS, brand: true, sort: 'price-desc' }), SELECTED, {
      marca: 'castrol',
      orden: 'precio-desc',
    });

    const tag = actionTag(html);
    expect(tag).toMatch(/^<a\b/);
    expect(attr(tag, 'aria-label')).toBe('Cambiar mi coche');
    const volver = `/categoria/aceite-de-motor?marca=castrol&orden=precio-desc&coche=${ENTRY.slug}`;
    expect(attr(tag, 'href')).toBe(
      `/mi-coche?marca=${ENTRY.makeSlug}&modelo=${ENTRY.modelSlug}&volver=${encodeURIComponent(volver)}`,
    );
  });

  it('"Elegir" is a link to the picker page, returning to this listing with its brand and sort', async () => {
    const html = await render(category({ brand: true, sort: 'name' }), NO_CAR, { marca: 'castrol', orden: 'nombre' });

    const tag = actionTag(html);
    expect(tag).toMatch(/^<a\b/);
    expect(attr(tag, 'aria-label')).toBe('Elegir mi coche');
    expect(attr(tag, 'href')).toBe(
      `/mi-coche?volver=${encodeURIComponent('/categoria/aceite-de-motor?marca=castrol&orden=nombre')}`,
    );
  });

  it('"Elegir" with an unrecognised car carries no coche back', async () => {
    const html = await render(category(), UNRECOGNISED);

    expect(attr(actionTag(html), 'href')).toBe(`/mi-coche?volver=${encodeURIComponent('/categoria/aceite-de-motor')}`);
  });

  it('each accessible name begins with its visible word', async () => {
    for (const [html, word] of [
      [await render(category({ fit: FITS }), SELECTED), 'Cambiar'],
      [await render(category(), NO_CAR), 'Elegir'],
    ] as const) {
      const line = byTestId(html, 'category-fit-line') ?? '';
      const tag = actionTag(html);
      const inner = /<a\b[^>]*data-testid="category-car-action"[^>]*>([\s\S]*?)<\/a>/.exec(line)?.[1] ?? '';
      expect(textOf(inner)).toBe(word);
      expect(attr(tag, 'aria-label')?.startsWith(word)).toBe(true);
    }
  });
});
