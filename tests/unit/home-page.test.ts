import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXED_CATEGORY_TREE } from '@/db/category-tree';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { CAR_HEADER, PATH_HEADER } from '@/server/car/request';
import type { ActiveVehicle } from '@/server/car/vehicles';
import type { HomeCatalogue } from '@/server/catalogue/home-catalogue';
import type { OilChangeBlock } from '@/server/catalogue/oil-change-block';
import { OIL_CHANGE_PARTS, type OilChangePartKey } from '@/server/catalogue/oil-change-parts';

import messages from '../../messages/es-ES.json';
import { normaliseSpaces } from '../support/messages';
import { startRequest } from '../support/next-request';

// S19.3 (F1 to F7; S17.4 and S18.3 pins rewritten for the new home): the home page rendered whole, the
// real page with its inputs mocked at module boundaries. The catalogue read is a holder, so each test
// chooses the groups and the figures; the request headers carry the car the way the proxy sets it, and the
// real `getCarContext`, `getCarControlProps`, `selectedModelLabel`, `carLinks`, `withCar`, the hero form,
// the car line, the department cards and the steps run unmocked, over the real es-ES messages. A static
// render is the page without script. What this does not observe: the swap of the car actions to buttons and
// the dialog (J6), the layout (ux-review), and what the reads count (tests/integration/home-catalogue.test.ts).
// The new copy is asserted as literals of the approved UX spec (02-ux.md § Copy), not read from the file.

const hoisted = vi.hoisted(() => ({ read: vi.fn(), oil: vi.fn(), cookies: vi.fn(), dbOpened: vi.fn() }));

vi.mock('@/server/catalogue/home-catalogue', () => ({ getHomeCatalogue: hoisted.read }));
// S19.8: the oil-change reader is a holder; it resolves null (no block) unless a test gives it a block.
vi.mock('@/server/catalogue/oil-change', () => ({ getOilChange: hoisted.oil }));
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
// Seat León III 1.6 TDI: the headline names "León III", never the make or the engine.
const CAR = VEHICLE_CATALOGUE[0];
const UNKNOWN = 'coche-que-no-existe';

const NEUTRAL = '¿Qué necesita tu coche hoy?';
const WITH_CAR = '¿Qué necesita tu León III hoy?';
const PROMISE = 'Te decimos dónde sale más barato.';

type Group = HomeCatalogue['tree'][number];

const FIRST: Group = {
  slug: ROOT,
  name: FIXED_CATEGORY_TREE.name,
  productCount: 50,
  children: FIXED_CATEGORY_TREE.children.slice(0, 3).map((child, index) => ({
    slug: child.slug,
    name: child.name,
    productCount: index + 1,
  })),
};
const SECOND: Group = {
  slug: 'grupo-de-prueba',
  name: 'Grupo de prueba',
  productCount: 7,
  children: [
    { slug: 'categoria-nueva', name: 'Categoría nueva', productCount: 4 },
    { slug: 'categoria-nueva-dos', name: 'Categoría nueva dos', productCount: 3 },
  ],
};
const THIRD: Group = { slug: 'grupo-sin-categorias', name: 'Grupo sin categorías', productCount: 1, children: [] };

/** A read of these groups, with the figures the read gives for them (S18.3 sum, S19.3 groups). */
const world = (...tree: Group[]): HomeCatalogue => ({
  tree,
  figures: tree.length === 0 ? null : { products: tree.reduce((sum, group) => sum + group.productCount, 0), groups: tree.length },
});
const DEMO = world(FIRST);
const EMPTY: HomeCatalogue = { tree: [], figures: null };

beforeEach(() => {
  hoisted.read.mockReset();
  hoisted.read.mockResolvedValue(DEMO);
  hoisted.oil.mockReset();
  hoisted.oil.mockResolvedValue(null);
  hoisted.cookies.mockReset();
  hoisted.dbOpened.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

type Car = { slug: string } | 'unknown' | null;

async function renderHome(car: Car = null, read?: HomeCatalogue): Promise<string> {
  if (read !== undefined) hoisted.read.mockResolvedValue(read);
  startRequest(
    car === null ? {} : { [CAR_HEADER]: car === 'unknown' ? UNKNOWN : car.slug, [PATH_HEADER]: '/' },
  );
  const { default: HomePage } = await import('@/app/(public)/page');
  return renderToStaticMarkup(await HomePage());
}

const textOf = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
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
const headings = (html: string) =>
  (html.match(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/g) ?? []).map((h) => [/^<h([1-6])/.exec(h)?.[1], h.replace(/<[^>]+>/g, '')]);
const h1Of = (html: string) => textOf(/<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(html)?.[0] ?? '');
const sublineOf = (html: string) => /<p [^>]*data-testid="home-subline"[^>]*>([^<]*)<\/p>/.exec(html)?.[1] ?? null;
const cardCounts = (html: string) =>
  [...html.matchAll(/data-testid="home-department-count"[^>]*>([^<]*)</g)].map(([, text]) => text);
const allLinkText = (html: string) => textOf(/<a [^>]*data-testid="home-all-link"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? '');
/** Each card's markup, cut at the next card or at the end of the card list. */
const cards = (html: string) => {
  const list = html.slice(at(html, 'data-testid="home-catalogue"'));
  return list.split(/(?=<li [^>]*data-testid="home-department")/).slice(1);
};

describe('the headline over the car states (S19.3 F2: ACs 1 to 4, 12)', () => {
  it('reads the neutral question with no car, once, first in the hero', async () => {
    const html = await renderHome();
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(h1Of(html)).toBe(NEUTRAL);
    expect(at(html, 'data-testid="home-panel"')).toBeLessThan(at(html, '<h1'));
  });

  it('names the model and generation of a recognised car, never its make or engine (ACs 2, 9)', async () => {
    const html = await renderHome(CAR);
    expect(h1Of(html)).toBe(WITH_CAR);
    expect(h1Of(html)).not.toContain(CAR.make);
    expect(h1Of(html)).not.toContain(CAR.engine);
  });

  it('stays neutral with an unrecognised car, the notice above it in the hero (AC 3)', async () => {
    const html = await renderHome('unknown');
    expect(h1Of(html)).toBe(NEUTRAL);
    expect(at(html, 'data-testid="home-panel"')).toBeLessThan(at(html, messages.Car.unknownNotice));
    expect(at(html, messages.Car.unknownNotice)).toBeLessThan(at(html, '<h1'));
  });

  it('stays neutral on an empty catalogue even with a recognised car, the tagline as its subline (AC 12)', async () => {
    const html = await renderHome(CAR, EMPTY);
    expect(h1Of(html)).toBe(NEUTRAL);
    expect(sublineOf(html)).toBe(messages.Home.tagline);
    expect(html).toContain('data-testid="category-empty"');
    for (const absent of ['<form', 'home-car-action', 'home-catalogue', 'home-steps', 'home-all-link']) {
      expect(html, absent).not.toContain(absent);
    }
    expect(textOf(html)).not.toMatch(/(^|\D)\d[\d.]* productos?\b/);
    expect(headings(html).map(([level]) => level)).toEqual(['1', '2']);
  });
});

describe('the subline and the number format (S19.3 F1: ACs 6 to 10)', () => {
  it('sits under the h1 and above the search box', async () => {
    const html = await renderHome();
    const order = [at(html, '</h1>'), at(html, 'data-testid="home-subline"'), at(html, 'data-testid="home-search"')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('says nothing about departments with exactly one group (AC 8)', async () => {
    expect(sublineOf(await renderHome())).toBe(`50 productos. ${PROMISE}`);
    expect(sublineOf(await renderHome(null, world({ ...FIRST, productCount: 1 })))).toBe(`1 producto. ${PROMISE}`);
  });

  it('counts the products and the departments with two or more groups (AC 7)', async () => {
    expect(sublineOf(await renderHome(null, world(FIRST, SECOND)))).toBe(`57 productos en 2 departamentos. ${PROMISE}`);
    expect(sublineOf(await renderHome(null, world(FIRST, SECOND, THIRD)))).toBe(`58 productos en 3 departamentos. ${PROMISE}`);
  });

  it.each([
    [999, '999'],
    [1000, '1.000'],
    [2166, '2.166'],
    [12345, '12.345'],
  ])('writes %i as "%s" in the subline, on the card and in "Ver todo" alike (AC 9)', async (n, text) => {
    const html = await renderHome(null, world({ ...FIRST, productCount: n }));
    expect(sublineOf(html)).toBe(`${text} productos. ${PROMISE}`);
    expect(cardCounts(html)).toEqual([`${text} productos`]);
    expect(allLinkText(html)).toBe(`Ver todo ${text} productos`);
  });

  it('groups a four-digit total over several groups too', async () => {
    const html = await renderHome(null, world({ ...FIRST, productCount: 999 }, { ...SECOND, productCount: 1167 }));
    expect(sublineOf(html)).toBe(`2.166 productos en 2 departamentos. ${PROMISE}`);
    expect(cardCounts(html)).toEqual(['999 productos', '1.167 productos']);
  });

  it('never writes "1 departamento" or "1 departamentos", whatever the number of groups (AC 8)', async () => {
    for (const read of [world(FIRST), world(THIRD), world(FIRST, SECOND), world(FIRST, SECOND, THIRD)]) {
      expect(textOf(await renderHome(null, read))).not.toMatch(/(^|\D)1 departamentos?\b/);
    }
  });

  it('makes N the sum of the cards and G the number of cards (AC 10)', async () => {
    const html = await renderHome(null, world(FIRST, SECOND, THIRD));
    const sum = cardCounts(html).reduce((total, text) => total + Number(/^([\d.]+)/.exec(text)?.[1].replace(/\./g, '')), 0);
    const [, n, g] = /^([\d.]+) productos en (\d+) departamentos\./.exec(sublineOf(html) ?? '') ?? [];
    expect(Number(n)).toBe(sum);
    expect(Number(g)).toBe(cards(html).length);
  });

  it('draws the same counts for no car, a recognised car and an unrecognised car (AC 33)', async () => {
    const counts = (html: string) => [sublineOf(html), allLinkText(html), ...cardCounts(html)];
    const none = counts(await renderHome(null, world(FIRST, SECOND)));
    expect(counts(await renderHome(CAR, world(FIRST, SECOND)))).toEqual(none);
    expect(counts(await renderHome('unknown', world(FIRST, SECOND)))).toEqual(none);
  });
});

describe('the department cards (S19.3 F4, F5: ACs 25 to 29, 32, 37)', () => {
  it('holds, in order: the hero, the catalogue heading, the cards, then the steps, once', async () => {
    const html = await renderHome();
    const order = [
      at(html, 'data-testid="home-car-action"'),
      at(html, '>Explora el catálogo</h2>'),
      at(html, 'data-testid="home-catalogue"'),
      at(html, 'data-testid="home-steps"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html.match(/data-testid="home-steps"/g)).toHaveLength(1);
  });

  it('names the card list by the catalogue heading', async () => {
    const html = await renderHome();
    const id = /<h2 [^>]*id="([^"]+)"[^>]*>Explora el catálogo<\/h2>/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toMatch(new RegExp(`<ul [^>]*aria-labelledby="${id}"[^>]*data-testid="home-catalogue"`));
  });

  it('has one h1, the catalogue h2, one h3 per department and the steps h2, and nothing else as a heading (AC 37)', async () => {
    expect(headings(await renderHome(null, world(FIRST, SECOND)))).toEqual([
      ['1', NEUTRAL],
      ['2', 'Explora el catálogo'],
      ['3', FIRST.name],
      ['3', SECOND.name],
      ['2', messages.Home.stepsHeading],
    ]);
  });

  it('draws one card per group in the order read, each head to its group page with its own count (ACs 25, 26)', async () => {
    const html = await renderHome(null, world(SECOND, FIRST));
    const [second, first] = cards(html);
    expect(cards(html)).toHaveLength(2);
    expect(second).toContain(`>${SECOND.name}</h3>`);
    expect(first).toContain(`>${FIRST.name}</h3>`);
    expect(anchors(second).find(({ testId }) => testId === 'home-department-link')?.href).toBe(`/categoria/${SECOND.slug}`);
    expect(anchors(first).find(({ testId }) => testId === 'home-department-link')?.href).toBe(`/categoria/${ROOT}`);
    expect(cardCounts(html)).toEqual(['7 productos', '50 productos']);
  });

  it('lists as chips exactly the categories read, in their order, each to its page, named "Categorías de" its group (ACs 27, 28)', async () => {
    const html = await renderHome(null, world(FIRST, SECOND));
    const [first, second] = cards(html);
    const chips = (card: string) => anchors(card).filter(({ testId }) => testId === 'home-department-chip').map(({ href }) => href);
    expect(chips(first)).toEqual(FIRST.children.map(({ slug }) => `/categoria/${slug}`));
    expect(chips(second)).toEqual(['/categoria/categoria-nueva', '/categoria/categoria-nueva-dos']);
    expect(second).toContain(`aria-label="Categorías de ${SECOND.name}"`);
    expect(textOf(first)).toContain(FIRST.children.map(({ name }) => name).join(' '));
  });

  it('draws a group with no category as its head alone among several (AC 27)', async () => {
    const [, , third] = cards(await renderHome(null, world(FIRST, SECOND, THIRD)));
    expect(third).toContain(`>${THIRD.name}</h3>`);
    expect(third).toMatch(/data-testid="home-department-count"[^>]*>1 producto</);
    expect(third).not.toContain('home-department-chip');
    expect(third.match(/<ul\b/g) ?? []).toHaveLength(0);
  });

  it('draws the generic drawing on every card, also for a group addressed like an oil category (AC 29)', async () => {
    const oilNamedGroup: Group = { ...SECOND, slug: 'aceite-de-motor', name: 'Aceite de motor' };
    const html = await renderHome(null, world(FIRST, oilNamedGroup));
    expect(html.match(/data-illustration="generic"/g)).toHaveLength(2);
    expect(html.match(/data-illustration="/g)).toHaveLength(2);
  });

  it('draws "Ver todo" with exactly one group, to that group page with its count (F5, AC 32)', async () => {
    const html = await renderHome();
    expect(anchors(html).find(({ testId }) => testId === 'home-all-link')?.href).toBe(`/categoria/${ROOT}`);
    expect(allLinkText(html)).toBe('Ver todo 50 productos');
    expect(at(html, '>Explora el catálogo</h2>')).toBeLessThan(at(html, 'data-testid="home-all-link"'));
    expect(at(html, 'data-testid="home-all-link"')).toBeLessThan(at(html, 'data-testid="home-catalogue"'));
    // One group with no category keeps its link and its card.
    const bare = await renderHome(null, world({ ...FIRST, children: [] }));
    expect(allLinkText(bare)).toBe('Ver todo 50 productos');
    expect(cards(bare)).toHaveLength(1);
  });

  it('draws no "Ver todo" with two or three groups (F5, AC 32)', async () => {
    for (const read of [world(FIRST, SECOND), world(FIRST, SECOND, THIRD)]) {
      const html = await renderHome(null, read);
      expect(html).not.toContain('home-all-link');
      expect(textOf(html)).not.toContain('Ver todo');
    }
  });

  it('draws no product card, no product link, no brand or viscosity link, no car-fitted count and no demo notice (ACs 30, 40)', async () => {
    const html = await renderHome();
    expect(anchors(html).filter(({ href }) => href.startsWith('/producto/'))).toEqual([]);
    expect(html).not.toMatch(/data-testid="(product-card|listing-group|fit-mark|category-summary|demo-notice)"/);
    expect(html).not.toMatch(/[?&](marca|viscosidad|volumen|acea|orden)=/);
    expect(html).not.toContain(messages.Fit.markFits);
    expect(html).not.toContain('role="note"');
  });
});

describe('the hero search box on the page (S19.3 F6: ACs 14 to 16, 18)', () => {
  it('is the native search form with the hidden label, the placeholder, the button and the hint', async () => {
    const html = await renderHome();
    const form = /<form [^>]*>/.exec(html)?.[0] ?? '';
    expect(form).toMatch(/role="search"/);
    expect(form).toMatch(/method="get"/);
    expect(form).toMatch(/action="\/buscar"/);
    expect(form).toMatch(/data-search-page=""/);
    expect(form).toMatch(/data-testid="home-search"/);
    const field = /<input [^>]*type="search"[^>]*>/.exec(html)?.[0] ?? '';
    expect(field).toContain('name="q"');
    expect(field).toContain('placeholder="aceite 5W-30, filtro…"');
    expect(html).toContain(`>${messages.Home.searchLabel}</label>`);
    expect(html).toContain(`>${messages.Home.searchButton}<`);
    expect(html).toContain(`>${messages.Home.searchHint}<`);
    expect(html).not.toMatch(/<input [^>]*name="coche"/);
    expect(html).not.toMatch(/<kbd/);
  });

  it('carries a recognised car as one hidden field (AC 14)', async () => {
    const html = await renderHome(CAR);
    expect(html.match(new RegExp(`<input type="hidden" name="coche" value="${CAR.slug}"/>`, 'g'))).toHaveLength(1);
  });
});

describe('the car line on the page (S19.3 F7: ACs 21 to 24)', () => {
  it('with no car: the select action and the hint, no "Tu coche" label and no browse link', async () => {
    const html = await renderHome();
    const action = html.slice(at(html, 'data-testid="home-car-action"'), at(html, '>Explora el catálogo</h2>'));
    expect(action).toMatch(new RegExp(`data-testid="home-car-select"[^>]*>(<span[^>]*></span>)?<span>${messages.Car.select}</span>`));
    expect(action).toContain(`>${messages.Home.carHint}<`);
    expect(textOf(action)).not.toContain(messages.Car.groupLabel);
    expect(action).not.toContain('home-car-browse');
    expect(action).not.toContain('home-car-change');
  });

  it('with a car: its full name and "Cambiar", to the picker at the car without script, and no hint, label or browse link', async () => {
    const html = await renderHome(CAR);
    const action = html.slice(at(html, 'data-testid="home-car-action"'), at(html, '>Explora el catálogo</h2>'));
    expect(action).toMatch(/data-testid="home-car-name"[^>]*>Seat León III 1\.6 TDI</);
    expect(action).toContain(`aria-label="${messages.Car.changeLabel}"`);
    expect(action).toMatch(new RegExp(`data-testid="home-car-change"[^>]*>${messages.Car.change}<`));
    expect(action).not.toContain(messages.Home.carHint);
    expect(textOf(action)).not.toContain(messages.Car.groupLabel);
    expect(html).not.toContain('home-car-browse');
    expect(html).not.toContain('home-car-select');
    expect(html).not.toContain(messages.Car.removeLabel);
    const change = new URL(anchors(html).find(({ testId }) => testId === 'home-car-change')?.href ?? '', 'http://h.invalid');
    expect(change.pathname).toBe('/mi-coche');
    expect(change.searchParams.get('marca')).toBe(CAR.makeSlug);
    expect(change.searchParams.get('modelo')).toBe(CAR.modelSlug);
    expect(change.searchParams.has('coche')).toBe(false);
  });

  it('with an unrecognised car: the no-car line', async () => {
    const html = await renderHome('unknown');
    const action = html.slice(at(html, 'data-testid="home-car-action"'));
    expect(action).toContain('home-car-select');
    expect(action).toContain(messages.Home.carHint);
    expect(html).not.toContain('home-car-name');
  });

  it('puts the controls in reading order with no positive tabindex (AC 38)', async () => {
    const html = await renderHome();
    const order = [
      at(html, 'type="search"'),
      at(html, 'type="submit"'),
      at(html, 'data-testid="home-car-select"'),
      at(html, 'data-testid="home-all-link"'),
      at(html, 'data-testid="home-department-link"'),
      at(html, 'data-testid="home-department-chip"'),
      at(html, 'data-testid="home-funding-link"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).not.toMatch(/tabindex="[1-9]/i);
  });
});

describe('the car stays off the server (S19.3 F3: ACs 5, 33)', () => {
  it('puts no coche in any link or field when no car is selected', async () => {
    const html = await renderHome(null, world(FIRST, SECOND));
    const links = anchors(html);
    expect(links.length).toBeGreaterThan(5);
    for (const { href } of links) expect(new URL(href, 'http://h.invalid').searchParams.has('coche'), href).toBe(false);
    expect(html).not.toMatch(/name="coche"/);
  });

  it('carries the car once and last in every link but the two picker actions, cards, chips and steps included', async () => {
    for (const read of [world(FIRST), world(SECOND, FIRST)]) {
      const html = await renderHome(CAR, read);
      const carried = anchors(html).filter(({ testId }) => testId !== 'home-car-change' && testId !== 'home-car-select');
      expect(carried.filter(({ testId }) => testId === 'home-department-chip').length).toBeGreaterThan(2);
      for (const { href } of carried) {
        const url = new URL(href, 'http://h.invalid');
        expect(url.searchParams.getAll('coche'), href).toEqual([CAR.slug]);
        expect([...url.searchParams.keys()].at(-1), href).toBe('coche');
      }
      expect(carried.find(({ testId }) => testId === 'home-funding-link')?.href).toBe(`/como-nos-financiamos?coche=${CAR.slug}`);
    }
  });

  it('carries no car in any link with an unrecognised car', async () => {
    const html = await renderHome('unknown');
    for (const { href } of anchors(html)) expect(new URL(href, 'http://h.invalid').searchParams.has('coche'), href).toBe(false);
  });

  it('calls the catalogue read once and never opens the database itself (AC 51)', async () => {
    await renderHome(CAR);
    expect(hoisted.read).toHaveBeenCalledTimes(1);
    expect(hoisted.dbOpened).not.toHaveBeenCalled();
  });

  it('reads no cookie and writes no log line, whatever the car', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const car of [null, CAR, 'unknown'] as Car[]) await renderHome(car);
    expect(hoisted.cookies).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('rejects when the catalogue read rejects, so the error page answers and not a page with a wrong count', async () => {
    hoisted.read.mockRejectedValue(new Error('read failed'));
    startRequest();
    const { default: HomePage } = await import('@/app/(public)/page');
    await expect(HomePage()).rejects.toThrow('read failed');
  });
});

describe('the figures sentence is gone (S19.3 AC 41, Q-7)', () => {
  it.each([
    ['no car', null],
    ['a recognised car', CAR],
    ['an unrecognised car', 'unknown' as const],
  ] as const)('draws no figures sentence and no shops figure with %s', async (_state, car) => {
    const html = await renderHome(car);
    expect(html).not.toContain('data-testid="home-figures"');
    expect(textOf(html)).not.toMatch(/(^|\D)\d+ tiendas?\b/);
  });
});

describe('the oil-change block on the page (S19.8 target 10: ACs 27 to 33)', () => {
  const product = (n: number, volumeMl: number | null = null) => ({
    slug: `producto-${n}`,
    title: `DEMO Producto ${n}`,
    volumeMl,
    offer: { offerId: 100 + n, priceCents: 1000 + n, shopName: `Tienda ${n}` },
  });
  const block = (missing: OilChangePartKey[] = []): OilChangeBlock => ({
    parts: OIL_CHANGE_PARTS.map(({ key, categorySlug }, index) => ({
      key,
      categorySlug,
      hasPublicPage: key !== 'cabin-filter',
      product: missing.includes(key) ? null : product(index + 1, key === 'oil' ? 4000 : null),
    })),
    sum: missing.length === 0 ? { state: 'sum', sumCents: 5015, shopCount: 3 } : { state: 'missing' },
  });

  it.each([
    ['no car', null],
    ['an unrecognised car', 'unknown' as const],
  ] satisfies [string, Car][])('draws no block and never calls the reader with %s', async (_label, car) => {
    hoisted.oil.mockResolvedValue(block());
    const html = await renderHome(car);
    expect(html).not.toContain('data-testid="oil-change"');
    expect(hoisted.oil).not.toHaveBeenCalled();
  });

  it('calls the reader with the vehicle id and the home tree for a recognised car', async () => {
    await renderHome(CAR);
    expect(hoisted.oil).toHaveBeenCalledTimes(1);
    expect(hoisted.oil).toHaveBeenCalledWith(1, DEMO.tree);
  });

  it('draws nothing of the block when the reader resolves null, the rest of the home unchanged', async () => {
    const html = await renderHome(CAR);
    expect(html).not.toContain('oil-change');
    expect(html).toContain('data-testid="home-steps"');
    expect(textOf(html)).not.toContain(messages.Home.oilChangeNote);
  });

  it('sits between the catalogue and the steps, its heading naming the model, with the sum and the note', async () => {
    hoisted.oil.mockResolvedValue(block());
    const html = await renderHome(CAR);
    const order = [at(html, 'data-testid="home-catalogue"'), at(html, 'data-testid="oil-change"'), at(html, 'data-testid="home-steps"')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toMatch(/data-testid="oil-change-heading"[^>]*>Cambio de aceite para tu León III</);
    const text = normaliseSpaces(textOf(html));
    expect(text).toContain('Aceite de motor');
    expect(text).toContain('Filtro de habitáculo');
    expect(text).toContain('Volumen: 4 L');
    expect(text).toContain('50,15 €');
    expect(text).toContain('Suma de las 5 piezas · una unidad de cada una, en 3 tiendas');
    expect(text).toContain(messages.Home.oilChangeNote);
    expect(normaliseSpaces(html)).toContain('aria-label="Aceite de motor: 10,01 € en Tienda 1"');
  });

  it('keeps the car on the product links and leaves it off the /go anchors', async () => {
    hoisted.oil.mockResolvedValue(block());
    const html = await renderHome(CAR);
    const go = anchors(html).filter(({ testId }) => testId === 'oil-change-shop-link');
    expect(go.map(({ href }) => href)).toEqual(['/go/101', '/go/102', '/go/103', '/go/104', '/go/105']);
    const products = anchors(html).filter(({ testId }) => testId === 'oil-change-product-link');
    expect(products[0].href).toBe(`/producto/producto-1?coche=${CAR.slug}`);
  });

  it('draws an empty slot with its category link only when the category has a page, and the missing line', async () => {
    hoisted.oil.mockResolvedValue(block(['fuel-filter', 'cabin-filter']));
    const html = await renderHome(CAR);
    const slots = anchors(html).filter(({ testId }) => testId === 'oil-change-slot-link');
    expect(slots.map(({ href }) => href)).toEqual([`/categoria/filtros-de-combustible?coche=${CAR.slug}`]);
    expect(html).toContain(messages.Home.oilChangeMissing);
    expect(html).not.toContain('oil-change-sum-amount');
  });
});

describe('the steps on the page (S17.4 ACs 37, 39; S19.3 AC 39)', () => {
  it('draws the section after the cards with the three titles and the financing link', async () => {
    const html = await renderHome();
    const steps = html.slice(at(html, 'data-testid="home-steps"'));
    expect(at(html, 'data-testid="home-catalogue"')).toBeLessThan(at(html, 'data-testid="home-steps"'));
    for (const key of ['step1Title', 'step2Title', 'step3Title', 'step1Body', 'step2Body', 'step3Body'] as const) {
      expect(steps).toContain(messages.Home[key]);
    }
    expect(steps).toMatch(new RegExp(`data-testid="home-funding-link"[^>]*>${messages.Footer.funding}<`));
    expect(anchors(html).find(({ testId }) => testId === 'home-funding-link')?.href).toBe('/como-nos-financiamos');
  });
});

describe('what the page says (S17.4 AC 32)', () => {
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
    for (const text of Object.values(messages.Home)) {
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
