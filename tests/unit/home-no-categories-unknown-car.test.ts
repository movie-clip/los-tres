import { describe, expect, it, vi } from 'vitest';

// The empty home (no public category) opened with an unrecognised car: the demo data always has
// categories, so the state is reached by a render with the catalogue read mocked empty. The car notice
// still shows above the one h1, the empty state shows, and no hero search form renders.
//
// S17.4 ACs 33 and 54: nothing of the new blocks is drawn on this page either (no car action, no figures,
// no steps), and the new reads are mocked, so no query reaches the database.

const hoisted = vi.hoisted(() => ({
  read: vi.fn(async () => ({ tree: [], figures: null })),
  carProps: vi.fn(async () => ({
    car: null,
    unrecognised: 'no-existe',
    cochePresent: true,
    options: [],
    links: { select: '/mi-coche', change: null, remove: null },
    strings: { dialog: {} },
  })),
  dbOpened: vi.fn(),
}));

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock('@/server/car/context', async () => {
  const state = await import('@/server/car/state');
  return {
    getCarContext: async () => ({ state: 'unrecognised', raw: 'no-existe', path: null }),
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

describe('home page with no public category and an unrecognised car', () => {
  it('shows the notice before the single h1, the empty state, and no search form', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { default: HomePage } = await import('@/app/(public)/page');
    const html = renderToStaticMarkup(await HomePage());
    expect(html).toContain('unknownNotice');
    expect(html).toContain('data-testid="category-empty"');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toContain('<form');
    expect(html.indexOf('unknownNotice')).toBeLessThan(html.indexOf('<h1'));
  });

  it('draws no car action, no figures and no steps, and never opens the database (ACs 33, 54)', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { default: HomePage } = await import('@/app/(public)/page');
    const html = renderToStaticMarkup(await HomePage());
    for (const absent of ['home-car-action', 'home-car-select', 'home-figures', 'home-steps', 'home-funding-link', 'home-catalogue', 'home-department']) {
      expect(html, absent).not.toContain(absent);
    }
    expect(hoisted.read).toHaveBeenCalled();
    expect(hoisted.dbOpened).not.toHaveBeenCalled();
  });
});
