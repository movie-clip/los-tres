import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXED_CATEGORY_TREE } from '@/db/category-tree';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { CAR_HEADER, PATH_HEADER } from '@/server/car/request';
import type { ActiveVehicle } from '@/server/car/vehicles';
import type { HomeCatalogue } from '@/server/catalogue/home-catalogue';

import messages from '../../messages/es-ES.json';
import { startRequest } from '../support/next-request';

// S17.4, the home page rendered whole (ACs 1 to 6, 8, 13, 16, 17, 20, 21, 26, 27, 32, 36, 53): the real page
// with its inputs mocked at module boundaries. The catalogue read is a holder, so each test chooses the
// figures; the request headers carry the car the way the proxy sets it, and the real `getCarContext`,
// `getCarControlProps`, `carLinks`, `withCar`, the hero form, the car action and the steps run unmocked,
// over the real es-ES messages. A static render is the page without script. What this does not observe:
// the swap of the car actions to buttons and the dialog (J6), the layout (ux-review), and what the reads
// count (tests/integration/home-catalogue.test.ts).

const hoisted = vi.hoisted(() => ({ read: vi.fn(), cookies: vi.fn(), dbOpened: vi.fn() }));

vi.mock('@/server/catalogue/home-catalogue', () => ({ getHomeCatalogue: hoisted.read }));
vi.mock('next/headers', async () => {
  const real = (await import('../support/next-request')).nextHeadersModule;
  return {
    headers: real.headers,
    cookies: () => {
      hoisted.cookies();
      return real.cookies();
    },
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
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
  };
});
// No path of the home reaches the database: a read that did would fail the test by name.
vi.mock('@/db/client', () => ({
  getDb: () => {
    hoisted.dbOpened();
    throw new Error('the home reached the database');
  },
  closeDb: async () => undefined,
}));

const ROOT = FIXED_CATEGORY_TREE.slug;
const CAR = VEHICLE_CATALOGUE[0];
const UNKNOWN = 'coche-que-no-existe';

const catalogue = (figures: HomeCatalogue['figures']): HomeCatalogue => ({
  tree: [
    {
      slug: ROOT,
      name: FIXED_CATEGORY_TREE.name,
      productCount: figures?.products ?? 1,
      children: FIXED_CATEGORY_TREE.children.slice(0, 3).map((child, index) => ({
        slug: child.slug,
        name: child.name,
        productCount: index + 1,
      })),
    },
  ],
  figures,
});

const DEMO = catalogue({ products: 50, shops: 4 });

beforeEach(() => {
  hoisted.read.mockReset();
  hoisted.read.mockResolvedValue(DEMO);
  hoisted.cookies.mockReset();
  hoisted.dbOpened.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

type Car = { slug: string } | 'unknown' | null;

async function renderHome(car: Car = null, figures?: HomeCatalogue): Promise<string> {
  if (figures !== undefined) hoisted.read.mockResolvedValue(figures);
  startRequest(
    car === null ? {} : { [CAR_HEADER]: car === 'unknown' ? UNKNOWN : car.slug, [PATH_HEADER]: '/' },
  );
  const { default: HomePage } = await import('@/app/(public)/page');
  return renderToStaticMarkup(await HomePage());
}

const textOf = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const figuresOf = (html: string): string | null => {
  const found = /<p [^>]*data-testid="home-figures"[^>]*>([\s\S]*?)<\/p>/.exec(html);
  return found === null ? null : found[1].replace(/<[^>]+>/g, '');
};
const anchors = (html: string): { tag: string; href: string; testId: string | null }[] =>
  [...html.matchAll(/<a\b[^>]*>/g)].map(([tag]) => ({
    tag,
    href: (/href="([^"]*)"/.exec(tag)?.[1] ?? '').replaceAll('&amp;', '&'),
    testId: /data-testid="([^"]*)"/.exec(tag)?.[1] ?? null,
  }));
const at = (html: string, needle: string): number => {
  const index = html.indexOf(needle);
  expect(index, `"${needle}" is on the page`).toBeGreaterThanOrEqual(0);
  return index;
};

describe('the home page with no car (ACs 1 to 5, 8)', () => {
  it('holds, in order: the headline, the tagline, the hero search, the car action, the figures sentence (AC 1)', async () => {
    const html = await renderHome();
    const order = [
      at(html, '<h1'),
      at(html, messages.Home.tagline),
      at(html, 'data-testid="home-search"'),
      at(html, 'data-testid="home-car-action"'),
      at(html, 'data-testid="home-figures"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(`>${messages.Home.heading}</h1>`);
  });

  it('draws the categories, then the steps, in that order after the masthead (AC 2)', async () => {
    const html = await renderHome();
    const order = [
      at(html, 'data-testid="home-figures"'),
      at(html, messages.Home.categoriesHeading),
      at(html, 'data-testid="home-all-link"'),
      at(html, 'data-testid="category-tiles"'),
      at(html, 'data-testid="home-steps"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('has the two h2 headings and no other heading: the car label, hint and figures are text (AC 4)', async () => {
    const html = await renderHome();
    const headings = (html.match(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/g) ?? []).map((h) => [
      /^<h([1-6])/.exec(h)?.[1],
      h.replace(/<[^>]+>/g, ''),
    ]);
    expect(headings).toEqual([
      ['1', messages.Home.heading],
      ['2', messages.Home.categoriesHeading],
      ['2', messages.Home.stepsHeading],
    ]);
  });

  it('draws no product card, no product link, no brand or viscosity link and no car-fitted count (AC 3)', async () => {
    const html = await renderHome();
    expect(anchors(html).filter(({ href }) => href.startsWith('/producto/'))).toEqual([]);
    expect(html).not.toMatch(/data-testid="(product-card|listing-group|fit-mark|category-summary)"/);
    expect(html).not.toMatch(/[?&](marca|viscosidad|volumen|acea|orden)=/);
    expect(html).not.toContain(messages.Fit.markFits);
  });

  it('shows the car action in its no-car state: label, select action, hint (AC 8)', async () => {
    const html = await renderHome();
    const action = html.slice(at(html, 'data-testid="home-car-action"'));
    expect(action).toContain(`>${messages.Car.groupLabel}<`);
    expect(action).toMatch(new RegExp(`data-testid="home-car-select"[^>]*>(<span[^>]*></span>)?<span>${messages.Car.select}</span>`));
    expect(action).toContain(`>${messages.Home.carHint}<`);
    expect(action).not.toContain('home-car-browse');
    expect(action).not.toContain('home-car-change');
  });

  it('keeps the hero search as it was: the same label, button and hint, and no car carried (AC 5)', async () => {
    const html = await renderHome();
    expect(html).toContain(`>${messages.Home.searchLabel}<`);
    expect(html).toContain(`>${messages.Home.searchButton}<`);
    expect(html).toContain(`>${messages.Home.searchHint}<`);
    expect(html).not.toMatch(/<input [^>]*name="coche"/);
  });

  it('puts the controls in the tab order of AC 6 with no positive tabindex', async () => {
    const html = await renderHome();
    const order = [
      at(html, 'type="search"'),
      at(html, 'type="submit"'),
      at(html, 'data-testid="home-car-select"'),
      at(html, 'data-testid="home-all-link"'),
      at(html, 'data-testid="category-tile-link"'),
      at(html, 'data-testid="home-funding-link"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).not.toMatch(/tabindex="[1-9]/i);
  });

  it('puts no coche in any link of the page when no car is selected (AC 20)', async () => {
    const html = await renderHome();
    const links = anchors(html);
    expect(links.length).toBeGreaterThan(5);
    for (const { href } of links) expect(new URL(href, 'http://h.invalid').searchParams.has('coche'), href).toBe(false);
  });
});

describe('the home page with a recognised car (ACs 13, 16, 20)', () => {
  it('shows the car name, "Ver productos para tu coche" and "Cambiar", and no hint (AC 13)', async () => {
    const html = await renderHome(CAR);
    const action = html.slice(at(html, 'data-testid="home-car-action"'), at(html, 'data-testid="home-figures"'));
    const name = messages.Car.name
      .replace('{make}', CAR.make)
      .replace('{model}', CAR.model)
      .replace('{generation}', CAR.generation)
      .replace('{engine}', CAR.engine);
    expect(action).toMatch(new RegExp(`data-testid="home-car-name"[^>]*>${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`));
    expect(action).toMatch(new RegExp(`data-testid="home-car-browse"[^>]*>${messages.Home.carBrowse}<`));
    expect(action).toContain(`aria-label="${messages.Car.changeLabel}"`);
    expect(action).toMatch(new RegExp(`data-testid="home-car-change"[^>]*>${messages.Car.change}<`));
    expect(action).not.toContain(messages.Home.carHint);
  });

  it('draws no select button and no "Quitar" in the body (AC 16)', async () => {
    const html = await renderHome(CAR);
    expect(html).not.toContain('home-car-select');
    expect(html).not.toContain(messages.Car.select);
    expect(html).not.toContain(messages.Car.remove);
    expect(html).not.toContain(messages.Car.removeLabel);
  });

  it('leads "Ver productos para tu coche" to the root listing with the car kept (AC 14)', async () => {
    const html = await renderHome(CAR);
    const browse = anchors(html).find(({ testId }) => testId === 'home-car-browse');
    expect(browse?.href).toBe(`/categoria/${ROOT}?coche=${CAR.slug}`);
  });

  it('leads "Cambiar" to the picker page at the car without script, never to a page with a top-level coche (AC 15)', async () => {
    const html = await renderHome(CAR);
    const change = anchors(html).find(({ testId }) => testId === 'home-car-change');
    const url = new URL(change?.href ?? '', 'http://h.invalid');
    expect(url.pathname).toBe('/mi-coche');
    expect(url.searchParams.get('marca')).toBe(CAR.makeSlug);
    expect(url.searchParams.get('modelo')).toBe(CAR.modelSlug);
    expect(url.searchParams.has('coche')).toBe(false);
  });

  it('carries the car once and last in every link of the page but the two picker actions (AC 20)', async () => {
    const html = await renderHome(CAR);
    const carried = anchors(html).filter(({ testId }) => testId !== 'home-car-change' && testId !== 'home-car-select');
    expect(carried.length).toBeGreaterThan(5);
    for (const { href } of carried) {
      const url = new URL(href, 'http://h.invalid');
      expect(url.searchParams.getAll('coche'), href).toEqual([CAR.slug]);
      expect([...url.searchParams.keys()].at(-1), href).toBe('coche');
    }
    const funding = carried.find(({ testId }) => testId === 'home-funding-link');
    expect(funding?.href).toBe(`/como-nos-financiamos?coche=${CAR.slug}`);
  });

  it('carries the car in the hero search as a hidden field, as before (AC 5)', async () => {
    const html = await renderHome(CAR);
    expect(html).toMatch(new RegExp(`<input [^>]*name="coche"[^>]*value="${CAR.slug}"|<input [^>]*value="${CAR.slug}"[^>]*name="coche"`));
  });
});

describe('the home page with an unrecognised car (AC 17)', () => {
  it('puts the notice first in the masthead and shows the car action in its no-car state', async () => {
    const html = await renderHome('unknown');
    expect(html).toContain(messages.Car.unknownNotice);
    expect(at(html, messages.Car.unknownNotice)).toBeLessThan(at(html, '<h1'));
    expect(at(html, 'data-testid="home-panel"')).toBeLessThan(at(html, messages.Car.unknownNotice));
    const action = html.slice(at(html, 'data-testid="home-car-action"'));
    expect(action).toContain('home-car-select');
    expect(action).toContain(messages.Home.carHint);
    expect(html).not.toContain('home-car-name');
    expect(html).not.toContain('home-car-browse');
  });

  it('carries no car in any link, since none is selected', async () => {
    const html = await renderHome('unknown');
    for (const { href } of anchors(html)) expect(new URL(href, 'http://h.invalid').searchParams.has('coche'), href).toBe(false);
  });

  it('keeps the figures as they are', async () => {
    expect(figuresOf(await renderHome('unknown'))).toBe('50 productos de 4 tiendas');
  });
});

// D-28 (fix round): from 52rem the search panel and the car panel are one block in the masthead's right column,
// so the unknown-car notice, which sits in the left column, cannot push the search down. That works only while
// the form and the car action share one wrapper and the notice, the headline and the figures stay outside it.
// The wrapper is a generic div, so it is found by its module class (`_aside_<hash>`); where it sits on screen
// is ux-review's, never a test's (15-ux checks 29 and 30).
describe('the masthead right column is one wrapper (D-28)', () => {
  /** The markup of the first `<div class="_aside_...">`, cut at its own closing tag by counting div depth. */
  const asideOf = (html: string): string => {
    const start = at(html, '<div class="_aside_');
    let depth = 0;
    for (const tag of html.slice(start).matchAll(/<(\/?)div\b[^>]*>/g)) {
      depth += tag[1] === '' ? 1 : -1;
      if (depth === 0) return html.slice(start, start + tag.index + tag[0].length);
    }
    throw new Error('the aside wrapper is never closed');
  };

  it.each([
    ['no car', null],
    ['a recognised car', CAR],
    ['an unrecognised car', 'unknown' as const],
  ] as const)('holds the hero form and the car action, and only them, with %s', async (_state, car) => {
    const html = await renderHome(car);
    const aside = asideOf(html);

    expect(aside).toContain('data-testid="home-search"');
    expect(aside).toContain('data-testid="home-car-action"');
    expect(aside.match(/data-testid="home-search"/g)).toHaveLength(1);
    expect(aside).not.toContain('<h1');
    expect(aside).not.toContain(messages.Home.tagline);
    expect(aside).not.toContain('data-testid="home-figures"');
    expect(aside).not.toContain(messages.Car.unknownNotice);
    // The wrapper sits in the masthead, with the form first and the car action after it.
    expect(at(html, 'data-testid="home-panel"')).toBeLessThan(at(html, '<div class="_aside_'));
    expect(at(aside, 'data-testid="home-search"')).toBeLessThan(at(aside, 'data-testid="home-car-action"'));
  });

  it('keeps the unknown-car notice outside the wrapper, before the headline', async () => {
    const html = await renderHome('unknown');
    const aside = asideOf(html);

    expect(html).toContain(messages.Car.unknownNotice);
    expect(at(html, messages.Car.unknownNotice)).toBeLessThan(at(html, '<div class="_aside_'));
    expect(aside).not.toContain(messages.Car.unknownNotice);
  });

  it('has no wrapper when the catalogue has no category, since it has neither form nor car action', async () => {
    const html = await renderHome(null, { tree: [], figures: null });
    expect(html).not.toContain('<div class="_aside_');
    expect(html).not.toContain('data-testid="home-car-action"');
  });
});

describe('the figures sentence on the page (ACs 21, 26, 27, 29)', () => {
  it('reads "N productos de M tiendas" in one paragraph in the masthead, numbers in bold', async () => {
    const html = await renderHome();
    expect(figuresOf(html)).toBe('50 productos de 4 tiendas');
    expect(html).toMatch(/data-testid="home-figures"[^>]*><strong[^>]*>50<\/strong> productos de <strong[^>]*>4<\/strong> tiendas<\/p>/);
    expect(at(html, 'data-testid="home-figures"')).toBeLessThan(at(html, messages.Home.categoriesHeading));
  });

  it('reads "N productos" with no shop when the read gives no shops figure (AC 26)', async () => {
    const html = await renderHome(null, catalogue({ products: 7, shops: null }));
    expect(figuresOf(html)).toBe('7 productos');
    expect(figuresOf(html)).not.toMatch(/tienda/i);
  });

  it('reads "1 producto" with the singular noun, with and without the shops figure (AC 27)', async () => {
    expect(figuresOf(await renderHome(null, catalogue({ products: 1, shops: null })))).toBe('1 producto');
    expect(figuresOf(await renderHome(null, catalogue({ products: 1, shops: 2 })))).toBe('1 producto de 2 tiendas');
  });

  it('never draws "1 tienda" or "0 tiendas" whatever the read gives (AC 27)', async () => {
    for (const shops of [null, 2, 9]) {
      const text = textOf(await renderHome(null, catalogue({ products: 3, shops })));
      expect(text).not.toMatch(/(^|\D)[01] tienda/);
    }
  });

  it('formats a large figure as the tile and the all-catalogue link format theirs (AC 31)', async () => {
    const html = await renderHome(null, catalogue({ products: 12345, shops: 1234 }));
    expect(figuresOf(html)).toBe('12.345 productos de 1234 tiendas');
    expect(html).toMatch(/data-testid="home-all-count">12\.345 productos</);
  });

  it('draws the same figures and tile counts for no car, a recognised car and an unrecognised car (AC 29)', async () => {
    const counts = (html: string) => [...html.matchAll(/data-testid="(?:home-all-count|category-tile-count)"[^>]*>([^<]*)</g)].map(([, text]) => text);
    const none = await renderHome();
    const recognised = await renderHome(CAR);
    const unrecognised = await renderHome('unknown');
    expect(figuresOf(recognised)).toBe(figuresOf(none));
    expect(figuresOf(unrecognised)).toBe(figuresOf(none));
    expect(counts(none).length).toBeGreaterThan(3);
    expect(counts(recognised)).toEqual(counts(none));
    expect(counts(unrecognised)).toEqual(counts(none));
  });
});

describe('the steps on the page (ACs 37, 39)', () => {
  it('draws the section after the tiles with the three titles and the financing link', async () => {
    const html = await renderHome();
    const steps = html.slice(at(html, 'data-testid="home-steps"'));
    for (const key of ['step1Title', 'step2Title', 'step3Title', 'step1Body', 'step2Body', 'step3Body'] as const) {
      expect(steps).toContain(messages.Home[key]);
    }
    expect(steps).toMatch(new RegExp(`data-testid="home-funding-link"[^>]*>${messages.Footer.funding}<`));
    const link = anchors(html).find(({ testId }) => testId === 'home-funding-link');
    expect(link?.href).toBe('/como-nos-financiamos');
  });
});

describe('what the page says (AC 32)', () => {
  const FORBIDDEN = /comparados|siempre actualizado|tiempo real|popular|más vendidos|los mejores|recomendados/i;
  const SHIPPING_COST = /gastos de envío|coste de envío|costes de envío|envío gratis|portes/i;

  it('catches each forbidden word, so the scan can fail', () => {
    for (const bad of ['Productos comparados', 'Siempre actualizado', 'en TIEMPO REAL', 'los más populares', 'Más vendidos', 'Los mejores precios', 'Recomendados']) {
      expect(FORBIDDEN.test(bad), bad).toBe(true);
    }
    for (const bad of ['Gastos de envío incluidos', 'Envío gratis', 'sin portes']) {
      expect(SHIPPING_COST.test(bad), bad).toBe(true);
    }
  });

  it('is free of the forbidden words and of any shipping cost in the Home strings', () => {
    const strings = Object.values(messages.Home);
    for (const text of strings) {
      expect(text).not.toMatch(FORBIDDEN);
      expect(text).not.toMatch(SHIPPING_COST);
    }
  });

  it.each([
    ['no car', null],
    ['a recognised car', CAR],
    ['an unrecognised car', 'unknown' as const],
  ] satisfies [string, Car][])('is free of them in the rendered text with %s', async (_label, car) => {
    const text = textOf(await renderHome(car));
    expect(text).not.toMatch(FORBIDDEN);
    expect(text).not.toMatch(SHIPPING_COST);
  });
});

describe('the page reads through the one catalogue call (ACs 36, 53, 54)', () => {
  it('rejects when the catalogue read rejects, so the error page answers and not a page with a wrong figure (AC 36)', async () => {
    hoisted.read.mockRejectedValue(new Error('read failed'));
    startRequest();
    const { default: HomePage } = await import('@/app/(public)/page');
    await expect(HomePage()).rejects.toThrow('read failed');
  });

  it('calls the catalogue read once and never opens the database itself (AC 54)', async () => {
    await renderHome();
    expect(hoisted.read).toHaveBeenCalledTimes(1);
    expect(hoisted.dbOpened).not.toHaveBeenCalled();
  });

  it('reads no cookie and writes no log line, whatever the car (AC 53)', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const car of [null, CAR, 'unknown'] as Car[]) await renderHome(car);
    expect(hoisted.cookies).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
