import { readFileSync } from 'node:fs';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { GoLink } from '@/components/GoLink';
import { ProductShops, SpreadAmount } from '@/components/ProductShops';
import { ShopLine, type ShopLineProps } from '@/components/ShopLine';
import { goPath } from '@/server/clicks/go-path';

// S19.13 T19.13.1 (ACs 16, 19 to 25, 33, 34, 49, 50, 53): the one shop-line component in the large size, the
// shared /go anchor and the shops block, rendered from finished strings. Moved here from the OfferList cases of
// product-components.test.ts. The emphasis is an input: the line never compares prices.

const line = (o: Partial<ShopLineProps> = {}): ShopLineProps => ({
  size: 'large',
  emphasis: 'regular',
  shopName: 'Autodoc',
  initials: 'AU',
  price: '47,85 €',
  priceCents: 4785,
  difference: { text: '+3,35 €', spoken: '3,35 € más que la más barata' },
  tagLabel: 'Más barata',
  link: { href: goPath(12), accessibleName: 'Ir a Autodoc', label: 'Ir a Autodoc' },
  ...o,
});

const render = (props: ShopLineProps) => renderToStaticMarkup(createElement(ShopLine, props));
const anchorsOf = (html: string) => html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];

describe('ShopLine: the three emphases (AC 20, 25, 26)', () => {
  it('draws the size and the emphasis on its root, so the size is an added rule set, not a fork', () => {
    for (const emphasis of ['best', 'lowest', 'regular'] as const) {
      expect(render(line({ emphasis }))).toMatch(new RegExp(`^<div[^>]*data-size="large"[^>]*data-emphasis="${emphasis}"`));
    }
  });

  it('draws the tag only on a best line, with the given words', () => {
    expect(render(line({ emphasis: 'best', difference: null }))).toMatch(/data-testid="best-price"[^>]*>Más barata</);
    expect(render(line({ emphasis: 'lowest', difference: null }))).not.toContain('best-price');
    expect(render(line({ emphasis: 'regular' }))).not.toContain('best-price');
  });

  it('draws the tile with the given initials, hidden from assistive technology, and the name as text', () => {
    const html = render(line());
    expect(html).toMatch(/<span[^>]*aria-hidden="true"[^>]*data-testid="offer-tile"[^>]*>AU<\/span>/);
    expect(html).toMatch(/data-testid="offer-shop"[^>]*>Autodoc</);
  });

  it('draws the price as shown inside a data element holding the cents, and no other figure in cents', () => {
    const html = render(line());
    expect(html).toMatch(/<data[^>]*value="4785"[^>]*data-testid="offer-price"[^>]*>47,85 €<\/data>/);
    expect(html.match(/4785/g)).toHaveLength(1);
  });

  it('draws the difference only when given: the visible text hidden, its spoken twin read', () => {
    const html = render(line());
    const difference = /data-testid="offer-difference"[^>]*>([\s\S]*?)<\/span><\/span>/.exec(html)?.[1] ?? '';
    expect(difference).toMatch(/^<span aria-hidden="true">\+3,35 €<\/span><span class="[^"]+">3,35 € más que la más barata$/);
    expect(render(line({ emphasis: 'lowest', difference: null }))).not.toContain('offer-difference');
    expect(render(line({ emphasis: 'best', difference: null }))).not.toMatch(/\+|más que/);
  });

  it('keys the Primary button on best and lowest and the Secondary on regular, in the stylesheet', () => {
    const css = readFileSync('src/components/ShopLine.module.css', 'utf8').replace(/\r\n/g, '\n');
    // The resting amber fill of a button is set by rules whose selector names best and lowest, never regular
    // (a pressed Secondary button may turn amber, so pressed and hover states are left out).
    const primary = [...css.matchAll(/([^{}]+)\{[^}]*background:\s*var\(--color-accent\);[^}]*\}/g)]
      .map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter((selector) => selector.includes('.go') && !selector.includes(':'));
    expect(primary.length).toBeGreaterThan(0);
    for (const selector of primary) {
      expect(selector).toContain("[data-emphasis='best'] .go");
      expect(selector).toContain("[data-emphasis='lowest'] .go");
      expect(selector).not.toContain('regular');
    }
    // The amber tile is the best line's only.
    const tiles = [...css.matchAll(/([^{}]+)\{[^}]*background:\s*var\(--color-accent\);[^}]*\}/g)]
      .map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter((selector) => selector.includes('.tile'));
    expect(tiles).toEqual([".line[data-emphasis='best'] .tile"]);
  });
});

describe('ShopLine and GoLink: the /go anchor (AC 24, 49 to 51)', () => {
  it('draws exactly one plain anchor to the given /go path with today\'s attributes, on every emphasis', () => {
    for (const emphasis of ['best', 'lowest', 'regular'] as const) {
      const html = render(line({ emphasis }));
      const anchors = anchorsOf(html);
      expect(anchors).toHaveLength(1);
      const [anchor] = anchors;
      expect(anchor).toContain('href="/go/12"');
      expect(anchor).toContain('data-testid="offer-go"');
      expect(anchor).toMatch(/rel="sponsored nofollow"/);
      expect(anchor).not.toMatch(/\btarget=/);
      expect(anchor).not.toMatch(/noreferrer|noopener|referrerpolicy/i);
      expect(html.match(/href=/g)).toHaveLength(1);
      expect(html).not.toMatch(/<button\b/);
    }
  });

  it('names the shop in the accessible name, which holds the visible words; the arrow is a hidden mark', () => {
    const anchor = anchorsOf(render(line()))[0] ?? '';
    expect(anchor).toContain('aria-label="Ir a Autodoc"');
    const visible = anchor.replace(/<span aria-hidden="true">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').trim();
    expect(visible).toBe('Ir a Autodoc');
    expect(/aria-label="([^"]*)"/.exec(anchor)?.[1]).toContain(visible);
    expect(anchor).toMatch(/<span aria-hidden="true">↗<\/span>/);
  });

  it('GoLink alone draws the same anchor, with its class and test id', () => {
    const html = renderToStaticMarkup(
      createElement(GoLink, { href: '/go/3', accessibleName: 'Ir a Amazon', label: 'Ir a Amazon', className: 'x', testId: 'some-go' }),
    );
    expect(html).toMatch(/^<a href="\/go\/3" rel="sponsored nofollow" aria-label="Ir a Amazon" class="x" data-testid="some-go">/);
    expect(html).toContain('Ir a Amazon');
    // S19.8 D-35: a no-break space binds the arrow to the label's last word, inside the label so a width that hides both hides it.
    expect(html).toContain('>Ir a Amazon\u00a0</span><span aria-hidden="true">↗</span></a>');
  });

  it('imports no next/link in the line or the anchor, so no /go link can be prefetched', () => {
    for (const file of ['src/components/GoLink.tsx', 'src/components/ShopLine.tsx', 'src/components/ProductShops.tsx']) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/next\/link/);
    }
  });
});

// S19.6 T19.6.3, TT-6 (ACs 17, 29, 32, 33): the compact size of the same line, for the category card. The large
// cases above stay as they are; the compact line takes the same inputs and adds no markup of its own.
describe('ShopLine compact: the card size (S19.6 TT-6)', () => {
  const compact = (o: Partial<ShopLineProps> = {}): ShopLineProps =>
    line({
      size: 'compact',
      link: { href: goPath(12), accessibleName: 'Ver Autodoc', label: 'Ver' },
      ...o,
    });
  const best = (o: Partial<ShopLineProps> = {}) =>
    compact({
      emphasis: 'best',
      shopName: 'Amazon',
      initials: 'AM',
      difference: null,
      link: { href: goPath(7), accessibleName: 'Ir a la tienda Amazon', label: 'Ir a la tienda' },
      ...o,
    });

  it('draws data-size="compact" and the emphasis on its root', () => {
    for (const emphasis of ['best', 'lowest', 'regular'] as const) {
      expect(render(compact({ emphasis }))).toMatch(new RegExp(`^<div[^>]*data-size="compact"[^>]*data-emphasis="${emphasis}"`));
    }
  });

  it('draws the tag only on a best line, with the given words', () => {
    expect(render(best())).toMatch(/data-testid="best-price"[^>]*>Más barata</);
    expect(render(compact({ emphasis: 'lowest', difference: null }))).not.toContain('best-price');
    expect(render(compact())).not.toContain('best-price');
  });

  it('draws the difference with its spoken twin when given, and nothing when it is null', () => {
    const html = render(compact());
    const difference = /data-testid="offer-difference"[^>]*>([\s\S]*?)<\/span><\/span>/.exec(html)?.[1] ?? '';
    expect(difference).toMatch(/^<span aria-hidden="true">\+3,35\s€<\/span><span class="[^"]+">3,35\s€ más que la más barata$/);
    expect(render(best())).not.toContain('offer-difference');
    expect(render(compact({ emphasis: 'lowest', difference: null }))).not.toMatch(/\+|más que/);
  });

  it('draws exactly one plain /go anchor named by the given name, which holds the given visible label', () => {
    const cases = [
      { props: best(), href: '/go/7', name: 'Ir a la tienda Amazon', label: 'Ir a la tienda' },
      { props: compact({ emphasis: 'lowest', difference: null }), href: '/go/12', name: 'Ver Autodoc', label: 'Ver' },
      { props: compact(), href: '/go/12', name: 'Ver Autodoc', label: 'Ver' },
    ];
    for (const { props, href, name, label } of cases) {
      const html = render(props);
      const anchors = anchorsOf(html);
      expect(anchors).toHaveLength(1);
      const anchor = anchors[0] ?? '';
      expect(anchor).toContain(`href="${href}"`);
      expect(anchor).toContain('data-testid="offer-go"');
      expect(anchor).toMatch(/rel="sponsored nofollow"/);
      expect(anchor).not.toMatch(/\btarget=|noreferrer|noopener|referrerpolicy/i);
      expect(/aria-label="([^"]*)"/.exec(anchor)?.[1]).toBe(name);
      const visible = anchor.replace(/<span aria-hidden="true">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').trim();
      expect(visible).toBe(label);
      expect(name).toContain(visible);
      expect(anchor).toMatch(/<span aria-hidden="true">↗<\/span>/);
      expect(html.match(/href=/g)).toHaveLength(1);
      expect(html.match(/aria-label=/g)).toHaveLength(1);
    }
  });
});

describe('ProductShops: the block (AC 16, 17, 19, 29)', () => {
  const lines = [
    line({ emphasis: 'best', shopName: 'Amazon', initials: 'AM', difference: null, link: { href: goPath(1), accessibleName: 'Ir a Amazon', label: 'Ir a Amazon' } }),
    line({ link: { href: goPath(2), accessibleName: 'Ir a Autodoc', label: 'Ir a Autodoc' } }),
    line({ price: '49,10 €', priceCents: 4910, link: { href: goPath(3), accessibleName: 'Ir a Autodoc', label: 'Ir a Autodoc' } }),
  ];
  const block = (o: Partial<Parameters<typeof ProductShops>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(ProductShops, {
        heading: 'Dónde comprarlo',
        count: '2 tiendas',
        spread: { kind: 'amount', text: ['Hay ', createElement(SpreadAmount, { key: 'a' } as unknown as Parameters<typeof SpreadAmount>[0], '4,60 €'), '.'] },
        lines,
        note: 'Precios con IVA, actualizados hace 2 h.',
        ...o,
      }),
    );

  it('draws the given count beside the h2 and one line per offer: a shop with two offers has two lines', () => {
    const html = block();
    expect(html).toMatch(/<h2\b[^>]*>Dónde comprarlo<\/h2>/);
    expect(html).toMatch(/data-testid="shops-count"[^>]*>2 tiendas</);
    expect(html.match(/data-testid="offer-row"/g)).toHaveLength(3);
    expect(html.match(/data-testid="offer-shop"[^>]*>Autodoc</g)).toHaveLength(2);
    expect(html.match(/<li\b/g)).toHaveLength(3);
    expect(html).toMatch(/<ol\b/);
  });

  it('keeps the lines in the order given, never sorting them', () => {
    const html = block({ lines: [...lines].reverse() });
    expect(html.indexOf('/go/3')).toBeLessThan(html.indexOf('/go/1'));
  });

  it('is a section named by its h2', () => {
    const html = block();
    const id = /<h2\b[^>]*id="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toMatch(new RegExp(`^<section\\b[^>]*aria-labelledby="${id}"[^>]*data-testid="shops"`));
  });

  it('draws the spread amount, the same-price sentence or nothing, never both', () => {
    const amount = block();
    expect(amount).toMatch(/data-testid="shops-spread" data-kind="amount"/);
    expect(amount).toMatch(/<strong[^>]*>4,60 €<\/strong>/);
    const same = block({ spread: { kind: 'same', text: 'Todas las tiendas tienen el mismo precio.' } });
    expect(same).toMatch(/data-testid="shops-spread" data-kind="same"[^>]*>Todas las tiendas tienen el mismo precio\.</);
    expect(same.match(/shops-spread/g)).toHaveLength(1);
    expect(block({ spread: null })).not.toContain('shops-spread');
  });

  it('closes with the note, after the last line', () => {
    const html = block();
    expect(html).toMatch(/data-testid="shops-note"[^>]*>Precios con IVA, actualizados hace 2 h\.</);
    expect(html.indexOf('shops-note')).toBeGreaterThan(html.lastIndexOf('offer-row'));
  });
});
