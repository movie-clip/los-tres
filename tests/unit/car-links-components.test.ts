import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { CategoryEmpty } from '@/components/CategoryEmpty';
import { SearchForm, type SearchFormProps } from '@/components/SearchForm';
import { SiteHeader } from '@/components/SiteHeader';
import type { BrowsePanel } from '@/server/catalogue/browse-panel';

// S5.7 T5.7.5 (AC 43, 44, 46, 47): the shared components receive finished car values and draw
// them as plain anchors and one hidden `coche` field. They never import withCar themselves.

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => `t:${key}`,
}));

// S20.8 T6: the 404's one data read, the capped public tree; null draws no panel.
const panelHolder: { current: BrowsePanel | null } = { current: null };
vi.mock('@/server/catalogue/browse-tree', () => ({ getBrowsePanel: async () => panelHolder.current }));

const SLUG = 'seat-leon-iii-2012-2020-1-6-tdi-105cv';
const VARIANTS: SearchFormProps['variant'][] = ['hero', 'page', 'header', 'bar'];

const search = (props: Partial<SearchFormProps> = {}) =>
  renderToStaticMarkup(
    createElement(SearchForm, {
      variant: 'hero',
      action: '/buscar',
      formLabel: 'Buscar',
      fieldLabel: 'Buscar un producto',
      button: 'Buscar',
      hint: null,
      value: null,
      ...props,
    }),
  );

const hiddenInputs = (html: string) => html.match(/<input\b[^>]*type="hidden"[^>]*>/g) ?? [];

describe('SearchForm car field (S5.7, AC 44, 46)', () => {
  it.each(VARIANTS)('renders exactly one hidden coche input with the slug in the %s variant', (variant) => {
    const hidden = hiddenInputs(search({ variant, car: SLUG }));
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toMatch(/name="coche"/);
    expect(hidden[0]).toContain(`value="${SLUG}"`);
  });

  it.each(VARIANTS)('renders no hidden input when car is null in the %s variant', (variant) => {
    expect(hiddenInputs(search({ variant, car: null }))).toHaveLength(0);
    expect(search({ variant, car: null })).not.toContain('coche');
  });

  it.each(VARIANTS)('renders no hidden input when car is omitted in the %s variant', (variant) => {
    expect(search({ variant })).not.toContain('coche');
  });

  it('escapes the slug', () => {
    const html = search({ car: '"><script>x()</script>' });
    expect(html).not.toContain('<script>');
    expect(hiddenInputs(html)).toHaveLength(1);
  });

  it('keeps the car field out of the visible term field', () => {
    const html = search({ variant: 'page', value: 'filtro', car: SLUG });
    expect(html.match(/name="q"/g)).toHaveLength(1);
    expect(html.match(/name="coche"/g)).toHaveLength(1);
  });
});

describe('home links as plain anchors (S5.7, AC 43, 46)', () => {
  const header = (homeHref: string) =>
    renderToStaticMarkup(createElement(SiteHeader, { siteName: 'Sitio', search: null, homeHref, themeLabel: 'TEMA' }));
  const empty = (homeHref?: string) =>
    renderToStaticMarkup(
      createElement(CategoryEmpty, {
        heading: 'h',
        body: 'b',
        homeLabel: 'Volver',
        ...(homeHref === undefined ? {} : { homeHref }),
      }),
    );

  it('SiteHeader: the site name links to homeHref, and with no car prop the slot is empty', () => {
    expect(header(`/?coche=${SLUG}`)).toMatch(
      new RegExp(`<a [^>]*data-testid="site-header-link"[^>]*href="/\\?coche=${SLUG}"[^>]*>Sitio</a>`),
    );
    expect(header('/')).toMatch(/<a [^>]*data-testid="site-header-link"[^>]*href="\/"[^>]*>Sitio</);
    expect(header('/')).not.toContain('coche');
    // The slot keeps its place on the picker page, which passes no car control (S20.3).
    expect(header('/')).toMatch(/<\/a><div class="[^"]*"><\/div><button /);
  });

  it('CategoryEmpty: the home link is homeHref, "/" when omitted', () => {
    expect(empty(`/?coche=${SLUG}`)).toMatch(new RegExp(`<a\\b[^>]*href="/\\?coche=${SLUG}"[^>]*>Volver</a>`));
    expect(empty()).toMatch(/<a\b[^>]*href="\/"[^>]*>Volver<\/a>/);
    expect(empty()).not.toContain('coche');
  });

  const PANEL: BrowsePanel = {
    groups: [
      { slug: 'grupo-a', name: 'Grupo A', productCount: 5, children: [{ slug: 'cat-a1', name: 'Cat A1', productCount: 3 }] },
      { slug: 'grupo-b', name: 'Grupo B', productCount: 2, children: [] },
    ],
    more: true,
  };
  const notFound = async (carSlug: string | null, panel: BrowsePanel | null) => {
    panelHolder.current = panel;
    const { NotFoundContent } = await import('@/components/NotFoundContent');
    return renderToStaticMarkup(await NotFoundContent({ carSlug }));
  };
  const hrefs = (html: string) => [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));

  it('NotFoundContent: with a car, the way home, every group and chip, browse-all and the box carry it (S20.8 T6, AC 9)', async () => {
    const html = await notFound(SLUG, PANEL);
    expect(hrefs(html)).toEqual([
      `/?coche=${SLUG}`,
      `/categoria/grupo-a?coche=${SLUG}`,
      `/categoria/cat-a1?coche=${SLUG}`,
      `/categoria/grupo-b?coche=${SLUG}`,
      `/?coche=${SLUG}`,
    ]);
    expect(html).toMatch(/<a\b[^>]*data-testid="browse-all"[^>]*>t:browseAll<\/a>/);
    expect(hiddenInputs(html)).toHaveLength(1);
    expect(hiddenInputs(html)[0]).toContain(`value="${SLUG}"`);
    expect(html).toMatch(/<form\b[^>]*action="\/buscar"/);
  });

  it('NotFoundContent: without a car every path is plain (S20.8 T6, AC 9)', async () => {
    const html = await notFound(null, PANEL);
    expect(hrefs(html)).toEqual(['/', '/categoria/grupo-a', '/categoria/cat-a1', '/categoria/grupo-b', '/']);
    expect(html).not.toContain('coche');
  });

  it('NotFoundContent: a null panel draws no h2 and no panel, and keeps the hero, the box and the way home (S20.8 T6, AC 8)', async () => {
    const html = await notFound(null, null);
    expect(html).not.toMatch(/<h2\b|browse-categories/);
    expect(html).toContain('t:heading');
    expect(html).toMatch(/<form\b[^>]*action="\/buscar"/);
    expect(hrefs(html)).toEqual(['/']);
  });

  it('NotFoundContent: no browse-all when the tree held 3 groups or fewer (S20.8, AC 6)', async () => {
    expect(await notFound(null, { ...PANEL, more: false })).not.toContain('browse-all');
  });

  it('none of the seven components imports next/link', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['SiteHeader', 'CategoryEmpty', 'NotFoundContent', 'SearchForm', 'SiteFooter', 'SearchBar', 'CarControl']) {
      const source = readFileSync(`src/components/${file}.tsx`, 'utf8');
      expect(source, file).not.toMatch(/from ['"]next\/link['"]/);
    }
  });

  // M2 (#339): next/link prefetches its target on view, hover and focus, so a /go link drawn with it
  // would load the redirect before any click. GoLink draws the /go links as plain anchors; ShopLine and the bar use it (S19.13).
  it.each(['GoLink', 'ShopLine', 'BestPriceBar'])('%s imports no next/link, so no /go link can be prefetched', async (file) => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(`src/components/${file}.tsx`, 'utf8');
    expect(source).not.toMatch(/from ['"]next\/link['"]/);
    expect(source).not.toMatch(/require\(['"]next\/link['"]\)/);
  });
});
