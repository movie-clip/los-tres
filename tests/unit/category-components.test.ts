import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  splitOverflow,
  VISIBLE_BRAND_OPTIONS,
  VISIBLE_FILTER_OPTIONS_BAR,
  VISIBLE_FILTER_OPTIONS_COLUMN,
} from '@/components/CategoryFilters';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { CategoryResultsPanel, type CategoryResultsPanelProps } from '@/components/CategoryResultsPanel';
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

// D-2, D-6, D-7 (2026-11-29): one split for every chip list with an overflow control. An overflow that would hide
// exactly one item draws it in the row; two or more is the plain split. S17.1 (A-2) leaves three row sizes: the
// brand group's six in both renders, and the attribute groups' 8 in the bar and 6 in the column. The brand chips and
// their 2 and 8 of S11.6 are gone with the component; the brand group is read as a group in
// category-filters-components.test.ts.
describe('splitOverflow', () => {
  const items = (n: number) => Array.from({ length: n }, (_, index) => index + 1);

  describe.each([
    ['brand', VISIBLE_BRAND_OPTIONS, 6],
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

  // AC 17 and 18: the brand row is six, a group of seven draws all seven, eight draw six and a count of two, and the
  // root's 15 brands (the demo data) draw six and nine. S11.7 (D-4): 16 or more is proven here only.
  describe('with the brand row of six (AC 17, 18)', () => {
    const brandNames = (n: number) => Array.from({ length: n }, (_, index) => `Marca ${index + 1}`);

    it.each([
      [6, 6, 0],
      [7, 7, 0],
      [8, 6, 2],
      [15, 6, 9],
      [16, 6, 10],
      [20, 6, 14],
      [40, 6, 34],
    ])('splits %i brands into %i in the row and %i behind the control, never one', (total, shown, more) => {
      const result = splitOverflow(brandNames(total), VISIBLE_BRAND_OPTIONS);
      expect([result.shown.length, result.more.length]).toEqual([shown, more]);
      expect(result.more).not.toHaveLength(1);
      expect([...result.shown, ...result.more]).toEqual(brandNames(total));
    });

    it('keeps the selected brand in the part that opens the control: behind it only when it is past the row', () => {
      const names = brandNames(15);
      const behind = splitOverflow(names, VISIBLE_BRAND_OPTIONS).more;
      expect(behind.includes('Marca 15')).toBe(true);
      expect(behind.includes('Marca 2')).toBe(false);
      // The seventh of seven is folded into the row, so a selected seventh brand opens nothing.
      expect(splitOverflow(brandNames(7), VISIBLE_BRAND_OPTIONS).more).toEqual([]);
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

// S17.1 (AC 4, 29): the card holds the count and the sort only; the brand options moved into the filter panel, so
// the S11.4 brand slot, its slot-order case and its null case are gone.
describe('CategoryResultsPanel (S17.1)', () => {
  const slot = (id: string) => createElement('div', { 'data-testid': id }, id);
  const panel = (o: { sort?: boolean } = {}) =>
    renderToStaticMarkup(
      createElement(CategoryResultsPanel, {
        count: '12 productos',
        sort: o.sort === false ? null : slot('slot-sort'),
      }),
    );

  it('renders the count under category-summary inside the panel', () => {
    const html = panel();
    expect(html).toContain('data-testid="category-panel"');
    expect(html).toContain('data-testid="category-summary">12 productos<');
  });

  it('puts the count first and the sort after it, in one row element (AC 29)', () => {
    const html = panel();
    expect(html.indexOf('category-summary')).toBeLessThan(html.indexOf('slot-sort'));
    const bar = /<div class="_bar_[^"]*">([\s\S]*)<\/div><\/section>/.exec(html)?.[1] ?? '';
    expect(bar.startsWith('<p ')).toBe(true);
    expect(bar).toContain('data-testid="slot-sort"');
  });

  it('has no brand slot: a brands element handed to it is not rendered (AC 4)', () => {
    const props = { brands: slot('slot-brands'), count: '12 productos', sort: slot('slot-sort') };
    const html = renderToStaticMarkup(createElement(CategoryResultsPanel, props as unknown as CategoryResultsPanelProps));
    expect(html).not.toContain('slot-brands');
    expect(html).toContain('category-summary');
    expect(html).toContain('slot-sort');
  });

  it('holds the count and the sort and nothing else: no list, no link, no hairline, no group (AC 4)', () => {
    const html = panel();
    expect(html).not.toMatch(/<ul\b|<li\b|<a\b|<hr\b|<details\b/);
    expect(html).not.toContain('filter-');
    expect(html).not.toContain('brand-');
  });

  it('renders no sort slot when sort is null, and the count stays', () => {
    const html = panel({ sort: false });
    expect(html).not.toContain('slot-sort');
    expect(html).toContain('category-summary');
  });

  describe('its stylesheet (AC 29, DD-11)', () => {
    const css = readFileSync(path.join(process.cwd(), 'src/components/CategoryResultsPanel.module.css'), 'utf8').replaceAll('\r\n', '\n');
    const rule = (source: string, selector: string) =>
      new RegExp(`(?:^|\\n)[ ]*${selector.replaceAll('.', '\\.')} \\{([^}]*)\\}`).exec(source)?.[1] ?? '';
    const media = /@media \(min-width: 64rem\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';

    it('stacks the count above the sort at the start below 64rem', () => {
      const bar = rule(css.replace(media, ''), '.bar');
      expect(bar).toMatch(/flex-direction:\s*column/);
      expect(bar).toMatch(/align-items:\s*flex-start/);
    });

    it('puts the count left and the sort right, in a wrapping row, from 64rem', () => {
      expect(media).not.toBe('');
      const bar = rule(media, '.bar');
      expect(bar).toMatch(/flex-direction:\s*row/);
      expect(bar).toMatch(/flex-wrap:\s*wrap/);
      expect(bar).toMatch(/justify-content:\s*space-between/);
    });

    it('has no rule for a brand slot any more, and 64rem is the only breakpoint it adds', () => {
      expect(css).not.toMatch(/\.brands\b/);
      expect([...css.matchAll(/@media[^{]*\{/g)].map((match) => match[0])).toEqual([
        '@media (max-width: 14rem) {',
        '@media (min-width: 64rem) {',
      ]);
    });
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
