import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// AC 38 and D-8: the header box hides only where the page owns a search form. A home page with
// no public category renders no hero form, so it must render no page marker either, and the
// header box (whose hide rule keys on that marker) stays shown. The demo data always has
// categories, so this state is reached by a render with the catalogue read mocked empty.
//
// S17.4 ACs 33 and 54: the empty page is today's page exactly (the headline, the tagline and the
// "preparing the catalogue" card), with no search form, no car action, no figures and no steps; and
// the home's two new reads are mocked here, so nothing in this file can reach the database.

const hoisted = vi.hoisted(() => ({
  read: vi.fn(async () => ({ tree: [], figures: null })),
  carProps: vi.fn(async () => ({
    car: null,
    unrecognised: null,
    cochePresent: false,
    options: [],
    links: { select: '/mi-coche', change: null, remove: null },
    strings: { dialog: {} },
  })),
  dbOpened: vi.fn(),
  oil: vi.fn(async () => null),
}));

// S19.8 AC 31: with no public category the oil-change reader is never called.
vi.mock('@/server/catalogue/oil-change', () => ({ getOilChange: hoisted.oil }));

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));
// S5.7: the page reads the selected car (request headers). Outside a request there are none: no car.
vi.mock('@/server/car/context', async () => {
  const state = await import('@/server/car/state');
  return {
    getCarContext: async () => ({ state: 'none', path: null }),
    openedWithCoche: state.openedWithCoche,
    selectedSlug: state.selectedSlug,
  };
});
vi.mock('@/server/catalogue/home-catalogue', () => ({
  getHomeCatalogue: hoisted.read,
}));
// S17.4: the page reads the header's car props for its car action; no vehicles read here.
vi.mock('@/app/PublicChrome', () => ({
  getCarControlProps: hoisted.carProps,
}));
// A read the mocks above do not cover would open the database: that fails the test by name.
vi.mock('@/db/client', () => ({
  getDb: () => {
    hoisted.dbOpened();
    throw new Error('the empty home reached the database');
  },
  closeDb: async () => undefined,
}));

describe('home page with no public category (AC 38)', () => {
  it('renders the empty state and no search form, so no page marker hides the header box', async () => {
    const { default: HomePage } = await import('@/app/(public)/page');
    const html = renderToStaticMarkup(await HomePage());
    expect(html).toContain('data-testid="category-empty"');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('data-search-page');
  });

  it('is the only marker source: the marker is set by the page-owning form only', async () => {
    const { SearchForm } = await import('@/components/SearchForm');
    const base = {
      action: '/buscar',
      formLabel: 'Buscar',
      fieldLabel: 'Buscar un producto',
      button: 'Buscar',
      hint: null,
      value: null,
    };
    const hero = renderToStaticMarkup(createElement(SearchForm, { ...base, variant: 'hero' }));
    const header = renderToStaticMarkup(createElement(SearchForm, { ...base, variant: 'header' }));
    expect(hero).toContain('data-search-page');
    expect(header).not.toContain('data-search-page');
  });
});

describe('home page with no public category is exactly the empty page (S17.4 AC 33)', () => {
  it('draws the headline, the tagline and the card, in that order, and nothing of the new blocks', async () => {
    const { default: HomePage } = await import('@/app/(public)/page');
    const html = renderToStaticMarkup(await HomePage());
    const order = ['<h1', 'tagline', 'data-testid="category-empty"'].map((needle) => html.indexOf(needle));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain('>heading</h1>');
    expect(html).toContain('emptyHeading');
    expect(html).toContain('emptyBody');
    for (const absent of [
      'home-search',
      'home-car-action',
      'home-car-select',
      'home-car-change',
      'home-figures',
      'home-steps',
      'home-funding-link',
      'home-all-link',
      'home-catalogue',
      'home-department',
      'carHint',
      'stepsHeading',
      'figuresProducts',
      'figuresBoth',
    ]) {
      expect(html, absent).not.toContain(absent);
    }
    expect(html.match(/<h[1-6]\b/g)).toHaveLength(2);
  });

  it('is built from the mocked reads and the database is never opened (AC 54)', async () => {
    const { default: HomePage } = await import('@/app/(public)/page');
    hoisted.read.mockClear();
    hoisted.carProps.mockClear();
    renderToStaticMarkup(await HomePage());
    expect(hoisted.read).toHaveBeenCalledTimes(1);
    expect(hoisted.carProps).toHaveBeenCalledTimes(1);
    expect(hoisted.dbOpened).not.toHaveBeenCalled();
  });

  it('draws no oil-change block and never calls its reader, even with a car in the address (S19.8 AC 31)', async () => {
    const context = await import('@/server/car/context');
    const car = { state: 'selected', path: '/', vehicle: { id: 7, slug: 'coche-de-prueba' } };
    const spy = vi.spyOn(context, 'getCarContext').mockResolvedValue(car as never);
    const { default: HomePage } = await import('@/app/(public)/page');
    hoisted.oil.mockClear();
    const html = renderToStaticMarkup(await HomePage());
    expect(html).not.toContain('oil-change');
    expect(hoisted.oil).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
