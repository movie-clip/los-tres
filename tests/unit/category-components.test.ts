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
  illustration: 'filtros-de-aceite',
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
  it.each(['generic' as const, 'filtros-de-aire' as const])('renders an aria-hidden card-tile for illustration %s', (illustration) => {
    const html = render({ illustration });
    expect(html).toMatch(/<span[^>]*aria-hidden="true"[^>]*data-testid="card-tile"|<span[^>]*data-testid="card-tile"[^>]*aria-hidden="true"/);
    expect(html.match(/data-testid="card-tile"/g)).toHaveLength(1);
  });

  it('always draws a drawing inside the tile: the category\'s own, or the generic one (S18.3)', () => {
    expect(render({ illustration: 'generic' })).toContain('data-illustration="generic"');
    expect(render({ illustration: 'aceite-de-motor' })).toContain('data-illustration="aceite-de-motor"');
  });

  it('keeps the title as the one link of the card, with its own or the generic drawing', () => {
    for (const illustration of ['generic' as const, 'filtros-de-aceite' as const]) {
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

// S17.2 (US-17.2) ACs 1, 5, 6, 8, 9, 10, 14 to 17 and 44: the engine-oil row's markup, from finished strings. What
// the strings say (the tag builder, the figure) is oil-row.test.ts; which products carry them, integration. The
// markup of a row that holds neither prop is the markup of today (AC 5, 6), so it is compared whole.
describe('ProductCard engine-oil tags (S17.2)', () => {
  const NBSP = '\u00a0';
  const TAGS = {
    label: 'Características',
    items: [
      { key: 'viscosity' as const, text: '5W-30', more: null },
      { key: 'volume' as const, text: `4${NBSP}L`, more: null },
      { key: 'acea' as const, text: 'ACEA A3/B4, A5/B5, C2', more: { text: '+2', spoken: 'y 2 normas más' } },
    ],
  };
  const listOf = (html: string) => /<ul\b[^>]*data-testid="card-tags"[\s\S]*?<\/ul>/.exec(html)?.[0] ?? '';

  it('draws one list named by its label, one item per tag, in the order given, each marked by its kind (AC 1, 9)', () => {
    const list = listOf(render({ tags: TAGS }));
    expect(list).toMatch(/^<ul\b[^>]*aria-label="Características"/);
    const items = [...list.matchAll(/<li\b([^>]*)>/g)].map((match) => match[1]);
    expect(items).toHaveLength(3);
    expect(items.map((attributes) => /data-tag="([^"]+)"/.exec(attributes)?.[1])).toEqual(['viscosity', 'volume', 'acea']);
    for (const attributes of items) expect(attributes).toContain('data-testid="card-tag"');
    expect(list.replace(/<[^>]*>/g, '')).toContain(`5W-30`);
    expect(list).toContain(`4${NBSP}L`);
  });

  it('gives the "+N" to the sight and its spoken twin to assistive technology, inside the ACEA item only (AC 9)', () => {
    const list = listOf(render({ tags: TAGS }));
    expect(list).toMatch(/ACEA A3\/B4, A5\/B5, C2 <span aria-hidden="true">\+2<\/span><span class="[^"]+">y 2 normas más<\/span><\/li>/);
    expect(list.match(/aria-hidden/g)).toHaveLength(1);
  });

  it.each([
    ['omitted', {}],
    ['null', { tags: null }],
    ['a list with no item', { tags: { label: 'Características', items: [] } }],
  ])('draws no list, no empty chip and no gap when the tags are %s: the row of today (AC 5, 6)', (_name, props) => {
    const html = render(props);
    expect(html).not.toMatch(/card-tags|card-tag"|<ul\b|aria-label="Características"/);
    expect(html).toBe(render());
  });

  it('draws a row with no tags and no figure as the same markup whether the props are omitted or null (AC 6)', () => {
    expect(render({ tags: null, perLitre: null })).toBe(render());
    expect(render({ tags: null, perLitre: null, spec: 'Ref. OC-1234' })).toBe(render({ spec: 'Ref. OC-1234' }));
  });

  it('keeps the row one link and one tab stop: the tags are static text, never a link, button or focus stop (AC 8)', () => {
    const html = render({ tags: TAGS, perLitre: { text: `7,37${NBSP}€/L`, spoken: `7,37${NBSP}€ por litro` } });
    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(listOf(html)).not.toMatch(/<a\b|<button\b|href=|tabindex|role="(?:link|button)"|onclick/i);
    expect(html).not.toMatch(/tabindex|<button\b/i);
  });

  it('draws the tags with a spec line and with none, always after the title and never inside the link', () => {
    for (const spec of [null, 'Ref. OC-1234']) {
      const html = render({ tags: TAGS, spec });
      expect(html.indexOf('data-testid="card-title"')).toBeLessThan(html.indexOf('data-testid="card-tags"'));
      expect(/<a\b[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0]).not.toContain('card-tags');
    }
  });

  it('reads brand, title, spec, tags, fit mark, "Desde", price, per-litre, shop count, in that order (AC 44)', () => {
    const html = render({
      spec: 'Ref. OC-1234',
      tags: TAGS,
      fit: { kind: 'fits', label: 'Compatible' },
      perLitre: { text: `7,37${NBSP}€/L`, spoken: `7,37${NBSP}€ por litro` },
    });
    const order = [
      'data-testid="card-brand"',
      'data-testid="card-title"',
      'data-testid="card-spec"',
      'data-testid="card-tags"',
      'Compatible',
      'data-testid="card-price-from"',
      'data-testid="card-price"',
      'data-testid="card-price-per-litre"',
      'data-testid="card-shop-count"',
    ];
    const at = order.map((needle) => html.indexOf(needle));
    expect(at.every((position) => position > -1)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('escapes markup in a tag as text', () => {
    const html = render({ tags: { label: 'Características', items: [{ key: 'viscosity', text: '<img src=x>', more: null }] } });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('ProductCard price per litre (S17.2)', () => {
  const NBSP = '\u00a0';
  const FIGURE = { text: `7,37${NBSP}€/L`, spoken: `7,37${NBSP}€ por litro` };
  const lineOf = (html: string) => /<span\b[^>]*data-testid="card-price-per-litre"[^>]*>([\s\S]*?)<\/span><\/span>/.exec(html)?.[1] ?? '';

  it('draws one line in the price group, directly after the price and before the shop count (AC 10, 12, 44)', () => {
    const html = render({ perLitre: FIGURE });
    expect(html.match(/data-testid="card-price-per-litre"/g)).toHaveLength(1);
    expect(html.indexOf('data-testid="card-price"')).toBeLessThan(html.indexOf('data-testid="card-price-per-litre"'));
    expect(html.indexOf('data-testid="card-price-per-litre"')).toBeLessThan(html.indexOf('data-testid="card-shop-count"'));
    // The line closes before the chip opens: the shop count is not inside the per-litre line.
    expect(lineOf(html)).not.toContain('card-shop-count');
    expect(lineOf(html)).not.toContain('2 tiendas');
  });

  it('hides the visible figure from assistive technology and reads the twin: "7,37 € por litro", never "barra ele" (AC 14)', () => {
    const line = lineOf(render({ perLitre: FIGURE }));
    expect(line).toMatch(new RegExp(`^<span aria-hidden="true">7,37${NBSP}€/L</span><span class="[^"]+">7,37${NBSP}€ por litro$`));
    expect(line.match(/aria-hidden/g)).toHaveLength(1);
  });

  it('keeps the figure out of the "Desde" label and the "Desde" label with the pack price (AC 14, 17)', () => {
    const html = render({ perLitre: FIGURE, priceFrom: 'Desde' });
    expect(html).toContain('data-testid="card-price-from">Desde<');
    expect(html.indexOf('card-price-from')).toBeLessThan(html.indexOf('data-testid="card-price"'));
    expect(lineOf(html)).not.toContain('Desde');
  });

  it('draws the line with one shop, no "Desde" and the same place under the price (AC 16)', () => {
    const html = render({ perLitre: FIGURE, priceFrom: null, shopCount: '1 tienda' });
    expect(html).not.toContain('card-price-from');
    expect(html.indexOf('data-testid="card-price"')).toBeLessThan(html.indexOf('data-testid="card-price-per-litre"'));
  });

  it('draws no line, no dash, no "n/d" and no empty element when there is no figure (AC 15)', () => {
    for (const html of [render({ perLitre: null }), render()]) {
      expect(html).not.toContain('per-litre');
      expect(html).not.toMatch(/€\/L|por litro|n\/d|—/);
    }
  });

  it('keeps the price a span and the figure a span, never a paragraph (the .page p rule would recolour them)', () => {
    expect(render({ perLitre: FIGURE })).not.toMatch(/<p\b/);
  });

  it('is the only change a figure makes: the row with it, minus it, is the row without it', () => {
    const withFigure = render({ perLitre: FIGURE });
    const bare = /<span\b[^>]*data-testid="card-price-per-litre"[^>]*>[\s\S]*?<\/span><\/span>/.exec(withFigure)?.[0] ?? '';
    expect(bare).not.toBe('');
    expect(withFigure.replace(bare, '')).toBe(render());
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
  const HINT = 'Pulsa Intro para aplicar el orden elegido.';
  const render = (props: { selected?: string; hidden?: { name: string; value: string }[]; applyHint?: string | null } = {}) =>
    renderToStaticMarkup(
      createElement(CategorySort, {
        action: '/categoria/x',
        label: 'Ordenar por',
        submitLabel: 'Ordenar',
        name: 'orden',
        options,
        selected: props.selected ?? 'precio-asc',
        hidden: props.hidden ?? [],
        ...(props.applyHint === undefined ? {} : { applyHint: props.applyHint }),
      }),
    );
  const buttonTag = (html: string) => /<button\b[^>]*>/.exec(html)?.[0] ?? '';

  // S17.1b (AC 10, 11): the server render is the no-script control. With script off, and until the script is ready, the
  // form, the select, the hidden fields and the button are all there and nothing hides or disables the button.
  it('is a GET form to the given path with a submit button, so it works with no script (AC 10)', () => {
    const html = render();
    expect(html).toMatch(/<form\b[^>]*action="\/categoria\/x"/);
    expect(html).toMatch(/<form\b[^>]*method="get"/i);
    expect(html).toMatch(/<button\b[^>]*type="submit"[^>]*>Ordenar<\/button>/);
    expect(html).toContain('data-testid="category-sort-submit"');
    expect(html.match(/<button\b/g)).toHaveLength(1);
  });

  it.each([
    ['no hint', {}],
    ['a hint', { applyHint: HINT }],
  ])('draws the button with nothing hiding or disabling it in the server markup, given %s (AC 10, 11)', (_name, props) => {
    const tag = buttonTag(render(props));
    expect(tag).not.toBe('');
    expect(tag).not.toMatch(/\shidden(=|\s|>)/);
    expect(tag).not.toMatch(/\sdisabled(=|\s|>)|aria-disabled|aria-hidden|\sstyle=|tabindex/);
  });

  it('keeps the select, the hidden fields and the button in that order inside the one form (AC 10)', () => {
    const html = render({ hidden: [{ name: 'marca', value: 'bosch' }] });
    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    expect(form.indexOf('<select')).toBeGreaterThan(-1);
    expect(form.indexOf('<select')).toBeLessThan(form.indexOf('name="marca"'));
    expect(form.indexOf('name="marca"')).toBeLessThan(form.indexOf('<button'));
  });

  it('has no hint and no description on the server render, so a page with script off carries neither (AC 10, 24)', () => {
    for (const html of [render(), render({ applyHint: null }), render({ applyHint: HINT })]) {
      expect(html).not.toContain('aria-describedby');
      expect(html).not.toContain('category-sort-hint');
      expect(html).not.toContain(HINT);
      expect(html).not.toMatch(/<script\b/);
    }
  });

  it('draws the same markup whether or not a hint is given: the hint is a scripted state only (AC 10)', () => {
    expect(render({ applyHint: HINT })).toBe(render());
  });

  it('keeps the stylesheet from hiding the button: no rule, in any state, removes it from the page (AC 10)', () => {
    const css = readFileSync(path.join(process.cwd(), 'src/components/CategorySort.module.css'), 'utf8');
    expect(css).toMatch(/\.button\s*\{/);
    expect(css).not.toMatch(/display:\s*none|visibility:\s*hidden|\[hidden\]|opacity:\s*0|clip(-path)?:/);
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

// S17.2 (AC 25, 26, 36, 37, 42): the fourth option on aceite-de-motor and the note under the select row. The options
// and their order are `categorySorts(slug)`, the page builds them (integration/category-per-litre.test.ts); here the
// component draws what it is given. The note is a finished string, drawn only when given.
describe('CategorySort per-litre option and note (S17.2)', () => {
  const FOUR = [
    { value: 'precio-asc', label: 'Menor precio' },
    { value: 'precio-litro', label: 'Menor precio por litro' },
    { value: 'precio-desc', label: 'Mayor precio' },
    { value: 'nombre', label: 'Nombre (A a Z)' },
  ];
  const NOTE = 'Los productos sin volumen indicado aparecen al final.';
  const render = (o: { options?: typeof FOUR; selected?: string; note?: string | null; omitNote?: boolean } = {}) =>
    renderToStaticMarkup(
      createElement(CategorySort, {
        action: '/categoria/aceite-de-motor',
        label: 'Ordenar por',
        submitLabel: 'Ordenar',
        name: 'orden',
        options: o.options ?? FOUR,
        selected: o.selected ?? 'precio-asc',
        hidden: [],
        ...(o.omitNote ? {} : { note: o.note === undefined ? null : o.note }),
      }),
    );
  const optionsOf = (html: string) => [...html.matchAll(/<option\b[^>]*value="([^"]+)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);

  it('lists four options in the order given, the per-litre one second, with its public value', () => {
    expect(optionsOf(render())).toEqual([
      ['precio-asc', 'Menor precio'],
      ['precio-litro', 'Menor precio por litro'],
      ['precio-desc', 'Mayor precio'],
      ['nombre', 'Nombre (A a Z)'],
    ]);
  });

  it('selects the per-litre option, and only it, when it is the applied sort', () => {
    const tags = [...render({ selected: 'precio-litro' }).matchAll(/<option\b[^>]*>/g)].map((match) => match[0]);
    const chosen = tags.filter((tag) => /selected/.test(tag));
    expect(chosen).toHaveLength(1);
    expect(chosen[0]).toContain('value="precio-litro"');
  });

  it('draws the note inside the form, after the select row and the button, in one element with its test id (AC 36)', () => {
    const html = render({ note: NOTE, selected: 'precio-litro' });
    expect(html.match(/data-testid="category-sort-note"/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`data-testid="category-sort-note"[^>]*>${NOTE}<`));
    expect(html.indexOf('<button')).toBeLessThan(html.indexOf('category-sort-note'));
    expect(html.indexOf('category-sort-note')).toBeLessThan(html.indexOf('</form>'));
  });

  it.each([
    ['null', { note: null }],
    ['omitted', { omitNote: true }],
  ])('draws no note, no empty element and no gap when the note is %s (AC 37)', (_name, props) => {
    const html = render(props);
    expect(html).not.toContain('category-sort-note');
    expect(html).not.toContain(NOTE);
    expect(html).toBe(render());
  });

  it('draws the note as text, not as notice markup: no role, no alert, no live region (D-19)', () => {
    const html = render({ note: NOTE });
    expect(/<[a-z]+\b[^>]*data-testid="category-sort-note"[^>]*>/.exec(html)?.[0]).not.toMatch(/role=|aria-live|aria-atomic/);
  });

  it('escapes markup in the note', () => {
    const html = render({ note: '<script>x()</script>' });
    expect(html).not.toContain('<script>');
  });

  it('keeps the form a GET to the path with a submit button and no script, with or without the note', () => {
    for (const html of [render(), render({ note: NOTE })]) {
      expect(html).toMatch(/<form\b[^>]*method="get"/i);
      expect(html).toMatch(/<button\b[^>]*type="submit"/);
      expect(html).not.toMatch(/<script\b|onchange/i);
    }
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
