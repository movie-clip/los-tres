import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Breadcrumb } from '@/components/Breadcrumb';
import type { ProductAttributeRow } from '@/components/ProductAttributes';
import { isShortDescription, ProductDescription, SHORT_DESCRIPTION_MAX } from '@/components/ProductDescription';
import { FactPrice, ProductHero, type ProductTag } from '@/components/ProductHero';
import { ProductTitle } from '@/components/ProductTitle';

// The display components take finished strings only (C-12, C-13). These
// cover the branches the e2e cannot reach with the demo data.

const TOGGLE = { show: 'Mostrar más datos', hide: 'Mostrar menos' };
const FACTS: ProductAttributeRow[] = [
  { key: 'partNumber', kind: 'mono', label: 'Referencia', value: 'REF-1' },
  { key: 'ean', kind: 'mono', label: 'EAN', value: '2000000000015' },
];

function details(props: Partial<Parameters<typeof ProductHero>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(ProductHero, {
      imageLabel: 'Sin imagen',
      illustration: 'filtros-de-aceite',
      tags: null,
      facts: [],
      factsToggle: TOGGLE,
      ...props,
    }),
  );
}

describe('ProductHero, the product card (S19.13)', () => {
  // US-20.7 AC 3: the card holds the image, the tags and the facts; the brand and the h1 are the title block's.
  it('renders the labelled image placeholder and no heading and no brand line', () => {
    const html = details();
    expect(html).not.toMatch(/<h[1-6]\b/);
    expect(html).not.toContain('product-brand');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Sin imagen"');
    expect(html).toContain('data-testid="product-card"');
  });

  it('draws only the image when there are no tags and no facts: no list, no disclosure', () => {
    expect(details()).not.toMatch(/<ul\b|<dl\b|<details\b/);
  });

  it('draws the tags in the order given, in a list named by its label, each keyed by data-tag', () => {
    const items: ProductTag[] = [
      { key: 'fits', text: 'Compatible con tu Coche', spoken: null, tone: 'fits' },
      { key: 'viscosity', text: '5W-30', spoken: null, tone: 'plain' },
      { key: 'perLitre', text: '7,37 €/L', spoken: '7,37 € por litro', tone: 'price' },
    ];
    const html = details({ tags: { label: 'Datos principales', items } });
    expect(html).toMatch(/<ul\b[^>]*aria-label="Datos principales"[^>]*data-testid="product-tags"/);
    expect([...html.matchAll(/data-tag="([^"]+)"/g)].map((match) => match[1])).toEqual(['fits', 'viscosity', 'perLitre']);
    // The check mark of the compatible tag is hidden; the words say it.
    expect(html).toMatch(/<span\b[^>]*aria-hidden="true"[^>]*>✓<\/span>Compatible con tu Coche<\/li>/);
    expect(html).toMatch(/data-tag="viscosity"[^>]*>5W-30<\/li>/);
    // A tag with a spoken twin: the visible text hidden from assistive technology, the twin visually hidden.
    expect(html).toMatch(/<span aria-hidden="true">7,37 €\/L<\/span><span class="[^"]+">7,37 € por litro<\/span><\/li>/);
  });

  it('draws the facts twice: the wide list, and the same list behind one closed native details with both labels', () => {
    const html = details({ facts: FACTS });
    expect(html.match(/<dl\b/g)).toHaveLength(2);
    const disclosure = /<details\b[^>]*><summary\b[^>]*data-testid="product-facts-toggle"[\s\S]*<\/details>/.exec(html)?.[0] ?? '';
    expect(disclosure).not.toBe('');
    expect(disclosure).not.toMatch(/^<details[^>]*\bopen\b/);
    expect(disclosure).toContain('>Mostrar más datos</span>');
    expect(disclosure).toContain('>Mostrar menos</span>');
    expect(disclosure).toContain('>REF-1</dd>');
    // The wide list comes first, before the disclosure.
    expect(html.indexOf('<dl')).toBeLessThan(html.indexOf('<details'));
  });

  it('ships no script, no inline style and no client handler', () => {
    const html = details({ facts: FACTS, tags: { label: 'L', items: [{ key: 'a', text: 'A', spoken: null, tone: 'plain' }] } });
    expect(html).not.toMatch(/<script|style=|onclick/i);
  });

  it('draws the "Desde" price as a strong element, the fact\'s price mark', () => {
    expect(renderToStaticMarkup(createElement(FactPrice, null, '11,49 €'))).toMatch(/^<strong class="[^"]+">11,49 €<\/strong>$/);
  });
});
// US-20.7 ACs 2, 5: the title block, the brand above the page's one h1; no brand, no empty line.
describe('ProductTitle, the title block (US-20.7)', () => {
  const title = (brand: string | null) => renderToStaticMarkup(createElement(ProductTitle, { title: 'Titulo de prueba', brand }));

  it('draws the brand above the one h1 holding the title', () => {
    const html = title('MarcaDemo');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('>Titulo de prueba</h1>');
    expect(html).toMatch(/data-testid="product-brand"[^>]*>MarcaDemo</);
    expect(html.indexOf('product-brand')).toBeLessThan(html.indexOf('<h1'));
    expect(html).toContain('data-testid="product-title"');
  });

  it('draws no brand element at all when the brand is null', () => {
    const html = title(null);
    expect(html).not.toContain('product-brand');
    expect(html).toMatch(/^<div\b[^>]*><h1\b/);
  });
});

describe('Breadcrumb (S11.5)', () => {
  const items = [
    { name: 'Mantenimiento del coche', href: '/categoria/mantenimiento-del-coche' },
    { name: 'Filtros de aire', href: '/categoria/filtros-de-aire' },
  ];

  it('is a nav named by its label with one link per item, in order', () => {
    const html = renderToStaticMarkup(createElement(Breadcrumb, { label: 'Ruta de navegación', items }));
    expect(html).toMatch(/^<nav\b[^>]*aria-label="Ruta de navegación"/);
    expect(html).toContain('data-testid="breadcrumb"');
    const anchors = html.match(/<a\b[^>]*>[^<]*<\/a>/g) ?? [];
    expect(anchors).toHaveLength(2);
    items.forEach((item, index) => {
      expect(anchors[index]).toContain(`href="${item.href}"`);
      expect(anchors[index]).toContain(`>${item.name}</a>`);
    });
    expect(html.match(/<li\b/g)).toHaveLength(2);
  });

  it('puts no separator text in the DOM', () => {
    const html = renderToStaticMarkup(createElement(Breadcrumb, { label: 'Ruta', items }));
    const visible = html.replace(/<[^>]*>/g, '');
    expect(visible).toBe('Mantenimiento del cocheFiltros de aire');
  });

  it('renders nothing for an empty trail', () => {
    expect(renderToStaticMarkup(createElement(Breadcrumb, { label: 'Ruta', items: [] }))).toBe('');
  });

  // S19.13 (AC 6, D-7): the product page passes the current page as plain text, the last crumb, marked current.
  it('draws the current page last, as text and not a link, marked aria-current="page"', () => {
    const html = renderToStaticMarkup(createElement(Breadcrumb, { label: 'Ruta', items, current: 'Aceite <de> prueba' }));
    const lis = html.match(/<li\b[\s\S]*?<\/li>/g) ?? [];
    expect(lis).toHaveLength(3);
    expect(lis[2]).not.toMatch(/<a\b/);
    expect(lis[2]).toMatch(/<span\b[^>]*aria-current="page"[^>]*>Aceite &lt;de&gt; prueba<\/span>/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html.match(/<a\b/g)).toHaveLength(2);
  });

  it('draws no current crumb and no aria-current when none is given, as on the category pages', () => {
    const html = renderToStaticMarkup(createElement(Breadcrumb, { label: 'Ruta', items }));
    expect(html).not.toContain('aria-current');
    expect(html.match(/<li\b/g)).toHaveLength(2);
  });

  // US-20.7 ACs 22, 25, 26 (D-5): the product page's variant adds one class to the nav and nothing else; without
  // the prop (the category page) the markup is the same as before, one class on the nav.
  it('adds one class to the nav for the trailing-separator variant, and changes nothing else of the markup', () => {
    const props = { label: 'Ruta', items, current: 'Filtro' };
    const plain = renderToStaticMarkup(createElement(Breadcrumb, props));
    const trailing = renderToStaticMarkup(createElement(Breadcrumb, { ...props, trailingSeparator: true }));
    const navClass = (html: string) => /^<nav\b[^>]*class="([^"]*)"/.exec(html)?.[1] ?? '';
    expect(navClass(plain).split(' ')).toHaveLength(1);
    expect(navClass(trailing).split(' ')).toHaveLength(2);
    expect(navClass(trailing).startsWith(`${navClass(plain)} `)).toBe(true);
    expect(trailing.replace(navClass(trailing), navClass(plain))).toBe(plain);
    expect(renderToStaticMarkup(createElement(Breadcrumb, { ...props, trailingSeparator: false }))).toBe(plain);
  });

  // S20.5 ACs 16, 17, 19 (Q2): the category and group pages' back-link form adds one class to the nav, a different
  // one from the product page's; every crumb and the current page stay in the markup, so the trail is whole from
  // 40rem and the current page is still read as current on a phone. Without the flag the markup is as before.
  it('adds one class to the nav for the back-link form, keeps every crumb and the current page, changes nothing else', () => {
    const props = { label: 'Ruta', items, current: 'Filtro' };
    const plain = renderToStaticMarkup(createElement(Breadcrumb, props));
    const trailing = renderToStaticMarkup(createElement(Breadcrumb, { ...props, trailingSeparator: true }));
    const back = renderToStaticMarkup(createElement(Breadcrumb, { ...props, backLink: true }));
    const navClass = (html: string) => /^<nav\b[^>]*class="([^"]*)"/.exec(html)?.[1] ?? '';
    expect(navClass(back).split(' ')).toHaveLength(2);
    expect(navClass(back).startsWith(`${navClass(plain)} `)).toBe(true);
    expect(navClass(back)).not.toBe(navClass(trailing));
    expect(back.replace(navClass(back), navClass(plain))).toBe(plain);
    expect(back).toMatch(/<span\b[^>]*aria-current="page"[^>]*>Filtro<\/span>/);
    expect(renderToStaticMarkup(createElement(Breadcrumb, { ...props, backLink: false }))).toBe(plain);
  });
});

// US-20.7 ACs 13, 15 (D-9): a short description, 120 characters or fewer once its ends are trimmed and with no
// line break, goes in the right column; any other is long and keeps its own full-width card.
describe('the short-description rule (US-20.7, D-9)', () => {
  const of = (length: number) => 'a'.repeat(length);

  it('draws the line at 120 characters', () => {
    expect(SHORT_DESCRIPTION_MAX).toBe(120);
    expect(isShortDescription(of(120))).toBe(true);
    expect(isShortDescription(of(121))).toBe(false);
    expect(isShortDescription('Una frase corta.')).toBe(true);
  });

  it('trims the ends before counting', () => {
    expect(isShortDescription(`  ${of(120)}\n `)).toBe(true);
    expect(isShortDescription(` ${of(121)} `)).toBe(false);
  });

  it('makes any description with a line break inside long, however short', () => {
    expect(isShortDescription('Uno.\nDos.')).toBe(false);
    expect(isShortDescription('Uno.\r\nDos.')).toBe(false);
  });
});

describe('ProductDescription', () => {
  it('renders the heading as h2 and the text in a paragraph in its own section', () => {
    const html = renderToStaticMarkup(
      createElement(ProductDescription, { heading: 'Descripción', text: 'Texto plano' }),
    );
    expect(html).toContain('data-testid="product-description"');
    expect(html).toContain('>Descripción</h2>');
    expect(html).toContain('>Texto plano</p>');
  });

  it('renders the description as text: markup in it is escaped, never HTML', () => {
    const html = renderToStaticMarkup(
      createElement(ProductDescription, {
        heading: 'Descripcion',
        text: '<script>alert(1)</script><b>negrita</b>',
      }),
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('ImagePlaceholder via ProductHero (S11.2)', () => {
  it('keeps role="img" and the label around the generic drawing, never an empty square (S18.3 TT-5)', () => {
    const html = details({ illustration: 'generic', imageLabel: 'Ilustración genérica' });
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Ilustración genérica"');
    expect(html.match(/<svg\b/g)).toHaveLength(1);
    expect(html).toMatch(/role="img"[^>]*><svg[^>]*data-illustration="generic"/);
  });

  it('keeps role="img" and the label around the drawing when there is one', () => {
    const html = details({ illustration: 'filtros-de-habitaculo', imageLabel: 'Ilustración de prueba' });
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Ilustración de prueba"');
    expect(html.match(/<svg\b/g)).toHaveLength(1);
  });
});
