import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProductAttributes, PublicProductPage } from '@/server/catalogue/product-page';
import { buildProductJsonLd, serializeJsonLd } from '@/server/catalogue/product-jsonld';

import messages from '../../messages/es-ES.json';

// S15.3 (US-15.3) ACs 36 to 40, the page's wiring: the real product page is rendered over a product the
// reader returns (the pattern of category-subcategory-links.test.ts: the loaders are mocked, the page and its
// components are real, the copy is the real es-ES message file). What is proved here is what the page does
// with `product.attributes`: which rows it builds, in which order, the Spanish word of each oil family, the
// number behind the approvals control, where the card sits, and that a null reader answer draws nothing. The
// reader itself (category gate, held values) is integration/product-page.test.ts. No database.

const { productHolder, similarHolder } = vi.hoisted(() => ({
  productHolder: { current: null as unknown },
  // The similar read (S17.3): [] by default, so no block; without this mock the real reader would reach getDb().
  similarHolder: { current: [] as unknown[] },
}));

vi.mock('next-intl/server', async () => {
  const { createTranslator: create } = await import('use-intl/core');
  const real = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: 'Product') => create({ locale: 'es-ES', messages: real, namespace }),
  };
});
vi.mock('@/server/car/context', async () => {
  const state = await import('@/server/car/state');
  return {
    getCarContext: async () => ({ state: 'none', path: null }),
    openedWithCoche: state.openedWithCoche,
    selectedSlug: state.selectedSlug,
  };
});
vi.mock('@/server/catalogue/product-fit', () => ({
  getProductFit: async () => ({ banner: null, vehicles: [] }),
}));
vi.mock('@/server/catalogue/product-page', () => ({
  getPublicProductBySlug: async () => productHolder.current,
}));
vi.mock('@/server/catalogue/similar-products', () => ({
  getSimilarProducts: async () => similarHolder.current,
}));

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });

const offer = (offerId: number, priceCents: number) => ({
  offerId,
  shopName: `Tienda ${offerId}`,
  priceCents,
  priceUpdatedAt: new Date('2026-10-01T10:00:00Z'),
  isBestPrice: offerId === 1,
});

const NO_ATTRIBUTES: ProductAttributes = { viscosity: null, volume: null, acea: null, oilType: null, approvals: null };
const ALL: ProductAttributes = {
  viscosity: '10W-40',
  volume: '1,5\u00a0L',
  acea: ['A3/B4', 'C2'],
  oilType: 'semi-synthetic',
  approvals: ['VW 504 00', 'VW 507 00', 'MB-Freigabe 229.51'],
};

const product = (attributes: ProductAttributes | null, o: Partial<PublicProductPage> = {}): PublicProductPage => ({
  slug: 'aceite-prueba',
  title: 'Aceite de prueba',
  brand: 'MarcaF',
  partNumber: 'REF-1',
  ean: '2000000000015',
  description: 'Texto plano de la descripcion',
  offers: [offer(1, 1149), offer(2, 1299)],
  categorySlug: 'aceite-de-motor',
  categoryTrail: [
    { slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche' },
    { slug: 'aceite-de-motor', name: 'Aceite de motor' },
  ],
  demoOnly: false,
  indexable: true,
  attributes,
  pricePerLitreCents: null,
  // Two offers from two shops (Tienda 1, Tienda 2) at 1149 and 1299 (S17.3 D-2, D-6).
  shopCount: 2,
  savingCents: 150,
  ...o,
});

async function render(page: PublicProductPage): Promise<string> {
  productHolder.current = page;
  const { default: ProductPage } = await import('@/app/(public)/producto/[slug]/page');
  return renderToStaticMarkup(await ProductPage({ params: Promise.resolve({ slug: page.slug }) }));
}

const terms = (html: string) => [...html.matchAll(/<dt\b[^>]*>(.*?)<\/dt>/g)].map((match) => match[1]);
const card = (html: string) => html.match(/<section\b[^>]*data-testid="product-attributes"[\s\S]*?<\/section>/)?.[0] ?? '';
const textOf = (html: string) => html.replace(/<[^>]+>/g, '');

beforeEach(() => {
  productHolder.current = null;
  similarHolder.current = [];
});

describe('the product page builds the Características card from product.attributes (AC 36, 38)', () => {
  it('draws the five rows in the spec order with the labels of the message file, and the values as the reader gave them', async () => {
    const html = await render(product(ALL));
    const section = card(html);

    expect(section).not.toBe('');
    expect(section).toContain(`>${messages.Product.attributesHeading}</h2>`);
    expect(terms(section)).toEqual([
      messages.Product.attributeLabel.viscosity,
      messages.Product.attributeLabel.volume,
      messages.Product.attributeLabel.acea,
      messages.Product.attributeLabel.oilType,
      messages.Product.attributeLabel.approvals,
    ]);
    const text = textOf(section);
    expect(text).toContain('10W-40');
    expect(text).toContain('1,5\u00a0L');
    expect(text).toContain('A3/B4, C2');
    for (const item of ALL.approvals ?? []) expect(text).toContain(item);
  });

  it.each([
    ['synthetic', 'Sintético'],
    ['semi-synthetic', 'Semisintético'],
    ['mineral', 'Mineral'],
  ] as const)('shows the oil family %s as the Spanish word %s, from the message file and never the key', async (family, word) => {
    const section = card(await render(product({ ...NO_ATTRIBUTES, oilType: family })));
    expect(word).toBe(t(`oilType.${family}`));
    expect(textOf(section)).toContain(word);
    expect(textOf(section)).not.toContain(family === 'semi-synthetic' ? 'semi-synthetic' : family);
  });

  it('sits directly under the offers and above the description, between them on the page', async () => {
    const html = await render(product(ALL));
    const offers = html.indexOf(messages.Product.offersHeading);
    const cardAt = html.indexOf('data-testid="product-attributes"');
    const description = html.indexOf(`>${messages.Product.descriptionHeading}</h2>`);
    expect(offers).toBeGreaterThan(-1);
    expect(cardAt).toBeGreaterThan(offers);
    expect(description).toBeGreaterThan(cardAt);
  });

  it('leaves the hero list as it was: only Referencia and EAN, whatever the card holds', async () => {
    const html = await render(product(ALL));
    const hero = html.slice(0, html.indexOf('data-testid="product-attributes"'));
    expect(terms(hero)).toEqual([messages.Product.partNumber, messages.Product.ean]);
  });

  it('shows markup characters of an approvals item as literal characters, never as markup', async () => {
    const html = await render(product({ ...NO_ATTRIBUTES, approvals: ['<b>VW</b> 504 00'] }));
    expect(card(html)).not.toContain('<b>');
    expect(card(html)).toContain('&lt;b&gt;VW&lt;/b&gt; 504 00');
  });
});

describe('an absent attribute draws no row, and none held draws no card (AC 37, 39)', () => {
  it('draws only the held attributes, in the spec order, when some are absent', async () => {
    const html = await render(product({ ...NO_ATTRIBUTES, viscosity: '5W-30', approvals: ['VW 504 00'] }));
    expect(terms(card(html))).toEqual([messages.Product.attributeLabel.viscosity, messages.Product.attributeLabel.approvals]);
  });

  it('draws no heading, block, placeholder or dash when the reader gives null: the page is the page without the card', async () => {
    const withNull = await render(product(null));
    const withEmpty = await render(product({ ...NO_ATTRIBUTES }));

    for (const html of [withNull, withEmpty]) {
      expect(html).not.toContain('product-attributes');
      expect(html).not.toContain(messages.Product.attributesHeading);
      for (const label of Object.values(messages.Product.attributeLabel)) expect(html).not.toContain(label);
    }
    expect(withEmpty).toBe(withNull);
  });

  it('keeps every other part of the page when a card is drawn: the offers, prices, description and structured data (AC 40)', async () => {
    const without = await render(product(null));
    const withCard = await render(product(ALL));
    // The page with the card, minus the card, its side wrapper and the two layout hooks the card brings
    // (S17.3 D-20: `withCard` on the layout, `stackOnWide` on the hero), is the page without it.
    expect(withCard).toMatch(/ _withCard_\w+/);
    expect(withCard).toMatch(/ _stackOnWide_\w+/);
    expect(without).not.toMatch(/_withCard_|_stackOnWide_|_side_/);
    const minusCard = withCard
      .replace(card(withCard), '')
      .replace(/<div class="_side_\w+"><\/div>/, '')
      .replace(/ _withCard_\w+/, '')
      .replace(/ _stackOnWide_\w+/, '');
    expect(minusCard).toBe(without);
    expect(without).toContain(messages.Product.offersHeading);
    expect(without).toContain('Texto plano de la descripcion');
    expect(without).toContain('application/ld+json');
  });
});

describe('the approvals control is wired from the number held (06-ux States)', () => {
  const approvals = (n: number) => Array.from({ length: n }, (_, index) => `Homologación demo ${index + 1}`);
  const withApprovals = (n: number) => render(product({ ...NO_ATTRIBUTES, approvals: approvals(n) }));

  it.each([1, 8])('%i approvals: no control', async (n) => {
    expect(card(await withApprovals(n))).not.toContain('<details');
  });

  it.each([
    [9, 1],
    [12, 4],
    [20, 12],
  ])('%i approvals: the control reads "Mostrar %i más" with the count behind it, and opened the other label', async (n, behind) => {
    const section = card(await withApprovals(n));
    expect(section).toContain(`>${t('approvalsMore', { count: behind })}</span>`);
    expect(section).toContain(`>${messages.Product.approvalsFewer}</span>`);
    expect(section.match(/<li\b/g)).toHaveLength(n);
    // One list, then the control after it (S17.3 D-21, DL-13): every item before the details, the ones past
    // the eighth marked extra, none inside it.
    const [list, control] = section.split('<details');
    expect(list.match(/<li\b/g)).toHaveLength(n);
    expect(list.match(/data-extra=""/g)).toHaveLength(behind);
    expect(control).not.toMatch(/<li\b/);
  });
});

describe('the attributes are in no structured data (AC 40)', () => {
  it('builds the same JSON-LD with and without attributes: nothing of the five reaches it', () => {
    const withAttributes = buildProductJsonLd(product(ALL));
    const without = buildProductJsonLd(product(null));
    expect(withAttributes).toEqual(without);
    const text = serializeJsonLd(withAttributes ?? {});
    for (const held of ['10W-40', '1,5\u00a0L', 'A3/B4', 'VW 504 00', 'semi-synthetic', 'Semisintético']) expect(text).not.toContain(held);
  });
});

// S17.2 (US-17.2) ACs 18 to 20, the page's wiring of `product.pricePerLitreCents`: one line under the lowest price
// and above the VAT line, the offer list left alone, and no line and no gap when the reader gives null. The amount
// itself (the lowest visible offer's, the category gate, a held volume) is integration/product-page.test.ts.
describe('the per-litre line under the lowest price (S17.2, AC 18 to 20)', () => {
  const TWO_SHOPS = [offer(1, 2949), offer(2, 3339)];
  const category = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
  const figure = (html: string) => html.match(/<span\b[^>]*data-testid="product-price-per-litre"[^>]*>[\s\S]*?<\/span><\/span>/)?.[0] ?? '';

  it('draws one line with the figure and its spoken twin, the visible one hidden from assistive technology', async () => {
    const html = await render(product(ALL, { offers: TWO_SHOPS, pricePerLitreCents: 737 }));

    expect(html.match(/data-testid="product-price-per-litre"/g)).toHaveLength(1);
    const line = figure(html);
    expect(line).toMatch(/<span aria-hidden="true">7,37\u00a0€\/L<\/span>/);
    expect(line).toMatch(/<span class="[^"]*">7,37\u00a0€ por litro<\/span>/);
    // The same strings as the message file builds them (U+00A0 before the euro sign).
    expect(category('pricePerLitre', { price: '7,37\u00a0€' })).toBe('7,37\u00a0€/L');
    expect(category('pricePerLitreSpoken', { price: '7,37\u00a0€' })).toBe('7,37\u00a0€ por litro');
    // The visible text carries neither "Desde" nor "por litro": that is the twin's.
    expect(textOf(line.replace(/<span class="[^"]*">[^<]*<\/span>/, ''))).not.toMatch(/Desde|por litro/);
  });

  it('sits under the lowest price and above the VAT line, in the price summary', async () => {
    const html = await render(product(ALL, { offers: TWO_SHOPS, pricePerLitreCents: 737 }));
    const price = html.indexOf('data-testid="product-price"');
    const perLitre = html.indexOf('data-testid="product-price-per-litre"');
    const vat = html.indexOf(messages.Product.vatIncluded);
    expect(price).toBeGreaterThan(-1);
    expect(perLitre).toBeGreaterThan(price);
    expect(vat).toBeGreaterThan(perLitre);
    expect(html.indexOf(messages.Product.offersHeading)).toBeGreaterThan(vat);
  });

  it('shows that one figure only: the offer list keeps pack prices and no offer carries a per-litre figure (AC 19)', async () => {
    const html = await render(product(ALL, { offers: TWO_SHOPS, pricePerLitreCents: 737 }));
    const list = html.slice(html.indexOf(`>${messages.Product.offersHeading}</h2>`));
    expect(list).toContain('29,49\u00a0€');
    expect(list).toContain('33,39\u00a0€');
    expect(list).not.toMatch(/€\/L|por litro|per-litre/);
    expect(html.match(/€\/L/g)).toHaveLength(1);
  });

  it('draws the line with one shop too, under the price and with no "Desde" (AC 18)', async () => {
    const html = await render(product(ALL, { offers: [offer(1, 2949)], pricePerLitreCents: 737 }));
    expect(html).toContain('data-testid="product-price-per-litre"');
    expect(html).not.toContain(`>${messages.Category.priceFrom}</span>`);
  });

  it('draws no line and no gap when the reader gives null, for no volume or another category: the summary is the one of today (AC 20)', async () => {
    const html = await render(product(NO_ATTRIBUTES, { offers: TWO_SHOPS, pricePerLitreCents: null }));
    expect(html).not.toContain('per-litre');
    expect(html).not.toMatch(/€\/L|por litro/);
    expect(html).toContain('data-testid="product-price"');
    expect(html).toContain(messages.Product.vatIncluded);
  });

  it('changes nothing but the line: the page with it, minus it, is the page without it', async () => {
    const without = await render(product(ALL, { offers: TWO_SHOPS, pricePerLitreCents: null }));
    const withLine = await render(product(ALL, { offers: TWO_SHOPS, pricePerLitreCents: 737 }));
    expect(withLine.replace(figure(withLine), '')).toBe(without);
  });

  it('puts no per-litre figure in the structured data (AC 48)', () => {
    const text = serializeJsonLd(buildProductJsonLd(product(ALL, { offers: TWO_SHOPS, pricePerLitreCents: 737 })) ?? {});
    expect(text).not.toMatch(/7[.,]37|por litro|€\/L/);
  });
});
