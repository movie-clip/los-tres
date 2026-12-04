import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import type { CarContext } from '@/server/car/state';
import type { ProductAttributes, PublicProductPage } from '@/server/catalogue/product-page';
import type { SimilarProduct } from '@/server/catalogue/similar-products';

import messages from '../../messages/es-ES.json';

// S17.3 (US-17.3) ACs 1, 2, 7 to 9, 16, 18 to 21, 27, 28, 34 to 36, 37 to 42 and 47, 48, the page's wiring: the
// real product page is rendered over what its readers return (the pattern of product-page-attributes.test.ts:
// readers mocked, page and components real, the copy the real es-ES message file). What is proved here is what
// the page does with `shopCount`, `savingCents` and the similar rows: which of the chip and the line it draws,
// what the block is made of and where it sits, what the links carry, and the order of the page. The readers
// themselves are integration (product-page.test.ts, similar-products.test.ts). No database.

const { productHolder, similarHolder, carHolder, fitHolder, similarCalls } = vi.hoisted(() => ({
  productHolder: { current: null as unknown },
  similarHolder: { current: [] as unknown[] },
  carHolder: { current: { state: 'none', path: null } as unknown },
  fitHolder: { current: { banner: null, vehicles: [] } as unknown },
  similarCalls: { slugs: [] as string[] },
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
  getSimilarProducts: async (slug: string) => {
    similarCalls.slugs.push(slug);
    return similarHolder.current;
  },
}));

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
const category = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });

const offer = (offerId: number, priceCents: number) => ({
  offerId,
  shopName: `Tienda ${offerId}`,
  priceCents,
  priceUpdatedAt: new Date('2026-10-01T10:00:00Z'),
  isBestPrice: offerId === 1,
});

const NO_ATTRIBUTES: ProductAttributes = { viscosity: null, volume: null, acea: null, oilType: null, approvals: null };
const HELD: ProductAttributes = {
  viscosity: '10W-40',
  volume: '1,5 L',
  acea: ['A3/B4'],
  oilType: 'semi-synthetic',
  approvals: ['VW 504 00'],
};

const product = (o: Partial<PublicProductPage> = {}): PublicProductPage => ({
  slug: 'filtro-prueba',
  title: 'Filtro de prueba',
  brand: 'MarcaF',
  partNumber: 'REF-1',
  ean: '2000000000015',
  description: 'Texto plano de la descripcion',
  offers: [offer(1, 2949), offer(2, 3599)],
  categorySlug: 'filtros-de-aceite',
  categoryTrail: [
    { slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche' },
    { slug: 'filtros-de-aceite', name: 'Filtros de aceite' },
  ],
  demoOnly: false,
  indexable: true,
  attributes: null,
  pricePerLitreCents: null,
  shopCount: 2,
  savingCents: 650,
  ...o,
});

const oilProduct = (o: Partial<PublicProductPage> = {}) =>
  product({
    slug: 'aceite-prueba',
    title: 'Aceite de prueba',
    categorySlug: 'aceite-de-motor',
    categoryTrail: [
      { slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche' },
      { slug: 'aceite-de-motor', name: 'Aceite de motor' },
    ],
    attributes: HELD,
    ...o,
  });

const row = (slug: string, o: Partial<SimilarProduct> = {}): SimilarProduct => ({
  slug,
  title: `Titulo ${slug}`,
  brand: 'MarcaF',
  partNumber: 'REF-9',
  lowestPriceCents: 1049,
  offerCount: 2,
  shopCount: 2,
  categorySlug: 'filtros-de-aceite',
  oil: null,
  ...o,
});

async function render(page: PublicProductPage): Promise<string> {
  productHolder.current = page;
  const { default: ProductPage } = await import('@/app/(public)/producto/[slug]/page');
  return renderToStaticMarkup(await ProductPage({ params: Promise.resolve({ slug: page.slug }) }));
}

const NBSP = ' ';
const textOf = (html: string) => html.replace(/<[^>]+>/g, '');
const lineOf = (html: string) => /<p\b[^>]*data-testid="shop-line"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? null;
const chipOf = (html: string) => /<span\b[^>]*data-testid="shop-count"[^>]*>([\s\S]*?)<\/span>/.exec(html)?.[1] ?? null;
/** The block, from its section to the end of it: the section holds no other section. */
const blockOf = (html: string) => /<section\b[^>]*data-testid="similar-products"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
/** Every JSON-LD script of the page, in order: a second script is a finding, so a test never reads only the first. */
const ldsOf = (html: string) => html.match(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/g) ?? [];

const SELECTED: CarContext = {
  state: 'selected',
  vehicle: {
    id: 1,
    slug: VEHICLE_CATALOGUE[0].slug,
    makeSlug: VEHICLE_CATALOGUE[0].makeSlug,
    modelSlug: VEHICLE_CATALOGUE[0].modelSlug,
    name: 'Seat León III 1.6 TDI',
  },
  path: null,
};

beforeEach(() => {
  productHolder.current = null;
  similarHolder.current = [];
  carHolder.current = { state: 'none', path: null };
  fitHolder.current = { banner: null, vehicles: [] };
  similarCalls.slugs = [];
});

describe('the shops in the hero: the chip for one shop, the line for two or more (AC 1, 4 to 9, 16)', () => {
  it('writes the saving line from the shop count and the saving the reader gives: three shops, 6,50 euros (AC 1, 4)', async () => {
    const html = await render(product({ offers: [offer(1, 2949), offer(2, 3300), offer(3, 3599)], shopCount: 3, savingCents: 650 }));
    expect(lineOf(html)).toBe(`3 tiendas, hasta 6,50${NBSP}€ de diferencia`);
    expect(lineOf(html)).toBe(t('savingLine', { count: 3, saving: `6,50${NBSP}€` }));
    expect(chipOf(html)).toBeNull();
  });

  it('writes a four-figure saving with the grouping dot and the non-breaking space before the euro sign (AC 5)', async () => {
    const html = await render(product({ offers: [offer(1, 100), offer(2, 123_550)], shopCount: 2, savingCents: 123_450 }));
    expect(lineOf(html)).toBe(`2 tiendas, hasta 1.234,50${NBSP}€ de diferencia`);
  });

  it('writes "todas al mismo precio" for a saving of zero: no amount, no "0,00", and the label "Desde" still shown (AC 6, 9)', async () => {
    const html = await render(product({ offers: [offer(1, 1500), offer(2, 1500)], shopCount: 2, savingCents: 0 }));
    expect(lineOf(html)).toBe('2 tiendas, todas al mismo precio');
    expect(lineOf(html)).not.toMatch(/€|\d,\d\d/);
    expect(chipOf(html)).toBeNull();
    // "Desde" keeps its rule: two or more visible offers (AC 9).
    expect(html).toContain(`>${messages.Category.priceFrom}</span>`);
  });

  it('keeps the chip and draws no line for one shop with two offers, counting shops and not offers, with "Desde" kept (AC 8, 9, 16)', async () => {
    const html = await render(product({ offers: [offer(1, 2000), offer(2, 3500)], shopCount: 1, savingCents: null }));
    expect(chipOf(html)).toBe('1 tienda');
    expect(html).not.toContain('shop-line');
    expect(html).toContain(`>${messages.Category.priceFrom}</span>`);
  });

  it('keeps the chip for one shop with one offer, and draws no "Desde" and no line (AC 8, 9)', async () => {
    const html = await render(product({ offers: [offer(1, 2949)], shopCount: 1, savingCents: null }));
    expect(chipOf(html)).toBe('1 tienda');
    expect(html).not.toContain('shop-line');
    expect(html).not.toContain(`>${messages.Category.priceFrom}</span>`);
  });

  it.each([
    ['one shop', { shopCount: 1, savingCents: null }],
    ['two shops apart', { shopCount: 2, savingCents: 650 }],
    ['two shops at one price', { shopCount: 2, savingCents: 0 }],
  ] as const)('draws exactly one of the chip and the line for %s: never both, never neither (AC 7, 8)', async (_name, figures) => {
    const html = await render(product(figures));
    expect(Number(chipOf(html) !== null) + Number(lineOf(html) !== null)).toBe(1);
    expect(html.match(/data-testid="shop-(count|line)"/g)).toHaveLength(1);
  });

  it('puts the line after the lowest price and the per-litre figure and before the VAT note, which appears once (AC 2)', async () => {
    const html = await render(oilProduct({ pricePerLitreCents: 737, shopCount: 2, savingCents: 650 }));
    const at = (needle: string) => html.indexOf(needle);
    expect(at('data-testid="product-price"')).toBeGreaterThan(-1);
    expect(at('data-testid="product-price-per-litre"')).toBeGreaterThan(at('data-testid="product-price"'));
    expect(at('data-testid="shop-line"')).toBeGreaterThan(at('data-testid="product-price-per-litre"'));
    expect(at(messages.Product.vatIncluded)).toBeGreaterThan(at('data-testid="shop-line"'));
    expect(html.match(new RegExp(messages.Product.vatIncluded.replace('.', '\\.'), 'g'))).toHaveLength(1);
    expect(at(messages.Product.offersHeading)).toBeGreaterThan(at(messages.Product.vatIncluded));
  });

  it('puts no figure of the line in the structured data, and the same structured data whatever the shops (AC 35, 52)', async () => {
    const apart = ldsOf(await render(product({ shopCount: 2, savingCents: 650 })));
    const equal = ldsOf(await render(product({ shopCount: 2, savingCents: 0 })));
    // Exactly one script in each render, so the comparison below covers every script the page draws.
    expect(apart).toHaveLength(1);
    expect(equal).toHaveLength(1);
    expect(equal).toEqual(apart);
    expect(apart.join('')).not.toMatch(/diferencia|650|6[.,]50|todas al mismo precio/);
  });
});

describe('the "Productos similares" block: absence, place and anatomy (AC 18, 19, 27, 28, 48)', () => {
  it('draws no section, no heading, no container and no text when the read gives nothing (AC 28)', async () => {
    similarHolder.current = [];
    const html = await render(product());
    expect(html).not.toContain('similar-products');
    expect(html).not.toContain(messages.Product.similarHeading);
    expect(html).not.toMatch(/similares|Sin productos/i);
    expect(html).not.toContain('category-card');
    // The page ends with the description, as it did before the block.
    expect(html.lastIndexOf('data-testid="product-description"')).toBeGreaterThan(html.lastIndexOf('data-testid="offer-row"'));
  });

  it('leaves the structured data of a product byte-identical whether or not the block is drawn (AC 35, D-11)', async () => {
    const page = product({ offers: [offer(1, 2949), offer(2, 3300)], shopCount: 2, savingCents: 351 });

    similarHolder.current = [];
    const without = await render(page);
    // Four rows with a title, a slug and a price of their own, none of which the product's data holds.
    similarHolder.current = [
      row('similar-uno', { title: 'Similar Uno', lowestPriceCents: 111 }),
      row('similar-dos', { title: 'Similar Dos', lowestPriceCents: 222 }),
      row('similar-tres', { title: 'Similar Tres', lowestPriceCents: 333 }),
      row('similar-cuatro', { title: 'Similar Cuatro', lowestPriceCents: 444 }),
    ];
    const withBlock = await render(page);

    // Non-vacuity: the structured data exists, and the block is drawn in one render and not in the other.
    expect(ldsOf(without)).toHaveLength(1);
    expect(blockOf(without)).toBe('');
    expect(blockOf(withBlock)).not.toBe('');
    expect(blockOf(withBlock)).toContain('Similar Uno');
    expect(ldsOf(withBlock)).toEqual(ldsOf(without));
    // And no row, slug or price of the block is in any of them.
    expect(ldsOf(withBlock).join('')).not.toMatch(/similar-|Similar |\b(?:111|222|333|444)\b/i);
  });

  it('asks for the block of the page\'s own product and never in the metadata (AC 35, DL-9)', async () => {
    similarHolder.current = [row('uno')];
    await render(product());
    expect(similarCalls.slugs).toEqual(['filtro-prueba']);

    const before = similarCalls.slugs.length;
    vi.stubEnv('SITE_NAME', 'Sitio de prueba');
    const { generateMetadata } = await import('@/app/(public)/producto/[slug]/page');
    await generateMetadata({ params: Promise.resolve({ slug: 'filtro-prueba' }) });
    vi.unstubAllEnvs();
    expect(similarCalls.slugs.length).toBe(before);
  });

  it('is the last section of the page, after the description and after everything else (AC 18)', async () => {
    similarHolder.current = [row('uno'), row('dos')];
    const html = await render(product());
    const block = blockOf(html);
    expect(block).not.toBe('');
    expect(html.indexOf(block)).toBeGreaterThan(html.indexOf('data-testid="product-description"'));
    // Nothing is drawn after the block but the closing tags of the layout and the page.
    expect(html.slice(html.indexOf(block) + block.length)).toBe('</div></main>');
  });

  it('is named by an h2 whose text is the message file\'s, the same for every category, naming no brand (AC 18)', async () => {
    similarHolder.current = [row('uno', { brand: 'Castrol' })];
    for (const page of [product(), oilProduct()]) {
      const block = blockOf(await render(page));
      const heading = /<h2\b([^>]*)>([^<]*)<\/h2>/.exec(block);
      expect(heading?.[2]).toBe(messages.Product.similarHeading);
      expect(heading?.[2]).toBe('Productos similares');
      expect(heading?.[2]).not.toMatch(/Castrol|MarcaF|Más de/);
      const id = /\bid="([^"]+)"/.exec(heading?.[1] ?? '')?.[1];
      expect(id).toBeTruthy();
      // The section and its list are named by that heading.
      expect(block).toMatch(new RegExp(`^<section\\b[^>]*aria-labelledby="${id}"`));
      expect(block).toMatch(new RegExp(`<ul\\b[^>]*aria-labelledby="${id}"`));
    }
  });

  it('draws one standard row per product given, each a list item with an h3 title and one link, nothing padded (AC 19, 27)', async () => {
    for (const rows of [[row('uno')], [row('uno'), row('dos'), row('tres'), row('cuatro')]]) {
      similarHolder.current = rows;
      const block = blockOf(await render(product()));
      expect(block.match(/data-testid="category-card"/g)).toHaveLength(rows.length);
      expect(block.match(/<h3\b/g)).toHaveLength(rows.length);
      expect(block.match(/<h2\b/g)).toHaveLength(1);
      expect(block.match(/<a\b/g)).toHaveLength(rows.length);
      expect(block).not.toMatch(/<button\b|<details\b|<form\b|<h1\b|<h4\b/);
      rows.forEach((one, index) => {
        expect(block.match(/<h3\b[\s\S]*?<\/h3>/g)?.[index]).toContain(`>${one.title}</a>`);
      });
    }
  });

  it('keeps the page\'s headings in order: one h1, h2 for each section including the block, h3 only for the block rows (AC 48)', async () => {
    similarHolder.current = [row('uno'), row('dos')];
    const html = await render(oilProduct());
    const levels = [...html.matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    expect(levels.filter((level) => level === 3)).toHaveLength(2);
    // Offers, attributes card, description and block: four h2.
    expect(levels.filter((level) => level === 2)).toHaveLength(4);
    // No level is skipped: an h3 only after an h2, and the first heading is the h1.
    expect(levels[0]).toBe(1);
    levels.forEach((level, index) => {
      if (index > 0) expect(level).toBeLessThanOrEqual(levels[index - 1] + 1);
    });
    expect(html.indexOf('<h3')).toBeGreaterThan(html.indexOf(`>${messages.Product.similarHeading}</h2>`));
  });
});

describe('the rows of the block: what each draws (AC 16, 19, 20, 21)', () => {
  it('leaves out the brand line and the Ref. line a product does not have, and draws them when it does (AC 19)', async () => {
    similarHolder.current = [row('con', { brand: 'Bosch', partNumber: 'OF-3306' }), row('sin', { brand: null, partNumber: null })];
    const [con, sin] = blockOf(await render(product())).split('data-testid="category-card"').slice(1);
    expect(con).toContain('data-testid="card-brand"');
    expect(con).toContain(`>${category('specRef', { partNumber: 'OF-3306' })}</span>`);
    expect(sin).not.toContain('card-brand');
    expect(sin).not.toContain('card-spec');
  });

  it('writes "Desde" for two or more offers only, the price of the lowest visible offer, and the chip from the shop count (AC 9, 16)', async () => {
    similarHolder.current = [
      row('dos-ofertas-una-tienda', { offerCount: 2, shopCount: 1, lowestPriceCents: 1049 }),
      row('una-oferta', { offerCount: 1, shopCount: 1, lowestPriceCents: 1295 }),
      row('cuatro-tiendas', { offerCount: 5, shopCount: 4, lowestPriceCents: 635 }),
    ];
    const [a, b, c] = blockOf(await render(product())).split('data-testid="category-card"').slice(1);
    // Two offers of one shop: "Desde" (offers) and "1 tienda" (shops), the divergence of D-2.
    expect(a).toContain(`data-testid="card-price-from">${messages.Category.priceFrom}<`);
    expect(a).toContain(`data-testid="card-price">10,49${NBSP}€<`);
    expect(a).toMatch(/data-testid="card-shop-count">1 tienda</);
    expect(b).not.toContain('card-price-from');
    expect(b).toContain(`data-testid="card-price">12,95${NBSP}€<`);
    expect(b).toMatch(/data-testid="card-shop-count">1 tienda</);
    expect(c).toContain('card-price-from');
    expect(c).toMatch(/data-testid="card-shop-count">4 tiendas</);
  });

  it('draws no tag and no per-litre figure on a filter row, whatever the oil data says (AC 20)', async () => {
    similarHolder.current = [row('filtro', { oil: null })];
    const block = blockOf(await render(product()));
    expect(block).not.toMatch(/card-tags|card-tag"|card-price-per-litre|€\/L|por litro/);
  });

  it('draws the S17.2 tags and the per-litre figure on an engine-oil row, from its own oil data (AC 20)', async () => {
    similarHolder.current = [
      row('aceite', {
        categorySlug: 'aceite-de-motor',
        lowestPriceCents: 2949,
        oil: { viscosity: '5W-30', volumeMl: 4000, acea: ['A3/B4', 'C2'], pricePerLitreCents: 737 },
      }),
    ];
    const block = blockOf(await render(oilProduct()));
    expect(block.match(/data-tag="(\w+)"/g)).toEqual(['data-tag="viscosity"', 'data-tag="volume"', 'data-tag="acea"']);
    expect(textOf(block)).toContain('5W-30');
    expect(textOf(block)).toContain(`4${NBSP}L`);
    expect(textOf(block)).toContain('A3/B4, C2');
    expect(block).toMatch(/data-testid="card-price-per-litre"/);
    expect(textOf(block)).toContain(`7,37${NBSP}€/L`);
  });

  it('draws a plain row for an oil holding no attribute and no per-litre line for an oil with no stored volume (AC 20)', async () => {
    similarHolder.current = [
      row('aceite-vacio', { categorySlug: 'aceite-de-motor', oil: { viscosity: null, volumeMl: null, acea: null, pricePerLitreCents: null } }),
      row('aceite-sin-volumen', { categorySlug: 'aceite-de-motor', oil: { viscosity: '5W-30', volumeMl: null, acea: null, pricePerLitreCents: null } }),
    ];
    const [vacio, sinVolumen] = blockOf(await render(oilProduct())).split('data-testid="category-card"').slice(1);
    expect(vacio).not.toMatch(/card-tags|card-price-per-litre/);
    expect(sinVolumen).toContain('data-tag="viscosity"');
    expect(sinVolumen).not.toContain('data-tag="volume"');
    expect(sinVolumen).not.toContain('card-price-per-litre');
  });

  it('draws no fit mark and no group heading, with a selected car and without (AC 21)', async () => {
    similarHolder.current = [row('uno'), row('dos')];
    for (const car of [{ state: 'none', path: null }, SELECTED]) {
      carHolder.current = car;
      fitHolder.current = { banner: car.state === 'selected' ? 'fits' : null, vehicles: [] };
      const block = blockOf(await render(product()));
      expect(block).not.toMatch(/fit-mark|listing-group|data-fit=/);
      expect(block.match(/<h[1-6]\b/g)).toHaveLength(3);
    }
  });
});

describe('the car in the links of the block (AC 34, 36)', () => {
  const hrefs = (block: string) => [...block.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((match) => match[1].replace(/&amp;/g, '&'));

  it('carries no coche in any link of the block when no car is selected, and no /go/ link (AC 34, 36)', async () => {
    similarHolder.current = [row('uno'), row('dos'), row('tres')];
    const found = hrefs(blockOf(await render(product())));
    expect(found).toEqual(['/producto/uno', '/producto/dos', '/producto/tres']);
    expect(blockOf(await render(product()))).not.toMatch(/\/go\/|coche/);
  });

  it('puts the selected car, and only it, at the end of each row link, with the same rows in the same order (AC 34)', async () => {
    similarHolder.current = [row('uno'), row('dos'), row('tres')];
    const without = hrefs(blockOf(await render(product())));
    carHolder.current = SELECTED;
    const block = blockOf(await render(product()));
    const withCar = hrefs(block);
    expect(withCar).toEqual(without.map((href) => `${href}?coche=${VEHICLE_CATALOGUE[0].slug}`));
    expect(block).not.toMatch(/\/go\//);
    // The block's rows and their text are the same whatever the car.
    carHolder.current = { state: 'none', path: null };
    expect(textOf(block)).toBe(textOf(blockOf(await render(product()))));
  });

  it('carries no car for an unrecognised or unavailable one: only a selected car travels (AC 34)', async () => {
    similarHolder.current = [row('uno')];
    for (const car of [{ state: 'unrecognised', raw: 'nada', path: null }, { state: 'unavailable', path: null }]) {
      carHolder.current = car;
      expect(hrefs(blockOf(await render(product())))).toEqual(['/producto/uno']);
    }
  });
});

describe('the page order and the layout hooks (AC 37 to 42, 47)', () => {
  const FIT = { ...VEHICLE_CATALOGUE[0] };
  const ORDER = [
    ['the hero', '<h1'],
    ['the fit banner', 'data-testid="fit-banner"'],
    ['the offers', `>${messages.Product.offersHeading}</h2>`],
    ['the attributes card', 'data-testid="product-attributes"'],
    ['the vehicle list', 'data-testid="vehicle-list"'],
    ['the description', 'data-testid="product-description"'],
    ['the similar block', 'data-testid="similar-products"'],
  ] as const;

  /** The landmarks the page draws, in document order. */
  const landmarks = (html: string) =>
    ORDER.filter(([, needle]) => html.includes(needle))
      .map(([name, needle]) => [name, html.indexOf(needle)] as const)
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name);

  async function fullPage(page: PublicProductPage): Promise<string> {
    carHolder.current = SELECTED;
    fitHolder.current = { banner: 'fits', vehicles: [FIT] };
    similarHolder.current = [row('uno')];
    return render(page);
  }

  it('is hero, fit banner, offers, card, vehicle list, description, block for an oil with its card (AC 42)', async () => {
    expect(landmarks(await fullPage(oilProduct()))).toEqual(ORDER.map(([name]) => name));
  });

  it('is the same order without the card, for any other category and for an oil that holds no attribute (AC 40, 42)', async () => {
    const expected = ORDER.map(([name]) => name).filter((name) => name !== 'the attributes card');
    expect(landmarks(await fullPage(product()))).toEqual(expected);
    expect(landmarks(await fullPage(oilProduct({ attributes: null })))).toEqual(expected);
    expect(landmarks(await fullPage(oilProduct({ attributes: NO_ATTRIBUTES })))).toEqual(expected);
  });

  it('wraps the hero, the banner and the offers in one lead on every product page, so the stack is the same one column (AC 39, 40)', async () => {
    for (const page of [product(), oilProduct(), oilProduct({ attributes: null })]) {
      const html = await fullPage(page);
      // The lead opens before the hero (the fit banner has a `lead` class of its own, so this is the first one).
      const lead = html.indexOf('<div class="_lead_');
      expect(lead, page.slug).toBeGreaterThan(-1);
      expect(html.indexOf('<h1')).toBeGreaterThan(lead);
      expect(html.indexOf(`>${messages.Product.offersHeading}</h2>`)).toBeGreaterThan(html.indexOf('<h1'));
      expect(html.indexOf('data-testid="vehicle-list"')).toBeGreaterThan(html.indexOf(`>${messages.Product.offersHeading}</h2>`));
    }
  });

  it('draws the two-column layout and the stacked hero only with the card, and the card in its own side column (AC 37, 38, 40)', async () => {
    const oil = await fullPage(oilProduct());
    expect(oil).toMatch(/class="_layout_\w+ _withCard_\w+"/);
    expect(oil).toMatch(/<section class="_hero_\w+ _stackOnWide_\w+"/);
    const side = /<div class="_side_\w+">([\s\S]*?)<\/section><\/div>/.exec(oil);
    expect(side?.[1]).toContain('data-testid="product-attributes"');
    // The side column holds the card and nothing else: the vehicle list, description and block span both columns.
    expect(side?.[1]).not.toMatch(/vehicle-list|product-description|similar-products/);
    expect(oil.indexOf('_side_')).toBeGreaterThan(oil.indexOf(`>${messages.Product.offersHeading}</h2>`));

    for (const page of [product(), oilProduct({ attributes: null }), oilProduct({ attributes: NO_ATTRIBUTES })]) {
      const html = await fullPage(page);
      expect(html, page.slug).not.toMatch(/_withCard_|_side_|_stackOnWide_/);
      expect(html, page.slug).toMatch(/class="_layout_\w+"/);
    }
  });

  it('draws the block full width below the card column: it is a child of the layout, not of the side column (AC 37)', async () => {
    const oil = await fullPage(oilProduct());
    const afterSide = oil.slice(oil.indexOf('_side_'));
    expect(afterSide.indexOf('data-testid="similar-products"')).toBeGreaterThan(afterSide.indexOf('</section></div>'));
  });
});
