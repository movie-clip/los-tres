import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import type { CarContext } from '@/server/car/state';
import type { ProductAttributes, PublicProductPage } from '@/server/catalogue/product-page';
import { buildProductJsonLd, serializeJsonLd } from '@/server/catalogue/product-jsonld';

import messages from '../../messages/es-ES.json';

// S19.13 T19.13.2 (ACs 7 to 15), the product card on the real page: the real product page is rendered over what
// its readers return (readers mocked, page and components real, the copy the real es-ES message file). What is
// proved here is what the page puts in the card: the tags (the compatible tag only with a car and a real fit; the
// engine-oil tags and the per-litre figure only with what the reader holds), the facts (Homologaciones, "Desde" only
// with two or more lines, Referencia, EAN), the two forms of the facts, and that a product with none of them shows
// the image, the brand and the title only. The reader itself is integration/product-page.test.ts. No database.

const { productHolder, carHolder, fitHolder } = vi.hoisted(() => ({
  productHolder: { current: null as unknown },
  carHolder: { current: { state: 'none', path: null } as unknown },
  fitHolder: { current: { banner: null, vehicles: [] } as unknown },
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
    getCarContext: async () => carHolder.current,
    openedWithCoche: state.openedWithCoche,
    selectedSlug: state.selectedSlug,
  };
});
vi.mock('@/server/catalogue/product-fit', () => ({
  getProductFit: async () => fitHolder.current,
}));
vi.mock('@/server/catalogue/product-page', () => ({
  getPublicProductBySlug: async () => productHolder.current,
}));
vi.mock('@/server/catalogue/similar-products', () => ({
  getSimilarProducts: async () => [],
}));

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
const NBSP = ' ';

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
  volume: `1,5${NBSP}L`,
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
  // Two offers from two shops (Tienda 1, Tienda 2) at 1149 and 1299.
  shopCount: 2,
  savingCents: 150,
  ...o,
});

const SELECTED: CarContext = {
  state: 'selected',
  vehicle: {
    id: 1,
    slug: VEHICLE_CATALOGUE[0].slug,
    makeSlug: VEHICLE_CATALOGUE[0].makeSlug,
    modelSlug: VEHICLE_CATALOGUE[0].modelSlug,
    name: 'Seat León III 1.6 TDI',
    model: VEHICLE_CATALOGUE[0].model,
    generation: VEHICLE_CATALOGUE[0].generation,
    powerCv: VEHICLE_CATALOGUE[0].powerCv,
  },
  path: null,
};

async function render(page: PublicProductPage): Promise<string> {
  productHolder.current = page;
  const { default: ProductPage } = await import('@/app/(public)/producto/[slug]/page');
  return renderToStaticMarkup(await ProductPage({ params: Promise.resolve({ slug: page.slug }) }));
}

const textOf = (html: string) => html.replace(/<[^>]+>/g, '');
/** The card: one section, holding no other section. */
const cardOf = (html: string) => /<section\b[^>]*data-testid="product-card"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
/** The tag list of the card, or '' for none. */
const tagListOf = (html: string) => /<ul\b[^>]*data-testid="product-tags"[\s\S]*?<\/ul>/.exec(cardOf(html))?.[0] ?? '';
const tagKeys = (html: string) => [...tagListOf(html).matchAll(/<li\b[^>]*data-tag="([^"]+)"/g)].map((match) => match[1]);
const tagOf = (html: string, key: string) =>
  new RegExp(`<li\\b[^>]*data-tag="${key}"[^>]*>[\\s\\S]*?</li>`).exec(tagListOf(html))?.[0] ?? '';
/** The wide form of the facts: the first description list of the card (the compact form is the same list again, in the details). */
const factsOf = (html: string) => /<dl\b[\s\S]*?<\/dl>/.exec(cardOf(html))?.[0] ?? '';
const terms = (html: string) => [...html.matchAll(/<dt\b[^>]*>(.*?)<\/dt>/g)].map((match) => match[1]);
/** The compact form: the one details of the card whose summary is the facts toggle. */
const disclosureOf = (html: string) =>
  /<details\b[^>]*>\s*<summary\b[^>]*data-testid="product-facts-toggle"[\s\S]*<\/details>/.exec(cardOf(html))?.[0] ?? '';

beforeEach(() => {
  productHolder.current = null;
  carHolder.current = { state: 'none', path: null };
  fitHolder.current = { banner: null, vehicles: [] };
});

describe('the card tags (AC 10, 11)', () => {
  it('draws the engine-oil tags and the per-litre figure in the spec order, in a list named "Datos principales"', async () => {
    const html = await render(product(ALL, { pricePerLitreCents: 737 }));
    expect(tagListOf(html)).toMatch(/^<ul\b[^>]*aria-label="Datos principales"/);
    expect(tagKeys(html)).toEqual(['viscosity', 'volume', 'acea', 'oilType', 'perLitre']);
    expect(textOf(tagOf(html, 'viscosity'))).toBe('10W-40');
    expect(textOf(tagOf(html, 'volume'))).toBe(`1,5${NBSP}L`);
    expect(textOf(tagOf(html, 'acea'))).toBe('ACEA A3/B4, C2');
    expect(textOf(tagOf(html, 'oilType'))).toBe('Semisintético');
  });

  it('draws the per-litre figure hidden from assistive technology beside its spoken twin', async () => {
    const tag = tagOf(await render(product(ALL, { pricePerLitreCents: 737 })), 'perLitre');
    expect(tag).toMatch(/<span aria-hidden="true">7,37 €\/L<\/span>/);
    expect(tag).toMatch(/<span class="[^"]*">7,37 € por litro<\/span>/);
  });

  it('writes every held ACEA token in its tag: the category row\'s cap of three is not applied', async () => {
    const html = await render(product({ ...NO_ATTRIBUTES, acea: ['A1/B1', 'A3/B4', 'A5/B5', 'C2', 'C3'] }));
    expect(textOf(tagOf(html, 'acea'))).toBe('ACEA A1/B1, A3/B4, A5/B5, C2, C3');
  });

  it('draws only the held tags, and no per-litre tag without a figure (AC 10)', async () => {
    const html = await render(product({ ...NO_ATTRIBUTES, viscosity: '5W-30', oilType: 'mineral' }));
    expect(tagKeys(html)).toEqual(['viscosity', 'oilType']);
    expect(html).not.toMatch(/€\/L|por litro/);
  });

  it('draws no tag list at all for a product with nothing to tag: no empty list, no placeholder', async () => {
    for (const attributes of [null, NO_ATTRIBUTES]) {
      const html = await render(product(attributes));
      expect(html).not.toContain('product-tags');
      expect(html).not.toContain('product-tag');
    }
  });

  it('puts the compatible tag first, with the car named, only with a selected car and a real fit (AC 11)', async () => {
    carHolder.current = SELECTED;
    fitHolder.current = { banner: 'fits', vehicles: [] };
    const html = await render(product(ALL, { pricePerLitreCents: 737 }));
    expect(tagKeys(html)).toEqual(['fits', 'viscosity', 'volume', 'acea', 'oilType', 'perLitre']);
    const fits = tagOf(html, 'fits');
    expect(textOf(fits)).toContain(t('cardFitsTag', { car: 'Seat León III 1.6 TDI' }));
    expect(t('cardFitsTag', { car: 'X' })).toBe('Compatible con tu X');
    // The check mark is a decorative mark: hidden, the words carry the meaning.
    expect(fits).toMatch(/<span\b[^>]*aria-hidden="true"[^>]*>✓<\/span>/);
  });

  it('draws the compatible tag on a product of any category, the only tag of a filter', async () => {
    carHolder.current = SELECTED;
    fitHolder.current = { banner: 'fits', vehicles: [] };
    const html = await render(product(null, { categorySlug: 'filtros-de-aire' }));
    expect(tagKeys(html)).toEqual(['fits']);
  });

  it.each(['no-fit', 'unknown', 'unchecked'] as const)('draws no tag about the car for the %s state (AC 11)', async (banner) => {
    carHolder.current = SELECTED;
    fitHolder.current = { banner, vehicles: [] };
    const html = await render(product(ALL));
    expect(tagKeys(html)).toEqual(['viscosity', 'volume', 'acea', 'oilType']);
    expect(textOf(cardOf(html))).not.toContain('Compatible');
  });

  it('draws no tag about the car without a car or with an unrecognised one (AC 11)', async () => {
    for (const car of [{ state: 'none', path: null }, { state: 'unrecognised', raw: 'nada', path: null }]) {
      carHolder.current = car;
      fitHolder.current = { banner: null, vehicles: [] };
      expect(textOf(cardOf(await render(product(ALL))))).not.toContain('Compatible');
    }
  });
});

describe('the card facts (AC 12, 14)', () => {
  it('draws Homologaciones, Desde, Referencia and EAN in that order, with the labels of the message file', async () => {
    const facts = factsOf(await render(product(ALL)));
    expect(terms(facts)).toEqual([
      messages.Product.attributeLabel.approvals,
      messages.Product.factFrom,
      messages.Product.partNumber,
      messages.Product.ean,
    ]);
    expect(terms(facts)).toEqual(['Homologaciones', 'Desde', 'Referencia', 'EAN']);
    for (const item of ALL.approvals ?? []) expect(textOf(facts)).toContain(item);
    expect(textOf(facts)).toContain('REF-1');
    expect(textOf(facts)).toContain('2000000000015');
  });

  it('writes "Desde" as the first line\'s price, in bold, and its shop: the same price as the first line (AC 12, 28)', async () => {
    const html = await render(product(null, { offers: [offer(1, 1149), offer(2, 1299)] }));
    const facts = factsOf(html);
    expect(facts).toMatch(/<strong\b[^>]*>11,49 €<\/strong> en Tienda 1<\/dd>/);
    const firstLinePrice = /data-testid="offer-price"[^>]*>([^<]*)</.exec(html)?.[1];
    expect(firstLinePrice).toBe(`11,49${NBSP}€`);
  });

  it('draws no "Desde" with one line (AC 12)', async () => {
    const facts = factsOf(await render(product(null, { offers: [offer(1, 1149)], shopCount: 1, savingCents: null })));
    expect(terms(facts)).toEqual(['Referencia', 'EAN']);
    expect(textOf(facts)).not.toContain('Desde');
  });

  it('draws "Desde" for one shop with two offers: it counts lines, not shops (AC 12)', async () => {
    const facts = factsOf(await render(product(null, { offers: [offer(1, 1000), offer(2, 1500)], shopCount: 1, savingCents: null })));
    expect(terms(facts)).toEqual(['Desde', 'Referencia', 'EAN']);
  });

  it('leaves out Referencia and EAN when the product has none', async () => {
    const facts = factsOf(await render(product(ALL, { partNumber: null, ean: null })));
    expect(terms(facts)).toEqual(['Homologaciones', 'Desde']);
  });

  it('writes Referencia and EAN in their own monospace value, set apart from the approvals', async () => {
    const facts = factsOf(await render(product(null)));
    const [ref, ean] = [...facts.matchAll(/<dd\b([^>]*)>([^<]*)<\/dd>/g)].slice(-2);
    expect(ref[2]).toBe('REF-1');
    expect(ean[2]).toBe('2000000000015');
    expect(ref[1]).toBe(ean[1]);
  });

  it('shows the facts twice in the markup: the wide list, and the same list behind one closed native details (AC 15, D-8)', async () => {
    const html = await render(product(ALL));
    const disclosure = disclosureOf(html);
    expect(disclosure).not.toBe('');
    expect(disclosure).not.toMatch(/^<details\b[^>]*\bopen\b/);
    expect(disclosure).toContain(`>${messages.Product.factsShow}</span>`);
    expect(disclosure).toContain(`>${messages.Product.factsHide}</span>`);
    expect(terms(disclosure)).toEqual(terms(factsOf(html)));
    expect(cardOf(html).match(/data-testid="product-facts-toggle"/g)).toHaveLength(1);
    expect(cardOf(html)).not.toMatch(/<script|onclick/);
  });

  it('wires the approvals control from the number held: nine read "Mostrar 1 más" (06-ux States)', async () => {
    const approvals = Array.from({ length: 9 }, (_, index) => `Homologación demo ${index + 1}`);
    const facts = factsOf(await render(product({ ...NO_ATTRIBUTES, approvals })));
    expect(facts).toContain(`>${t('approvalsMore', { count: 1 })}</span>`);
    expect(facts.match(/<li\b/g)).toHaveLength(9);
    expect(facts.match(/data-extra=""/g)).toHaveLength(1);
  });

  it('shows markup characters of an approval as literal characters, never as markup', async () => {
    const facts = factsOf(await render(product({ ...NO_ATTRIBUTES, approvals: ['<b>VW</b> 504 00'] })));
    expect(facts).not.toContain('<b>');
    expect(facts).toContain('&lt;b&gt;VW&lt;/b&gt; 504 00');
  });

  it('has no "Características" card and no second copy of an attribute: each shows once, in the card (AC 14)', async () => {
    const html = await render(product(ALL, { pricePerLitreCents: 737 }));
    expect(html).not.toContain('Características');
    // In the visible form: the tag list once; the facts hold none of the four tag attributes.
    expect(textOf(factsOf(html))).not.toMatch(/10W-40|1,5 L|A3\/B4|Semisintético/);
    expect(textOf(html).match(/10W-40/g)).toHaveLength(1);
    expect(textOf(html).match(/Semisintético/g)).toHaveLength(1);
  });
});

describe('the card with nothing to add (AC 8, 12, 13)', () => {
  // US-20.7 ACs 2, 3, 5: the title and the brand left the card for the title block above the columns.
  it('shows only the image when the product holds no tag, no fact and no brand; the title block holds no brand line', async () => {
    const html = await render(
      product(null, { brand: null, partNumber: null, ean: null, offers: [offer(1, 1149)], shopCount: 1, savingCents: null }),
    );
    const card = cardOf(html);
    expect(card).toContain('role="img"');
    expect(card).not.toMatch(/<h1\b|<dl\b|<details\b|<ul\b|product-brand|product-facts-toggle/);
    expect(html).toContain('>Aceite de prueba</h1>');
    expect(html).not.toContain('product-brand');
  });

  it('draws the brand above the title in the title block, before the card, when there is one (AC 8; US-20.7 AC 2)', async () => {
    const html = await render(product(null));
    expect(cardOf(html)).not.toMatch(/<h1\b|product-brand/);
    const brand = html.indexOf('data-testid="product-brand"');
    expect(brand).toBeGreaterThan(html.indexOf('data-testid="product-title"'));
    expect(brand).toBeLessThan(html.indexOf('<h1'));
    expect(html.indexOf('<h1')).toBeLessThan(html.indexOf('data-testid="product-card"'));
  });

  it('is the page\'s one h1 and carries no price summary, shop count, VAT line, rating, shipping or stock text (AC 9, 13, 46)', async () => {
    const html = await render(product(ALL, { pricePerLitreCents: 737 }));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const card = textOf(cardOf(html));
    // A shop count is "<n> tienda(s)"; the shop names of this fixture are "Tienda <n>", so the count is matched by its number first.
    expect(card).not.toMatch(/\d\s*tiendas?\b|IVA|env[ií]o|stock|valoraci|opini|Nuevo/i);
    expect(cardOf(html)).not.toMatch(/data-testid="(product-price|shop-count|shop-line)"/);
  });
});

describe('the attributes are in no structured data (AC 47)', () => {
  it('builds the same JSON-LD with and without attributes: nothing of the five reaches it', () => {
    const withAttributes = buildProductJsonLd(product(ALL, { pricePerLitreCents: 737 }));
    const without = buildProductJsonLd(product(null));
    expect(withAttributes).toEqual(without);
    const text = serializeJsonLd(withAttributes ?? {});
    for (const held of ['10W-40', '1,5 L', 'A3/B4', 'VW 504 00', 'semi-synthetic', 'Semisintético', '7,37', 'por litro']) {
      expect(text).not.toContain(held);
    }
  });
});
