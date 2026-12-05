import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { Breadcrumb } from '@/components/Breadcrumb';
import { OfferList } from '@/components/OfferList';
import { ProductDescription } from '@/components/ProductDescription';
import { ProductHero } from '@/components/ProductHero';
import { goPath } from '@/server/clicks/go-path';
import { formatEuroCents } from '@/server/money';

import messages from '../../messages/es-ES.json';

// The two display components take finished strings only (C-12, C-13). These
// cover the branches the e2e cannot reach with the demo data.

function details(props: Partial<Parameters<typeof ProductHero>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(ProductHero, {
      title: 'Titulo de prueba',
      brand: null,
      imageLabel: 'Sin imagen',
      details: [],
      illustration: 'filtros-de-aceite',
      priceLabel: null,
      price: '10,49 €',
      shops: { kind: 'chip', text: '1 tienda' },
      vatNote: 'Con IVA',
      ...props,
    }),
  );
}

describe('ProductHero', () => {
  it('renders one h1 with the title and the labelled image placeholder', () => {
    const html = details();
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('>Titulo de prueba</h1>');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Sin imagen"');
  });

  it('omits the dl entirely when no detail exists', () => {
    expect(details({ details: [] })).not.toContain('<dl');
  });

  it('renders a dt/dd pair for each detail present', () => {
    const html = details({
      details: [
        { label: 'Referencia', value: 'REF-1' },
        { label: 'EAN', value: '2000000000015' },
      ],
    });
    expect(html.match(/<dt\b/g)).toHaveLength(2);
    expect(html.match(/<dd\b/g)).toHaveLength(2);
    expect(html).toContain('>Referencia</dt>');
    expect(html).toContain('>2000000000015</dd>');
  });
});

describe('ProductHero price block (S11.5)', () => {
  it('shows the brand line when a brand exists and none when it is null', () => {
    const withBrand = details({ brand: 'MarcaDemo' });
    expect(withBrand).toMatch(/data-testid="product-brand"[^>]*>MarcaDemo</);
    expect(details({ brand: null })).not.toContain('product-brand');
  });

  it('shows the from-label only when given, before the price', () => {
    const withLabel = details({ priceLabel: 'Desde' });
    expect(withLabel).toContain('>Desde</span>');
    expect(withLabel.indexOf('Desde')).toBeLessThan(withLabel.indexOf('data-testid="product-price"'));
    expect(details({ priceLabel: null })).not.toContain('Desde');
  });

  it('renders the price, the one-shop chip and the VAT note once each', () => {
    const html = details({ price: '10,49 €', shops: { kind: 'chip', text: '1 tienda' }, vatNote: 'Con IVA' });
    expect(html).toMatch(/data-testid="product-price"[^>]*>10,49 €</);
    expect(html).toMatch(/data-testid="shop-count"[^>]*>1 tienda</);
    expect(html).not.toContain('data-testid="shop-line"');
    expect(html.match(/Con IVA/g)).toHaveLength(1);
  });
});

// S17.2 (AC 14, 18 to 20): the hero's per-litre line, from finished strings. Where the amount comes from and the
// category gate are the reader's (integration/product-page.test.ts); how the page wires it is product-page-attributes.test.ts.
describe('ProductHero per-litre line (S17.2)', () => {
  const perLitre = { text: '7,37\u00a0€/L', spoken: '7,37\u00a0€ por litro' };

  it('draws one line right after the price, before the shops summary line and the VAT note', () => {
    const html = details({ price: '29,49\u00a0€', priceLabel: 'Desde', shops: { kind: 'line', text: '3 tiendas, hasta 6,50 € de diferencia' }, vatNote: 'Con IVA', perLitre });
    expect(html.match(/data-testid="product-price-per-litre"/g)).toHaveLength(1);
    const at = (needle: string) => html.indexOf(needle);
    expect(at('Desde')).toBeLessThan(at('data-testid="product-price"'));
    expect(at('data-testid="product-price"')).toBeLessThan(at('data-testid="product-price-per-litre"'));
    expect(at('data-testid="product-price-per-litre"')).toBeLessThan(at('data-testid="shop-line"'));
    expect(at('data-testid="shop-line"')).toBeLessThan(at('Con IVA'));
    // Two or more shops: the line replaces the chip (S17.3 D-16).
    expect(html).not.toContain('data-testid="shop-count"');
  });

  it('hides the visible figure from assistive technology and leaves the spoken twin to them, never a paragraph', () => {
    const html = details({ perLitre });
    const line = /<span\b[^>]*data-testid="product-price-per-litre"[^>]*>([\s\S]*?)<\/span><\/span>/.exec(html)?.[1] ?? '';
    expect(line).toMatch(/^<span aria-hidden="true">7,37\u00a0€\/L<\/span><span class="[^"]+">7,37\u00a0€ por litro$/);
    expect(line).not.toContain('Desde');
    expect(html.match(/<p\b/g)).toHaveLength(1);
  });

  it('draws one line with one shop and no "Desde" label', () => {
    const html = details({ priceLabel: null, shops: { kind: 'chip', text: '1 tienda' }, perLitre });
    expect(html).toContain('data-testid="product-price-per-litre"');
    expect(html).not.toContain('Desde');
  });

  it.each([['null', { perLitre: null }], ['omitted', {}]])('draws no line, no element and no gap when it is %s (AC 20)', (_name, props) => {
    const html = details(props);
    expect(html).not.toContain('per-litre');
    expect(html).not.toMatch(/€\/L|por litro/);
    // The markup is the markup of today: the same string with and without the prop's absence spelled out.
    expect(html).toBe(details());
  });
});

// S17.3 (ACs 1, 2, 5 to 7, 10, 46): the hero's shops summary, from finished strings, built here the way the page
// builds them (the message file, the site's euro formatter). Which of the three states a product is in is the
// page's (product-page-attributes.test.ts); how many shops and how big the saving is, the reader's.
describe('ProductHero shops: one chip, or one summary line (S17.3, D-16)', () => {
  const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
  const saving = (count: number, cents: number) => t('savingLine', { count, saving: formatEuroCents(cents) });
  const LINES = {
    saving: { kind: 'line', text: saving(3, 650) },
    equal: { kind: 'line', text: t('samePriceLine', { count: 2 }) },
    fourFigures: { kind: 'line', text: saving(2, 123_450) },
  } as const;
  const lineOf = (html: string) => /<p\b[^>]*data-testid="shop-line"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? null;

  it('writes the saving line as the message file words it, for three shops 6,50 euros apart (AC 1, 4)', () => {
    expect(LINES.saving.text).toBe('3 tiendas, hasta 6,50 € de diferencia');
    expect(lineOf(details({ shops: LINES.saving }))).toBe(LINES.saving.text);
  });

  it('writes a four-figure saving with the grouping dot and the non-breaking space before the euro sign (AC 5)', () => {
    expect(LINES.fourFigures.text).toBe('2 tiendas, hasta 1.234,50 € de diferencia');
    expect(lineOf(details({ shops: LINES.fourFigures }))).toContain('1.234,50 € de');
  });

  it('writes equal prices as "todas al mismo precio", with no amount and no "0,00" (AC 6)', () => {
    expect(LINES.equal.text).toBe('2 tiendas, todas al mismo precio');
    const line = lineOf(details({ shops: LINES.equal }));
    expect(line).toBe(LINES.equal.text);
    expect(line).not.toMatch(/€|0,00|\d,\d\d/);
  });

  it.each(Object.entries(LINES))('the %s line replaces the chip: one line, no shop-count element (AC 7)', (_name, shops) => {
    const html = details({ shops });
    expect(html.match(/data-testid="shop-line"/g)).toHaveLength(1);
    expect(html).not.toContain('data-testid="shop-count"');
  });

  it('keeps the chip for one shop and draws no line and no gap where the line would be (AC 8)', () => {
    const html = details({ shops: { kind: 'chip', text: t('shopCount', { count: 1 }) } });
    expect(html).toMatch(/data-testid="shop-count"[^>]*>1 tienda</);
    expect(html).not.toContain('shop-line');
    // The paragraphs of the summary: the VAT note only.
    expect(html.match(/<p\b/g)).toHaveLength(1);
  });

  it('puts the line after the price and before the VAT note, which appears once and stays last in the summary (AC 2)', () => {
    for (const shops of Object.values(LINES)) {
      const html = details({ shops, priceLabel: 'Desde', vatNote: 'Precios con IVA incluido.' });
      const at = (needle: string) => html.indexOf(needle);
      expect(at('data-testid="product-price"')).toBeGreaterThan(-1);
      expect(at('data-testid="shop-line"')).toBeGreaterThan(at('data-testid="product-price"'));
      expect(at('Precios con IVA incluido.')).toBeGreaterThan(at('data-testid="shop-line"'));
      expect(html.match(/Precios con IVA incluido\./g)).toHaveLength(1);
      // The next paragraph after the line is the VAT note, and it is the last one.
      expect(html.indexOf('<p', at('data-testid="shop-line"') + 1)).toBe(html.lastIndexOf('<p'));
    }
  });

  it('is one text node with no link, no button and nothing focusable, not even a child element (AC 2)', () => {
    for (const shops of Object.values(LINES)) {
      const html = details({ shops });
      expect(/<p\b[^>]*data-testid="shop-line"[^>]*>[^<]*<\/p>/.test(html)).toBe(true);
      // The hero always holds its drawing (S18.3), so the scan reads the masthead text, not the image box.
      const text = html.replace(/<div role="img"[^>]*>[\s\S]*?<\/div>/, '');
      expect(text).not.toMatch(/<a\b|<button\b|tabindex|<svg\b/);
    }
  });

  it('carries no promise and no percentage in any state: no "ahorras", "descuento", "oferta" or "%" (AC 10, D-8)', () => {
    const promise = /ahorr|descuento|oferta|%/i;
    for (const shops of Object.values(LINES)) expect(shops.text).not.toMatch(promise);
    expect(messages.Product.savingLine).not.toMatch(promise);
    expect(messages.Product.samePriceLine).not.toMatch(promise);
  });

  it('is a paragraph the page can style by its own class, with no inline style and no colour of its own (AC 10)', () => {
    const html = details({ shops: LINES.saving });
    expect(html).toMatch(/<p class="[^"]*shopLine[^"]*" data-testid="shop-line">/);
    expect(html).not.toMatch(/style=/);
  });

  it('draws the stacked-on-wide hook only when asked, and nothing else changes (D-20)', () => {
    const plain = details({ shops: LINES.saving });
    const stacked = details({ shops: LINES.saving, stackOnWide: true });
    expect(plain).not.toContain('stackOnWide');
    expect(stacked).toMatch(/<section class="[^"]* _stackOnWide_\w+"/);
    expect(stacked.replace(/ _stackOnWide_\w+/, '')).toBe(plain);
    expect(details({ shops: LINES.saving, stackOnWide: false })).toBe(plain);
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

describe('OfferList', () => {
  const rows = [
    {
      key: '2',
      shopName: 'Tienda B',
      price: '11,49 €',
      updated: 'Actualizado hoy',
      goHref: goPath(2),
      goLabel: 'Ir a la tienda',
      goAccessibleName: 'Ir a la tienda de Tienda B',
      isBestPrice: true,
    },
    {
      key: '1',
      shopName: 'Tienda A',
      price: '12,99 €',
      updated: 'Actualizado hoy',
      goHref: goPath(1),
      goLabel: 'Ir a la tienda',
      goAccessibleName: 'Ir a la tienda de Tienda A',
      isBestPrice: false,
    },
  ];

  function list() {
    return renderToStaticMarkup(
      createElement(OfferList, {
        heading: 'Donde comprarlo',
        bestPriceLabel: 'Mejor precio',
        offers: rows,
      }),
    );
  }

  it('renders the rows in the order given, never sorting them', () => {
    const html = list();
    expect(html.indexOf('Tienda B')).toBeGreaterThan(-1);
    expect(html.indexOf('Tienda B')).toBeLessThan(html.indexOf('Tienda A'));
    expect(html.match(/data-testid="offer-row"/g)).toHaveLength(2);
  });

  it('shows the price of each row', () => {
    const html = list();
    expect(html).toContain('>11,49 €<');
  });

  it('renders one sponsored anchor per row to its given path and no button', () => {
    const html = list();
    const anchors = html.match(/<a\b[^>]*>[^<]*<\/a>/g) ?? [];
    expect(anchors).toHaveLength(rows.length);
    anchors.forEach((anchor, index) => {
      const row = rows[index];
      expect(anchor).toContain(`href="${row.goHref}"`);
      expect(anchor).toContain('data-testid="offer-go"');
      expect(anchor).toMatch(/rel="[^"]*\bsponsored\b[^"]*"/);
      expect(anchor).toMatch(/rel="[^"]*\bnofollow\b[^"]*"/);
      expect(anchor).not.toMatch(/\btarget=/);
      expect(anchor).not.toMatch(/noreferrer|noopener|referrerpolicy/i);
      expect(anchor).toContain(`>${row.goLabel}</a>`);
    });
    expect(html).not.toMatch(/<button\b/);
    expect(html.match(/href=/g)).toHaveLength(rows.length);
  });

  it('tags only the rows flagged best price, with the given label, and never computes it', () => {
    const html = list();
    expect(html.match(/data-testid="best-price"/g)).toHaveLength(1);
    const [first, second] = html.split('data-testid="offer-row"').slice(1);
    expect(first).toMatch(/data-testid="best-price"[^>]*>Mejor precio</);
    expect(second).not.toContain('best-price');

    // Prices that would make the second row cheaper do not move the tag.
    const swapped = renderToStaticMarkup(
      createElement(OfferList, {
        heading: 'h',
        bestPriceLabel: 'Mejor precio',
        offers: rows.map((row) => ({ ...row, isBestPrice: false })),
      }),
    );
    expect(swapped).not.toContain('best-price');
  });

  it('tags every tied row when several are flagged', () => {
    const html = renderToStaticMarkup(
      createElement(OfferList, {
        heading: 'h',
        bestPriceLabel: 'Mejor precio',
        offers: rows.map((row) => ({ ...row, isBestPrice: true })),
      }),
    );
    expect(html.match(/data-testid="best-price"/g)).toHaveLength(2);
  });

  it('carries no shop count and no VAT note of its own', () => {
    const html = list();
    expect(html).not.toContain('shop-count');
    expect(html).not.toMatch(/IVA/);
  });

  it('shows the short visible label and puts the shop in the accessible name', () => {
    const html = list();
    const anchors = html.match(/<a\b[^>]*>[^<]*<\/a>/g) ?? [];
    anchors.forEach((anchor, index) => {
      expect(anchor).toContain(`aria-label="${rows[index].goAccessibleName}"`);
      expect(anchor).toContain('>Ir a la tienda</a>');
      expect(anchor.replace(/aria-label="[^"]*"/, '')).not.toContain(rows[index].shopName);
    });
  });

  it('shows the updated line of each row', () => {
    const html = list();
    expect(html.match(/data-testid="offer-updated"[^>]*>Actualizado hoy</g)).toHaveLength(2);
  });

  it('renders an empty list without throwing', () => {
    const html = renderToStaticMarkup(
      createElement(OfferList, { heading: 'h', bestPriceLabel: 'b', offers: [] }),
    );
    expect(html).not.toContain('data-testid="offer-row"');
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
