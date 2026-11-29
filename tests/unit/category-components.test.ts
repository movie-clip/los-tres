import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  BrandChips,
  NARROW_BRAND_CHIPS,
  VISIBLE_BRAND_CHIPS,
  splitOverflow,
  type BrandChip,
} from '@/components/BrandChips';
import { VISIBLE_FILTER_OPTIONS_BAR, VISIBLE_FILTER_OPTIONS_COLUMN } from '@/components/CategoryFilters';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { CategoryResultsPanel } from '@/components/CategoryResultsPanel';
import { CategorySort } from '@/components/CategorySort';
import { Pagination } from '@/components/Pagination';
import { ProductCard, type ProductCardProps } from '@/components/ProductCard';
import { ProductGrid } from '@/components/ProductGrid';
import { SubcategoryLinks } from '@/components/SubcategoryLinks';
import { FIXED_CATEGORY_TREE } from '@/db/category-tree';

// The listing components take finished strings and hrefs only (C-5). These
// cover the branches the e2e cannot reach with one page of demo data.

const card: ProductCardProps = {
  href: '/producto/uno',
  title: 'Filtro de aceite',
  brand: 'MarcaX',
  spec: null,
  priceFrom: 'Desde',
  price: '11,49 €',
  shopCount: '2 tiendas',
  illustration: null,
};

const render = (props: Partial<ProductCardProps> = {}) =>
  renderToStaticMarkup(createElement(ProductCard, { ...card, ...props }));

describe('ProductCard', () => {
  it('renders title, brand, "from" label, price and shop count under their testids', () => {
    const html = render();
    expect(html).toContain('data-testid="category-card"');
    expect(html).toMatch(/data-testid="card-title"[^>]*>Filtro de aceite</);
    expect(html).toContain('data-testid="card-brand">MarcaX<');
    expect(html).toContain('data-testid="card-price-from">Desde<');
    expect(html).toContain('data-testid="card-price">11,49 €<');
    expect(html).toContain('data-testid="card-shop-count">2 tiendas<');
  });

  it('renders no brand element, and no placeholder text, when the brand is null', () => {
    const html = render({ brand: null });
    expect(html).not.toContain('card-brand');
    expect(html).not.toMatch(/null|undefined/);
  });

  it('renders no "from" label when the product has one shop', () => {
    const html = render({ priceFrom: null, shopCount: '1 tienda' });
    expect(html).not.toContain('card-price-from');
    expect(html).toContain('data-testid="card-shop-count">1 tienda<');
    expect(html).toContain('data-testid="card-price"');
  });

  it('holds exactly one anchor, to the product page, and never a /go link', () => {
    const html = render();
    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(html).toContain('href="/producto/uno"');
    expect(html).not.toContain('/go/');
    expect(html).not.toMatch(/<button\b/);
  });

  it('never puts the title or the price in a paragraph (the .page p rule would mute them)', () => {
    const html = render();
    expect(html).not.toMatch(/<p\b/);
    expect(html).toMatch(/<h2\b[^>]*>.*Filtro de aceite.*<\/h2>/);
  });

  it('escapes markup in the title as text', () => {
    const html = render({ title: '<script>x()</script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('ProductGrid', () => {
  it('renders the cards in the order given, never sorting them', () => {
    const html = renderToStaticMarkup(
      createElement(ProductGrid, {
        cards: [
          { ...card, key: 'b', title: 'Segundo' },
          { ...card, key: 'a', title: 'Primero' },
        ],
      }),
    );
    expect(html.match(/data-testid="category-card"/g)).toHaveLength(2);
    expect(html.indexOf('Segundo')).toBeLessThan(html.indexOf('Primero'));
    expect(html).toMatch(/^<ul\b/);
  });
});

describe('Pagination', () => {
  const nav = (props: { previous: boolean; next: boolean }) =>
    renderToStaticMarkup(
      createElement(Pagination, {
        navLabel: 'Paginación',
        indicator: 'Página 2 de 3',
        previous: props.previous ? { href: '/categoria/x', label: 'Anterior' } : null,
        next: props.next ? { href: '/categoria/x?pagina=3', label: 'Siguiente' } : null,
      }),
    );

  it('renders both links, the indicator and an accessible nav name in the middle of the list', () => {
    const html = nav({ previous: true, next: true });
    expect(html).toContain('aria-label="Paginación"');
    expect(html).toContain('data-testid="pagination-indicator">Página 2 de 3<');
    expect(html).toContain('href="/categoria/x"');
    expect(html).toContain('href="/categoria/x?pagina=3"');
    expect(html).toContain('rel="prev"');
    expect(html).toContain('rel="next"');
  });

  it('renders no previous link on the first page', () => {
    const html = nav({ previous: false, next: true });
    expect(html).not.toContain('pagination-prev');
    expect(html).toContain('pagination-next');
  });

  it('renders no next link on the last page', () => {
    const html = nav({ previous: true, next: false });
    expect(html).not.toContain('pagination-next');
    expect(html).toContain('pagination-prev');
  });

  it('uses plain anchors: no button and no script', () => {
    const html = nav({ previous: true, next: true });
    expect(html).not.toMatch(/<button\b|<script\b/);
  });
});

describe('CategoryEmpty', () => {
  const html = renderToStaticMarkup(
    createElement(CategoryEmpty, { heading: 'Aún no hay', body: 'Vuelve pronto.', homeLabel: 'Volver' }),
  );

  it('renders the heading, the body and a link home', () => {
    expect(html).toContain('data-testid="category-empty"');
    expect(html).toContain('>Aún no hay</h2>');
    expect(html).toContain('Vuelve pronto.');
    expect(html).toMatch(/<a\b[^>]*href="\/"[^>]*>Volver<\/a>/);
  });

  it('renders no card, grid or pagination', () => {
    expect(html).not.toMatch(/category-card|<ul\b|pagination/);
  });
});

describe('ProductCard tile (S11.2)', () => {
  it.each([null, 'filtros-de-aire' as const])('renders an aria-hidden card-tile for illustration %s', (illustration) => {
    const html = render({ illustration });
    expect(html).toMatch(/<span[^>]*aria-hidden="true"[^>]*data-testid="card-tile"|<span[^>]*data-testid="card-tile"[^>]*aria-hidden="true"/);
    expect(html.match(/data-testid="card-tile"/g)).toHaveLength(1);
  });

  it('draws the illustration inside the tile only when one is given', () => {
    expect(render({ illustration: null })).not.toContain('<svg');
    expect(render({ illustration: 'aceite-de-motor' })).toContain('data-testid="category-illustration"');
  });

  it('keeps the title as the one link of the card, with or without an illustration', () => {
    for (const illustration of [null, 'filtros-de-aceite' as const]) {
      expect(render({ illustration }).match(/<a\b/g)).toHaveLength(1);
    }
  });
});

describe('ProductCard spec line (S11.4)', () => {
  it('renders the spec line after the title when there is one', () => {
    const html = render({ spec: 'Ref. OC-1234' });
    expect(html).toContain('data-testid="card-spec">Ref. OC-1234<');
    expect(html.indexOf('card-title')).toBeLessThan(html.indexOf('card-spec'));
  });

  it('renders no spec element, no empty line and no placeholder text when it is null', () => {
    const html = render({ spec: null });
    expect(html).not.toContain('card-spec');
    expect(html).not.toMatch(/null|undefined/);
  });

  it('reads brand, title, spec, price in that order', () => {
    const html = render({ spec: 'Ref. X' });
    expect(html.indexOf('card-brand')).toBeLessThan(html.indexOf('card-title'));
    expect(html.indexOf('card-title')).toBeLessThan(html.indexOf('card-spec'));
    expect(html.indexOf('card-spec')).toBeLessThan(html.indexOf('data-testid="card-price"'));
  });

  it('escapes markup in the spec as text', () => {
    const html = render({ spec: '<img src=x>' });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('CategoryEmpty action (S11.4)', () => {
  const withAction = renderToStaticMarkup(
    createElement(CategoryEmpty, {
      heading: 'Sin marca',
      body: 'Prueba otra.',
      action: { href: '/categoria/x', label: 'Quitar el filtro' },
    }),
  );

  it('renders the action as a plain anchor to the given path', () => {
    expect(withAction).toMatch(
      /<a\b[^>]*href="\/categoria\/x"[^>]*data-testid="category-empty-action"[^>]*>Quitar el filtro<\/a>/,
    );
    expect(withAction).not.toMatch(/<button\b/);
  });

  it('renders no home link when homeLabel is omitted', () => {
    expect(withAction).not.toContain('href="/"');
  });

  it('renders no action element when none is given', () => {
    const html = renderToStaticMarkup(
      createElement(CategoryEmpty, { heading: 'a', body: 'b', homeLabel: 'Volver' }),
    );
    expect(html).not.toContain('category-empty-action');
  });

  it('can carry the action and the home link together', () => {
    const html = renderToStaticMarkup(
      createElement(CategoryEmpty, {
        heading: 'a',
        body: 'b',
        homeLabel: 'Volver',
        action: { href: '/categoria/x', label: 'Quitar' },
      }),
    );
    expect(html).toContain('category-empty-action');
    expect(html).toMatch(/<a\b[^>]*href="\/"[^>]*>Volver<\/a>/);
  });
});

describe('BrandChips (S11.4)', () => {
  const chip = (n: number, selected = false): BrandChip => ({
    key: `m${n}`,
    href: `/categoria/x?marca=m${n}`,
    label: `Marca ${n}`,
    count: String(n),
    ariaLabel: `Marca ${n}: ${n} productos`,
    selected,
  });
  // BrandChips renders a narrow and a wide list (S11.6). These cases exercise one list, so the
  // narrow list is empty here and its block is cut from the markup; the two-list cases are the test lane's.
  const render = (props: { chips: BrandChip[]; more?: BrandChip[]; allSelected?: boolean }) =>
    renderToStaticMarkup(
      createElement(BrandChips, {
        groupLabel: 'Marca',
        all: { href: '/categoria/x', label: 'Todas las marcas', selected: props.allSelected ?? true },
        narrow: { chips: [], moreChips: [], moreLabel: '' },
        wide: {
          chips: props.chips,
          moreChips: props.more ?? [],
          moreLabel: `Más marcas (${(props.more ?? []).length})`,
        },
      }),
    ).replace(/<div[^>]*brand-chips-narrow.*?<\/ul><\/div>/s, '');

  it('keeps 8 chips in the row before the overflow', () => {
    expect(VISIBLE_BRAND_CHIPS).toBe(8);
  });

  it('labels the list by the visible group label', () => {
    const html = render({ chips: [chip(1), chip(2)] });
    const id = /<span id="([^"]+)"[^>]*>Marca<\/span>/.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`aria-labelledby="${id}"`);
  });

  it('puts "all brands" first, as a link', () => {
    const html = render({ chips: [chip(1), chip(2)] });
    expect(html.indexOf('brand-chip-all')).toBeLessThan(html.indexOf('data-testid="brand-chip"'));
    expect(html).toMatch(/<a\b[^>]*href="\/categoria\/x"[^>]*data-testid="brand-chip-all"/);
  });

  it('marks exactly the selected chip with aria-current', () => {
    const html = render({ chips: [chip(1), chip(2, true), chip(3)], allSelected: false });
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    const selected = /<a\b[^>]*aria-current="true"[^>]*>/.exec(html)?.[0] ?? '';
    expect(selected).toContain('href="/categoria/x?marca=m2"');
    expect(selected).toContain('aria-label="Marca 2: 2 productos"');
  });

  it('marks "all brands" and no other chip when no brand is selected', () => {
    const html = render({ chips: [chip(1), chip(2)] });
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(/<a\b[^>]*aria-current="true"[^>]*>/.exec(html)?.[0]).toContain('brand-chip-all');
  });

  it('marks no chip at all when none is selected, "all brands" included', () => {
    expect(render({ chips: [chip(1), chip(2)], allSelected: false })).not.toContain('aria-current');
  });

  it('renders no overflow control without overflow chips', () => {
    expect(render({ chips: [chip(1), chip(2)] })).not.toMatch(/<details|brand-more/);
  });

  it('renders the overflow in a closed native details when no chip in it is selected', () => {
    const html = render({ chips: [chip(1)], more: [chip(2), chip(3)] });
    expect(html).toContain('data-testid="brand-more"');
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain('Más marcas (2)');
    expect(html.match(/data-testid="brand-chip"/g)).toHaveLength(3);
  });

  it('opens the overflow when the selected chip is inside it', () => {
    const html = render({ chips: [chip(1)], more: [chip(2), chip(3, true)], allSelected: false });
    expect(html).toMatch(/<details[^>]*\bopen\b/);
  });

  it('renders links only: no button, no script, no form', () => {
    const html = render({ chips: [chip(1), chip(2, true)], more: [chip(3)] });
    expect(html).not.toMatch(/<button\b|<script\b|<form\b/);
  });

  it('shows the name and the count, and keeps the full name in aria-label', () => {
    const html = render({ chips: [chip(7)] });
    expect(html).toContain('>Marca 7</span>');
    expect(html).toContain('>7</span>');
    expect(html).toContain('aria-label="Marca 7: 7 productos"');
  });

  it('escapes a brand label as text', () => {
    const html = render({ chips: [{ ...chip(1), label: '<b>x</b>' }] });
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;');
  });
});

describe('BrandChips two lists (S11.6)', () => {
  const chip = (n: number, selected = false): BrandChip => ({
    key: `m${n}`,
    href: `/categoria/x?marca=m${n}`,
    label: `Marca ${n}`,
    count: String(n),
    ariaLabel: `Marca ${n}: ${n} productos`,
    selected,
  });
  const range = (from: number, to: number, selected = 0) =>
    Array.from({ length: to - from + 1 }, (_, i) => chip(from + i, from + i === selected));

  /** The page's own split: the first N chips in the row, the rest behind "more". */
  const list = (all: BrandChip[], visible: number) => ({
    chips: all.slice(0, visible),
    moreChips: all.slice(visible),
    moreLabel: `Más marcas (${Math.max(all.length - visible, 0)})`,
  });

  const render = (brands: BrandChip[], allSelected = true) =>
    renderToStaticMarkup(
      createElement(BrandChips, {
        groupLabel: 'Marca',
        all: { href: '/categoria/x', label: 'Todas las marcas', selected: allSelected },
        narrow: list(brands, NARROW_BRAND_CHIPS),
        wide: list(brands, VISIBLE_BRAND_CHIPS),
      }),
    );

  /** The markup of one wrapper, from its testid to the start of the other wrapper or the end. */
  const block = (html: string, which: 'narrow' | 'wide') => {
    const start = html.indexOf(`data-testid="brand-chips-${which}"`);
    expect(start, which).toBeGreaterThan(-1);
    const other = which === 'narrow' ? 'wide' : 'narrow';
    const otherStart = html.indexOf(`data-testid="brand-chips-${other}"`);
    return otherStart > start ? html.slice(start, otherStart) : html.slice(start);
  };
  const chipsIn = (html: string) => html.match(/data-testid="brand-chip"/g)?.length ?? 0;

  it('pins the two row sizes: 2 below 40rem, 8 from it', () => {
    expect(NARROW_BRAND_CHIPS).toBe(2);
    expect(VISIBLE_BRAND_CHIPS).toBe(8);
  });

  it('renders the narrow and the wide list once each, under one shared label', () => {
    const html = render(range(1, 5));
    expect(html.match(/data-testid="brand-chips-narrow"/g)).toHaveLength(1);
    expect(html.match(/data-testid="brand-chips-wide"/g)).toHaveLength(1);
    expect(html.match(/id="brand-chips-label"/g)).toHaveLength(1);
    expect(html.match(/aria-labelledby="brand-chips-label"/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('gives each list its own "all brands" chip', () => {
    const html = render(range(1, 5));
    expect(block(html, 'narrow').match(/data-testid="brand-chip-all"/g)).toHaveLength(1);
    expect(block(html, 'wide').match(/data-testid="brand-chip-all"/g)).toHaveLength(1);
  });

  it('shows 2 chips in the narrow row and 8 in the wide row for 13 brands, the rest behind "more"', () => {
    const html = render(range(1, 13));
    const narrow = block(html, 'narrow');
    const wide = block(html, 'wide');
    // Each count is the total chips in the block, "more" ones included; the row is what sits outside the details.
    const rowOf = (b: string) => chipsIn(b.slice(0, b.indexOf('<details')));
    expect(rowOf(narrow)).toBe(2);
    expect(rowOf(wide)).toBe(8);
    expect(chipsIn(narrow)).toBe(13);
    expect(chipsIn(wide)).toBe(13);
  });

  it('counts the overflow per list: 11 behind "more" on narrow, 5 on wide', () => {
    const html = render(range(1, 13));
    expect(block(html, 'narrow')).toContain('Más marcas (11)');
    expect(block(html, 'wide')).toContain('Más marcas (5)');
  });

  it('renders no control in the wide list when 8 or fewer brands fit its row, but keeps one in the narrow list', () => {
    const html = render(range(1, 6));
    expect(block(html, 'wide')).not.toMatch(/<details|brand-more/);
    expect(block(html, 'narrow')).toContain('data-testid="brand-more"');
    expect(block(html, 'narrow')).toContain('Más marcas (4)');
  });

  it('renders no control in either list when 2 or fewer brands exist', () => {
    const html = render(range(1, 2));
    expect(html).not.toMatch(/<details|brand-more/);
  });

  it('opens the narrow control only when the selected chip sits behind it in that list', () => {
    // Brand 5: behind "more" on narrow (rows hold 1-2), in the row on wide (rows hold 1-8).
    const html = render(range(1, 13, 5), false);
    expect(block(html, 'narrow')).toMatch(/<details[^>]*\bopen\b/);
    expect(block(html, 'wide')).not.toMatch(/<details[^>]*\bopen\b/);
  });

  it('opens the wide control only when the selected chip sits behind it in that list', () => {
    // Brand 11 is behind "more" on both lists.
    const html = render(range(1, 13, 11), false);
    expect(block(html, 'narrow')).toMatch(/<details[^>]*\bopen\b/);
    expect(block(html, 'wide')).toMatch(/<details[^>]*\bopen\b/);
  });

  it('opens neither control when the selected chip is in the row of both lists', () => {
    const html = render(range(1, 13, 1), false);
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
  });

  it('opens neither control when no brand is selected', () => {
    expect(render(range(1, 13))).not.toMatch(/<details[^>]*\bopen\b/);
  });

  it('marks the selected chip with aria-current in each list, and no more', () => {
    const html = render(range(1, 13, 5), false);
    expect(block(html, 'narrow').match(/aria-current="true"/g)).toHaveLength(1);
    expect(block(html, 'wide').match(/aria-current="true"/g)).toHaveLength(1);
  });

  // S11.7 (D-4): the demo data has 15 brands at most, so 16 or more is proven here only.
  describe('more than 15 brands', () => {
    it.each([16, 20, 40])('with %d brands keeps 2 and 8 in the rows and every other chip behind "more"', (total) => {
      const html = render(range(1, total));
      const narrow = block(html, 'narrow');
      const wide = block(html, 'wide');
      const rowOf = (b: string) => chipsIn(b.slice(0, b.indexOf('<details')));
      expect(rowOf(narrow)).toBe(NARROW_BRAND_CHIPS);
      expect(rowOf(wide)).toBe(VISIBLE_BRAND_CHIPS);
      expect(chipsIn(narrow)).toBe(total);
      expect(chipsIn(wide)).toBe(total);
      expect(narrow).toContain(`Más marcas (${total - NARROW_BRAND_CHIPS})`);
      expect(wide).toContain(`Más marcas (${total - VISIBLE_BRAND_CHIPS})`);
    });

    it('opens the control of each list for the last of 16 brands and marks it once per list', () => {
      const html = render(range(1, 16, 16), false);
      expect(block(html, 'narrow')).toMatch(/<details[^>]*\bopen\b/);
      expect(block(html, 'wide')).toMatch(/<details[^>]*\bopen\b/);
      expect(block(html, 'narrow').match(/aria-current="true"/g)).toHaveLength(1);
      expect(block(html, 'wide').match(/aria-current="true"/g)).toHaveLength(1);
    });

    it('renders no brand twice within a list', () => {
      const html = render(range(1, 16));
      for (const which of ['narrow', 'wide'] as const) {
        const hrefs = block(html, which).match(/href="\/categoria\/x\?marca=m\d+"/g) ?? [];
        expect(new Set(hrefs).size, which).toBe(hrefs.length);
      }
    });
  });
});

// D-2, D-6, D-7 (2026-11-29): one split for every chip list with an overflow control. An overflow that would hide
// exactly one item draws it in the row; two or more is the plain split. The four row sizes are the four callers.
describe('splitOverflow', () => {
  const items = (n: number) => Array.from({ length: n }, (_, index) => index + 1);

  describe.each([
    ['narrow brands', NARROW_BRAND_CHIPS, 2],
    ['wide brands', VISIBLE_BRAND_CHIPS, 8],
    ['bar', VISIBLE_FILTER_OPTIONS_BAR, 8],
    ['column', VISIBLE_FILTER_OPTIONS_COLUMN, 6],
  ] as const)('for the %s row (%i)', (_name, visible, expected) => {
    it('is the row size the caller pins', () => {
      expect(visible).toBe(expected);
    });

    it('draws everything at the row size, with no overflow', () => {
      expect(splitOverflow(items(visible), visible)).toEqual({ shown: items(visible), more: [] });
    });

    it('draws the one extra item in the row at the row size plus 1, with no overflow (the one-item rule)', () => {
      expect(splitOverflow(items(visible + 1), visible)).toEqual({ shown: items(visible + 1), more: [] });
    });

    it('splits plainly at the row size plus 2: the row size in the row, 2 behind the control', () => {
      expect(splitOverflow(items(visible + 2), visible)).toEqual({
        shown: items(visible),
        more: [visible + 1, visible + 2],
      });
    });

    it('keeps the plain split for many more, with the order kept and every item once', () => {
      const result = splitOverflow(items(visible + 13), visible);
      expect(result.shown).toHaveLength(visible);
      expect(result.more).toHaveLength(13);
      expect([...result.shown, ...result.more]).toEqual(items(visible + 13));
    });

    it('draws a list shorter than the row as it is', () => {
      expect(splitOverflow(items(visible - 1), visible)).toEqual({ shown: items(visible - 1), more: [] });
    });
  });

  it('handles an empty list', () => {
    expect(splitOverflow([], 2)).toEqual({ shown: [], more: [] });
  });

  it('leaves the list it is given unchanged', () => {
    const list = items(9);
    splitOverflow(list, 8);
    expect(list).toEqual(items(9));
  });
});

describe('CategorySort (S11.4)', () => {
  const options = [
    { value: 'precio-asc', label: 'Menor precio' },
    { value: 'precio-desc', label: 'Mayor precio' },
    { value: 'nombre', label: 'Nombre (A a Z)' },
  ];
  const render = (props: { selected?: string; hidden?: { name: string; value: string }[] } = {}) =>
    renderToStaticMarkup(
      createElement(CategorySort, {
        action: '/categoria/x',
        label: 'Ordenar por',
        submitLabel: 'Ordenar',
        name: 'orden',
        options,
        selected: props.selected ?? 'precio-asc',
        hidden: props.hidden ?? [],
      }),
    );

  it('is a GET form to the given path with a submit button, so it needs no script', () => {
    const html = render();
    expect(html).toMatch(/<form\b[^>]*action="\/categoria\/x"/);
    expect(html).toMatch(/<form\b[^>]*method="get"/i);
    expect(html).toMatch(/<button\b[^>]*type="submit"[^>]*>Ordenar<\/button>/);
    expect(html).not.toMatch(/<script\b|onchange/i);
  });

  it('labels the select and names it by the query parameter', () => {
    const html = render();
    const id = /<select\b[^>]*\bid="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`for="${id}"`);
    expect(html).toMatch(/<label\b[^>]*>Ordenar por<\/label>/);
    expect(html).toMatch(/<select\b[^>]*name="orden"/);
  });

  it('lists the options in the order given, with the public values', () => {
    const values = [...render().matchAll(/<option\b[^>]*value="([^"]+)"/g)].map((match) => match[1]);
    expect(values).toEqual(['precio-asc', 'precio-desc', 'nombre']);
  });

  it.each(['precio-asc', 'precio-desc', 'nombre'])('selects only the %s option', (selected) => {
    const tags = [...render({ selected }).matchAll(/<option\b[^>]*>/g)].map((match) => match[0]);
    const chosen = tags.filter((tag) => /selected/.test(tag));
    expect(chosen).toHaveLength(1);
    expect(chosen[0]).toContain(`value="${selected}"`);
  });

  it('adds no hidden field when none is given, and never a pagina field', () => {
    const html = render();
    expect(html).not.toContain('type="hidden"');
    expect(html).not.toContain('pagina');
  });

  it('carries the selected brand in a hidden field', () => {
    const html = render({ hidden: [{ name: 'marca', value: 'bosch' }] });
    expect(html).toMatch(/<input\b[^>]*type="hidden"/);
    expect(html).toMatch(/name="marca"/);
    expect(html).toMatch(/value="bosch"/);
    expect(html.match(/type="hidden"/g)).toHaveLength(1);
  });

  it('carries the brand then the car, in list order, after the select', () => {
    const html = render({
      hidden: [
        { name: 'marca', value: 'bosch' },
        { name: 'coche', value: 'seat-leon' },
      ],
    });
    const names = [...html.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)].map(
      (match) => /name="([^"]+)"/.exec(match[0])?.[1],
    );
    expect(names).toEqual(['marca', 'coche']);
    expect(html.indexOf('<select')).toBeLessThan(html.indexOf('name="marca"'));
    expect(html.indexOf('name="coche"')).toBeLessThan(html.indexOf('<button'));
  });

  it('carries the car alone when no brand is chosen', () => {
    const html = render({ hidden: [{ name: 'coche', value: 'seat-leon' }] });
    expect(html.match(/type="hidden"/g)).toHaveLength(1);
    expect(html).toMatch(/name="coche"[^>]*value="seat-leon"|value="seat-leon"[^>]*name="coche"/);
    expect(html).not.toContain('name="marca"');
  });

  it('escapes the value of every hidden field', () => {
    const html = render({
      hidden: [
        { name: 'marca', value: '"><script>x()</script>' },
        { name: 'coche', value: '"><img src=x>' },
      ],
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html.match(/type="hidden"/g)).toHaveLength(2);
  });
});

describe('CategoryResultsPanel (S11.4)', () => {
  const slot = (id: string) => createElement('div', { 'data-testid': id }, id);
  const panel = (o: { brands?: boolean; sort?: boolean }) =>
    renderToStaticMarkup(
      createElement(CategoryResultsPanel, {
        brands: o.brands === false ? null : slot('slot-brands'),
        count: '12 productos',
        sort: o.sort === false ? null : slot('slot-sort'),
      }),
    );

  it('renders the count under category-summary inside the panel', () => {
    const html = panel({});
    expect(html).toContain('data-testid="category-panel"');
    expect(html).toContain('data-testid="category-summary">12 productos<');
  });

  it('puts the brand slot before the count, and the sort slot after it', () => {
    const html = panel({});
    expect(html.indexOf('slot-brands')).toBeLessThan(html.indexOf('category-summary'));
    expect(html.indexOf('category-summary')).toBeLessThan(html.indexOf('slot-sort'));
  });

  it('renders no brand slot when brands is null, and the count stays', () => {
    const html = panel({ brands: false });
    expect(html).not.toContain('slot-brands');
    expect(html).toContain('category-summary');
  });

  it('renders no sort slot when sort is null, and the count stays', () => {
    const html = panel({ sort: false });
    expect(html).not.toContain('slot-sort');
    expect(html).toContain('category-summary');
  });
});

describe('SubcategoryLinks (#313)', () => {
  const LABEL = 'Ir a una categoría';
  // The five children of the fixed tree: the full group the root page shows when all five hold a product.
  const five: { key: string; href: string; name: string }[] = FIXED_CATEGORY_TREE.children.map((child) => ({
    key: child.slug,
    href: `/categoria/${child.slug}`,
    name: child.name,
  }));
  const render = (links = five) => renderToStaticMarkup(createElement(SubcategoryLinks, { label: LABEL, links }));
  const anchors = (html: string) =>
    [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/g)].map(([, attributes, inner]) => ({
      href: /href="([^"]*)"/.exec(attributes)?.[1],
      testId: /data-testid="([^"]*)"/.exec(attributes)?.[1],
      text: inner.replace(/<[^>]*>/g, ''),
    }));

  it('renders five links in the given order, with the given names and hrefs, and no number', () => {
    const html = render();

    expect(anchors(html)).toEqual(
      five.map((link) => ({ href: link.href, testId: 'subcategory-link', text: link.name })),
    );
    expect(five.map((link) => link.name)).toEqual(FIXED_CATEGORY_TREE.children.map((child) => child.name));
    // Counts are out of this group (D-7): nothing but names and the label is text.
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(/\d/);
  });

  it('is one nav named by its visible label through aria-labelledby', () => {
    const html = render();

    expect(html.match(/<nav\b/g)).toHaveLength(1);
    expect(html).toContain('data-testid="subcategory-links"');
    const labelledBy = /<nav\b[^>]*aria-labelledby="([^"]*)"/.exec(html)?.[1];
    expect(labelledBy).toBeTruthy();
    const label = new RegExp(`<[a-z]+\\b[^>]*id="${labelledBy}"[^>]*>([^<]*)<`).exec(html);
    expect(label?.[1]).toBe(LABEL);
  });

  it('lists the anchors in a list, each a plain link with an aria-hidden empty chevron', () => {
    const html = render();

    expect(html.match(/<li\b/g)).toHaveLength(five.length);
    expect(html.match(/<span\b[^>]*aria-hidden="true"[^>]*><\/span>/g)).toHaveLength(five.length);
    for (const tag of html.match(/<a\b[^>]*>/g) ?? []) {
      expect(tag).not.toMatch(/\s(target|rel|onclick)=/);
    }
  });

  it('keeps the href it is given, so a car on it is shown untouched', () => {
    const [first] = anchors(render([{ key: 'a', href: '/categoria/a?coche=seat-leon', name: 'A' }]));

    expect(first.href).toBe('/categoria/a?coche=seat-leon');
  });

  it('renders one link for one child, and the label with it', () => {
    const html = render([five[0]]);

    expect(anchors(html)).toHaveLength(1);
    expect(html).toContain(LABEL);
  });

  it('renders nothing for an empty list (AC 8, at component level)', () => {
    expect(render([])).toBe('');
  });
});
