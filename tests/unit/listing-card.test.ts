import { readFileSync } from 'node:fs';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { CompareProvider } from '@/components/CompareProvider';
import { CompareTick } from '@/components/CompareTick';
import { compareStrings, type CompareTranslator } from '@/components/compare-copy';
import { ListingCard } from '@/components/ListingCard';
import { listingCardProps, type ListingCardCopy } from '@/components/listing-card-copy';
import type { CategoryProductCard, ListingOffer, OilRow } from '@/server/catalogue/category-page';
import { productPath, withCar } from '@/server/catalogue/paths';
import { buildCardShopsView } from '@/server/catalogue/shop-lines';
import { formatVolumeMl } from '@/server/category-attributes';
import { goPath } from '@/server/clicks/go-path';
import { formatEuroCents } from '@/server/money';

import messages from '../../messages/es-ES.json';
import { normaliseSpaces } from '../support/messages';

// S19.6 T19.6.4, TT-7 to TT-10 (05-design § Test targets): the listing card rendered from a reader card through the
// one mapping both pages call, listingCardProps, over the real es-ES messages. Expected strings are the story's
// copy (§ Copy, 03-ux § 7), written out here, never rebuilt from the messages.

const CAR = 'seat-leon-iii-2012-2020-1-6-tdi-115cv';
const TITLE = 'DEMO Aceite Castrol 5W-30 sintético 4 L';

const COPY: ListingCardCopy = {
  t: createTranslator({ locale: 'es-ES', messages, namespace: 'Category' }) as unknown as ListingCardCopy['t'],
  tProduct: createTranslator({ locale: 'es-ES', messages, namespace: 'Product' }) as unknown as ListingCardCopy['tProduct'],
  tFit: createTranslator({ locale: 'es-ES', messages, namespace: 'Fit' }) as unknown as ListingCardCopy['tFit'],
  format: { euros: formatEuroCents, volume: formatVolumeMl },
  goHref: goPath,
  productHref: (slug) => withCar(productPath(slug), CAR),
};

const offer = (offerId: number, shopName: string, priceCents: number, isBestPrice = false): ListingOffer => ({
  offerId,
  shopName,
  priceCents,
  isBestPrice,
});

const TWO_SHOPS = [offer(11, 'Amazon', 2595, true), offer(12, 'Norauto', 2740)];

function card(o: Partial<CategoryProductCard> = {}): CategoryProductCard {
  const lines = o.lines ?? TWO_SHOPS;
  return {
    slug: 'castrol-5w30-4',
    title: TITLE,
    brand: 'Castrol',
    lowestPriceCents: lines[0].priceCents,
    offerCount: lines.length,
    shopCount: 2,
    lines,
    savingCents: 145,
    hiddenShopCount: 0,
    cheapestHidden: null,
    samePrice: false,
    categorySlug: 'aceite-de-motor',
    partNumber: 'CAS-5W30-4',
    fitGroup: null,
    oil: null,
    ...o,
  };
}

const OIL: OilRow = {
  viscosity: '5W-30',
  volumeMl: 4000,
  acea: ['A3/B4'],
  pricePerLitreCents: 649,
  isBestPerLitre: true,
};

function render(product: CategoryProductCard, headingLevel: 2 | 3 = 2): string {
  const props = listingCardProps(product, buildCardShopsView(product), COPY);
  return normaliseSpaces(renderToStaticMarkup(createElement(ListingCard, { ...props, headingLevel })));
}

const anchorsOf = (html: string) => html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
const goAnchorsOf = (html: string) => anchorsOf(html).filter((a) => /data-testid="offer-go"/.test(a));
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
const textOf = (html: string) => html.replace(/<[^>]+>/g, '');
/** The element with this test id, from its opening tag to the matching close of the same name. */
function elementOf(html: string, testId: string): string | null {
  const start = html.search(new RegExp(`<(\\w+)[^>]*data-testid="${testId}"`));
  if (start < 0) return null;
  const name = /^<(\w+)/.exec(html.slice(start))![1];
  const tags = new RegExp(`<${name}\\b|</${name}>`, 'g');
  tags.lastIndex = start;
  let depth = 0;
  for (let m = tags.exec(html); m !== null; m = tags.exec(html)) {
    depth += m[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return null;
}
const countOf = (html: string, testId: string) => html.split(`data-testid="${testId}"`).length - 1;

describe('ListingCard: the links (TT-7, AC 7, 28 to 30)', () => {
  it('draws one plain /go anchor per line, without the car, sponsored nofollow, no target and no noreferrer', () => {
    const lines = [offer(11, 'Amazon', 2595, true), offer(12, 'Norauto', 2740), offer(13, 'Oscuro', 2810)];
    const html = render(card({ lines, shopCount: 3, savingCents: 215 }));
    const go = goAnchorsOf(html);
    expect(go.map((a) => attr(a, 'href'))).toEqual(['/go/11', '/go/12', '/go/13']);
    for (const a of go) {
      expect(attr(a, 'rel')).toBe('sponsored nofollow');
      expect(a).not.toMatch(/\starget=|noreferrer|referrerpolicy|coche/);
    }
    expect(countOf(html, 'offer-row')).toBe(3);
  });

  it('names a best or lowest line "Ir a la tienda {shop}" and any other "Ver {shop}", the visible words inside the name', () => {
    const html = render(card());
    const [best, other] = goAnchorsOf(html);
    expect(attr(best, 'aria-label')).toBe('Ir a la tienda Amazon');
    expect(textOf(best)).toContain('Ir a la tienda');
    expect(attr(other, 'aria-label')).toBe('Ver Norauto');
    expect(textOf(other)).toMatch(/^Ver\b/);
    // All prices equal: no best line, every line at the lowest price keeps the main label (AC 21).
    const equal = render(card({ lines: [offer(21, 'Amazon', 1049), offer(22, 'Norauto', 1049)], savingCents: 0 }));
    expect(goAnchorsOf(equal).map((a) => attr(a, 'aria-label'))).toEqual(['Ir a la tienda Amazon', 'Ir a la tienda Norauto']);
  });

  it('links only the name and the hidden image to the product, nests no anchor and makes the panel no link', () => {
    const html = render(card());
    const product = anchorsOf(html).filter((a) => !/offer-go/.test(a));
    expect(product).toHaveLength(2);
    for (const a of product) expect(attr(a, 'href')).toBe(`/producto/castrol-5w30-4?coche=${CAR}`);
    const [image, name] = product;
    expect(attr(image, 'tabindex')).toBe('-1');
    expect(attr(image, 'aria-hidden')).toBe('true');
    expect(name).toMatch(/data-testid="card-title"/);
    expect(textOf(name)).toBe(TITLE);
    for (const a of anchorsOf(html)) expect(a.slice(2)).not.toMatch(/<a\b/);
    expect(html).toMatch(/^<li\b/);
    expect(/^<li[^>]*>/.exec(html)![0]).not.toMatch(/href|onclick|role=/i);
  });
});

describe('ListingCard: the header, the cap and the control (TT-8, AC 15, 24, 24a, 31, 36)', () => {
  const linesOf = (n: number, shops = n) =>
    Array.from({ length: n }, (_, i) => offer(100 + i, `Tienda ${String.fromCharCode(65 + (i % shops))}`, 1000 + i * 10, i === 0));

  it('folds four lines into the two cheapest and "Ver 2 más", the other two inside the control', () => {
    const lines = linesOf(4);
    const html = render(card({ lines, shopCount: 4, savingCents: 30 }));
    const more = elementOf(html, 'card-more')!;
    expect(countOf(html.slice(0, html.indexOf('<details')), 'offer-row')).toBe(2);
    expect(countOf(more, 'offer-row')).toBe(2);
    expect(more).toMatch(/<span aria-hidden="true">Ver 2 más<\/span>/);
  });

  // S17.11 AC 1 to 3 (the fold rule): two lines before the control, a control only when two or more are left out.
  it.each([
    [1, 1, null],
    [2, 2, null],
    [3, 3, null],
    [4, 2, 2],
    [5, 2, 3],
    [6, 2, 4],
    [7, 2, 5],
    [8, 2, 6],
    [9, 2, 7],
  ])('over %i line(s) draws %i before the control and the control "Ver %s más"', (n, before, left) => {
    const html = render(card({ lines: linesOf(n), shopCount: n, savingCents: n === 1 ? null : 10 }));
    expect(countOf(html, 'offer-row')).toBe(n);
    expect(html).not.toContain('Ver 1 más');
    const more = elementOf(html, 'card-more');
    if (left === null) {
      expect(more).toBeNull();
      return;
    }
    expect(countOf(html.slice(0, html.indexOf('<details')), 'offer-row')).toBe(before);
    expect(countOf(more!, 'offer-row')).toBe(left);
    expect(more).toMatch(new RegExp(`<span aria-hidden="true">Ver ${left} más</span>`));
    expect(more).toMatch(/<ol[^>]*start="3"/);
  });

  it.each([
    [1, '1 tienda', null],
    [2, '2 tiendas', 10],
    [3, '3 tiendas', 20],
  ])('draws %i line(s) with the header "%s" and no control', (n, header, saving) => {
    const html = render(card({ lines: linesOf(n), shopCount: n, savingCents: saving }));
    expect(textOf(elementOf(html, 'card-shop-count')!)).toBe(header);
    expect(countOf(html, 'offer-row')).toBe(n);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('card-more');
  });

  it('names the list by the header', () => {
    const html = render(card());
    const id = attr(/<p[^>]*data-testid="card-shop-count"[^>]*>/.exec(html)![0], 'id');
    expect(id).not.toBeNull();
    expect(html).toMatch(new RegExp(`<ol[^>]*aria-labelledby="${id!.replace(/[^\w]/g, '\\$&')}"`));
  });

  it('counts shops, not lines: 3 shops over 5 lines read "3 tiendas" and "Ver 3 más", every line in the markup', () => {
    const lines = linesOf(5, 3);
    const html = render(card({ lines, shopCount: 3, savingCents: 20 }));
    expect(textOf(elementOf(html, 'card-shop-count')!)).toBe('3 tiendas');
    const more = elementOf(html, 'card-more')!;
    expect(more).toMatch(/^<details\b/);
    const summary = /<summary[^>]*>([\s\S]*?)<\/summary>/.exec(more)![1];
    expect(summary).toMatch(/<span aria-hidden="true">Ver 3 más<\/span>/);
    expect(summary).toContain(`Ver 3 más de ${TITLE}`);
    expect(summary).toMatch(/<span aria-hidden="true">Ver menos<\/span>/);
    expect(summary).toContain(`Ver menos de ${TITLE}`);
    for (const line of lines) expect(html).toContain(`href="/go/${line.offerId}"`);
    // Two lines before the control, the rest inside it, numbered on from three, the foot after it.
    const before = html.slice(0, html.indexOf('<details'));
    expect(countOf(before, 'offer-row')).toBe(2);
    expect(countOf(more, 'offer-row')).toBe(3);
    expect(more).toMatch(/<ol[^>]*start="3"/);
    expect(html.indexOf('data-testid="card-foot"')).toBeGreaterThan(html.indexOf('</details>'));
  });

  it('reads "Ver 7 más" over nine lines, in the read order', () => {
    const lines = linesOf(9);
    const html = render(card({ lines, shopCount: 9, savingCents: 80 }));
    const more = elementOf(html, 'card-more')!;
    expect(more).toContain('Ver 7 más');
    expect(more).toContain(`Ver 7 más de ${TITLE}`);
    expect(goAnchorsOf(html).map((a) => attr(a, 'href'))).toEqual(lines.map((l) => `/go/${l.offerId}`));
  });
});

describe('ListingCard: the foot (TT-9, AC 23, 23a)', () => {
  it('says the saving in euros as the read gives it', () => {
    const foot = elementOf(render(card({ savingCents: 145 })), 'card-foot')!;
    expect(attr(/^<p[^>]*>/.exec(foot)![0], 'data-kind')).toBe('saving');
    expect(textOf(foot)).toBe('Ahorras 1,45 € frente a la tienda más cara');
  });

  it('says the same-price sentence when every line has one price', () => {
    const html = render(
      card({ lines: [offer(21, 'Amazon', 1049), offer(22, 'Norauto', 1049)], savingCents: 0, samePrice: true }),
    );
    const foot = elementOf(html, 'card-foot')!;
    expect(attr(/^<p[^>]*>/.exec(foot)![0], 'data-kind')).toBe('same');
    expect(textOf(foot)).toBe('Todas las tiendas tienen el mismo precio.');
  });

  it('draws no foot with one shop, nor when the shops tie but a dearer second offer remains', () => {
    expect(render(card({ lines: [offer(31, 'Amazon', 1240)], shopCount: 1, savingCents: null }))).not.toContain('card-foot');
    const lines = [offer(41, 'Amazon', 1000, true), offer(42, 'Norauto', 1000, true), offer(43, 'Amazon', 1200)];
    expect(render(card({ lines, shopCount: 2, savingCents: 0 }))).not.toContain('card-foot');
  });
});

// S19.12 T19.12.4, TT-14 (AC 28, 29, 32, 33, 35; 03-ux § 3.4, § 6): a card whose shops the filter narrowed. The reader
// gives the shown lines and the three fields; the strings are the story's copy, written out here.
describe('ListingCard: a card with shops hidden by the filter (S19.12 TT-14)', () => {
  // Oscaro (8,90 €) is the product's cheapest and hidden; Amazon and Autodoc are shown; two shops hidden of four.
  const cheapestHidden = (o: Partial<CategoryProductCard> = {}) =>
    card({
      lines: [offer(51, 'Amazon', 1240), offer(52, 'Autodoc', 1310)],
      lowestPriceCents: 890,
      shopCount: 4,
      savingCents: 70,
      hiddenShopCount: 2,
      cheapestHidden: { shopName: 'Oscaro', priceCents: 890 },
      ...o,
    });

  it('adds the hidden shops to the header after "N tiendas": plural, singular, and nothing when none is hidden', () => {
    const plural = render(cheapestHidden());
    expect(textOf(elementOf(plural, 'card-shop-count')!)).toBe('4 tiendas · 2 ocultas por filtros');
    expect(textOf(elementOf(plural, 'card-hidden')!)).toBe('· 2 ocultas por filtros');
    const singular = render(cheapestHidden({ shopCount: 3, hiddenShopCount: 1 }));
    expect(textOf(elementOf(singular, 'card-shop-count')!)).toBe('3 tiendas · 1 oculta por filtros');
    const none = render(card());
    expect(none).not.toContain('card-hidden');
    expect(textOf(elementOf(none, 'card-shop-count')!)).toBe('2 tiendas');
  });

  it('caps and counts the shown lines: five shown of eight shops give two lines and "Ver 3 más"', () => {
    const lines = Array.from({ length: 5 }, (_, i) => offer(200 + i, `Tienda ${String.fromCharCode(65 + i)}`, 1000 + i * 10, i === 0));
    const html = render(card({ lines, shopCount: 8, savingCents: 40, hiddenShopCount: 3 }));
    const before = html.slice(0, html.indexOf('<details'));
    expect(countOf(before, 'offer-row')).toBe(2);
    const more = elementOf(html, 'card-more')!;
    expect(countOf(more, 'offer-row')).toBe(3);
    expect(more).toContain('Ver 3 más');
    expect(textOf(elementOf(html, 'card-shop-count')!)).toBe('8 tiendas · 3 ocultas por filtros');
  });

  it('draws the cheapest-hidden foot with its own kind, naming the shop and the price, and no line as the best', () => {
    const html = render(cheapestHidden());
    const foot = elementOf(html, 'card-foot')!;
    expect(attr(/^<p[^>]*>/.exec(foot)![0], 'data-kind')).toBe('cheapest-hidden');
    expect(textOf(foot)).toBe('Sin filtros es más barato en Oscaro: 8,90 €');
    expect(countOf(html, 'card-foot')).toBe(1);
    expect(html).not.toMatch(/data-emphasis="(best|lowest)"/);
    expect(html).not.toContain('Más barata');
    // Each difference is to the product's real lowest price, 8,90 €.
    const differences = [...html.matchAll(/data-testid="offer-difference"><span aria-hidden="true">([^<]*)</g)].map((m) => m[1]);
    expect(differences).toEqual(['+3,50 €', '+4,20 €']);
  });

  it('says the saving over the shown shops with the variant words when the card hides a shop', () => {
    const html = render(
      card({
        lines: [offer(61, 'Amazon', 1040, true), offer(62, 'Autodoc', 1110)],
        shopCount: 5,
        savingCents: 70,
        hiddenShopCount: 3,
      }),
    );
    const foot = elementOf(html, 'card-foot')!;
    expect(attr(/^<p[^>]*>/.exec(foot)![0], 'data-kind')).toBe('saving');
    expect(textOf(foot)).toBe('Ahorras 0,70 € frente a la más cara de estas tiendas');
    expect(html).toMatch(/data-emphasis="best"/);
  });

  it('keeps every shown line one plain /go anchor and draws no hidden shop', () => {
    const html = render(cheapestHidden());
    expect(goAnchorsOf(html).map((a) => attr(a, 'href'))).toEqual(['/go/51', '/go/52']);
    expect(countOf(html, 'offer-row')).toBe(2);
    expect(textOf(elementOf(html, 'card-foot')!)).toContain('Oscaro');
    expect(anchorsOf(html).filter((a) => textOf(a).includes('Oscaro'))).toEqual([]);
  });
});

describe('ListingCard: the product part (TT-10, AC 6 to 10, 12, 14)', () => {
  it('draws the brand and the Ref line when held, and no element in their place when not', () => {
    const held = render(card());
    expect(textOf(elementOf(held, 'card-brand')!)).toBe('Castrol');
    expect(textOf(elementOf(held, 'card-spec')!)).toBe('Ref. CAS-5W30-4');
    const none = render(card({ brand: null, partNumber: null }));
    expect(none).not.toContain('card-brand');
    expect(none).not.toContain('card-spec');
  });

  it('draws no tag list for a product with no tag', () => {
    expect(render(card({ oil: null, fitGroup: null }))).not.toContain('card-tags');
    expect(render(card({ oil: null, fitGroup: 'unknown' }))).not.toContain('card-tags');
  });

  it('draws an engine oil\'s tags in the fixed order, with their spoken twins', () => {
    const html = render(card({ oil: OIL, fitGroup: 'fits' }), 3);
    const tags = elementOf(html, 'card-tags')!;
    expect(attr(/^<ul[^>]*>/.exec(tags)![0], 'aria-label')).toBe('Características');
    expect([...tags.matchAll(/data-tag="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'best-per-litre',
      'fit',
      'viscosity',
      'volume',
      'acea',
      'per-litre',
    ]);
    expect(tags).toMatch(/<span aria-hidden="true">Mejor €\/L<\/span>/);
    expect(tags).toContain('Mejor precio por litro');
    expect(tags).toMatch(/data-fit="fits"/);
    expect(textOf(tags)).toContain('Compatible');
    const perLitre = elementOf(tags, 'card-price-per-litre')!;
    expect(perLitre).toMatch(/<span aria-hidden="true">6,49 €\/L<\/span>/);
    expect(perLitre).toContain('6,49 € por litro');
  });

  it('draws only the tags the product holds: no "Mejor €/L" off the best figure, no fit mark without a fit', () => {
    const html = render(card({ oil: { ...OIL, isBestPerLitre: false, acea: null }, fitGroup: 'unknown' }), 3);
    expect([...elementOf(html, 'card-tags')!.matchAll(/data-tag="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'viscosity',
      'volume',
      'per-litre',
    ]);
  });

  it('draws "No compatible" for an exact hit that does not fit', () => {
    const tags = elementOf(render(card({ fitGroup: 'no-fit-exact' }), 3), 'card-tags')!;
    expect(tags).toMatch(/data-fit="no-fit"/);
    expect(textOf(tags)).toBe('No compatible');
  });

  it('puts the title in a heading of the level the page gives', () => {
    expect(render(card(), 2)).toMatch(/<h2[^>]*><a[^>]*data-testid="card-title"/);
    expect(render(card(), 3)).toMatch(/<h3[^>]*><a[^>]*data-testid="card-title"/);
  });

  it('always draws a drawing in the tile, the category\'s own or the generic one', () => {
    expect(elementOf(render(card()), 'card-tile')).toMatch(/<svg[^>]*data-illustration="aceite-de-motor"/);
    expect(elementOf(render(card({ categorySlug: 'mantenimiento-del-coche' })), 'card-tile')).toMatch(
      /<svg[^>]*data-illustration="generic"/,
    );
  });

  it('shows no "Desde" and no price outside the shop lines', () => {
    const html = render(card());
    expect(html).not.toMatch(/Desde|card-price"|card-price-from/);
  });
});

// CR-1 and CR-2 of the S19.6 run (13-ux-review F-1, F-2): two CSS facts a markup test cannot see, pinned as text.
// F-1: the name link is a box of at least the tap target (03-ux § 9). F-2: the tiny layout of the card and of the
// compact line starts at 17rem (272 px), not 14rem, so 225 px renders as 195 px does; the large line keeps 14rem.
describe('ListingCard: the name link height and the tiny layout (CR-1, CR-2)', () => {
  const cssOf = (file: string) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const card = cssOf('src/components/ListingCard.module.css');
  const line = cssOf('src/components/ShopLine.module.css');

  it('gives the name link a box at least var(--tap-target) tall', () => {
    expect(card).toMatch(/\n\.link\s*\{[^}]*display:\s*flex;[^}]*min-height:\s*var\(--tap-target\);/);
  });

  it('starts the card\'s tiny layout at 17rem', () => {
    expect(card).toMatch(/@media \(max-width: 17rem\)\s*\{\s*\.head\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);
    expect(card).not.toContain('max-width: 14rem');
  });

  it('starts the compact line\'s tiny layout at 19rem (#601 D-5) and leaves the large one at 14rem', () => {
    expect(line).toMatch(/@media \(max-width: 19rem\)\s*\{\s*\.line\[data-size='compact'\]\s*\{[^}]*'tile shop go'/);
    expect(line).not.toMatch(/@media \(max-width: 14rem\)\s*\{\s*\.line\[data-size='compact'\]/);
    expect(line).toMatch(/@media \(max-width: 14rem\)\s*\{\s*\.line\[data-size='large'\]|@media \(max-width: 14rem\)\s*\{[^@]*\.line\[data-size='large'\]/);
  });
});

// S19.7 test target 10 (04-design § Client and server split, AC 9, 10): the tick is a client piece that renders
// nothing on the server, so a card given the tick slot (CR-1) is today's static markup, and the provider is only its children.
describe('ListingCard: the compare tick adds no server markup (S19.7 AC 9, 10)', () => {
  it('renders the same static markup with and without compare', () => {
    const product = card({ oil: OIL });
    const props = listingCardProps(product, buildCardShopsView(product), COPY);
    const without = renderToStaticMarkup(createElement(ListingCard, { ...props, headingLevel: 2 }));
    const withTick = renderToStaticMarkup(
      createElement(ListingCard, {
        ...props,
        headingLevel: 2,
        compareTick: createElement(CompareTick, { productSlug: product.slug }),
      }),
    );
    expect(withTick).toBe(without);
    expect(withTick).not.toMatch(/compare|Comparar|checkbox/);
  });

  it('renders CompareProvider on the server as its children only', () => {
    const child = createElement('ul', { 'data-testid': 'child' }, 'x');
    const html = renderToStaticMarkup(
      createElement(CompareProvider, {
        page: { categorySlug: 'aceite-de-motor', attributes: true, shopFilterOn: false, filterColumn: true, productHref: '/producto/{slug}' },
        records: [],
        strings: compareStrings(createTranslator({ locale: 'es-ES', messages, namespace: 'Compare' }) as unknown as CompareTranslator),
      }, child),
    );
    expect(html).toBe('<ul data-testid="child">x</ul>');
  });
});
