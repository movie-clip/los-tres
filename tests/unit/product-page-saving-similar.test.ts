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
    model: VEHICLE_CATALOGUE[0].model,
    generation: VEHICLE_CATALOGUE[0].generation,
    powerCv: VEHICLE_CATALOGUE[0].powerCv,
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

// S19.13 T19.13.2 (AC 6, D-7): the product page's breadcrumb, "Inicio", the trail, then the title as the current page.
describe('the product-page breadcrumb (AC 6, 48, D-7)', () => {
  const navOf = (html: string) => /<nav\b[^>]*data-testid="breadcrumb"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';

  it('starts with "Inicio" linking home, then the trail root first, then the title as plain text marked current', async () => {
    const nav = navOf(await render(product()));
    const lis = nav.match(/<li\b[\s\S]*?<\/li>/g) ?? [];
    expect(lis).toHaveLength(4);
    expect(t('breadcrumbHome')).toBe('Inicio');
    expect(lis[0]).toMatch(/<a\b[^>]*href="\/"[^>]*>Inicio<\/a>/);
    expect(lis[1]).toMatch(/<a\b[^>]*href="\/categoria\/mantenimiento-del-coche"[^>]*>Mantenimiento del coche<\/a>/);
    expect(lis[2]).toMatch(/<a\b[^>]*href="\/categoria\/filtros-de-aceite"[^>]*>Filtros de aceite<\/a>/);
    expect(lis[3]).not.toMatch(/<a\b/);
    expect(lis[3]).toMatch(/<span\b[^>]*aria-current="page"[^>]*>Filtro de prueba<\/span>/);
    expect(nav.match(/aria-current/g)).toHaveLength(1);
    // US-20.7 AC 22: the product page draws the trailing-separator form, one more class on the nav.
    expect(/^<nav\b[^>]*class="([^"]*)"/.exec(nav)?.[1].split(' ')).toHaveLength(2);
  });

  it('carries the selected car in every crumb link, home included, as the page\'s other links do', async () => {
    carHolder.current = SELECTED;
    const slug = VEHICLE_CATALOGUE[0].slug;
    const hrefs = [...navOf(await render(product())).matchAll(/href="([^"]*)"/g)].map((match) => match[1].replace(/&amp;/g, '&'));
    expect(hrefs).toEqual([`/?coche=${slug}`, `/categoria/mantenimiento-del-coche?coche=${slug}`, `/categoria/filtros-de-aceite?coche=${slug}`]);
  });

  // US-20.7 ACs 2, 3, 9: the title block (brand and the one h1) is the first thing under the breadcrumb, outside the card.
  it('is followed by the title block, which holds the page\'s one h1, above the columns and outside the card', async () => {
    const html = await render(product());
    const nav = html.indexOf('data-testid="breadcrumb"');
    const block = html.indexOf('data-testid="product-title"');
    expect(block).toBeGreaterThan(nav);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html.indexOf('<h1')).toBeGreaterThan(block);
    expect(html.indexOf('<h1')).toBeLessThan(html.indexOf('data-testid="product-card"'));
    // The block sits right after the nav, as the first child of the stack.
    expect(html.slice(html.indexOf('</nav>', nav))).toMatch(/^<\/nav><div\b[^>]*><div\b[^>]*data-testid="product-title"/);
  });

  it('sits under the demo notice and above the card (AC 48)', async () => {
    const html = await render(product({ demoOnly: true }));
    const notice = html.indexOf('role="note"');
    const nav = html.indexOf('data-testid="breadcrumb"');
    expect(notice).toBeGreaterThan(-1);
    expect(nav).toBeGreaterThan(notice);
    expect(html.indexOf('data-testid="product-card"')).toBeGreaterThan(nav);
  });
});

// S19.13 T19.13.2 (AC 45, 48, D-4): FitBanner is placed, not changed: "no encaja" above the two columns, the other
// three kinds below them; one banner in any state, only with a selected car.
describe('where the fit banner goes (AC 45, 48, D-4)', () => {
  const FIT = { ...VEHICLE_CATALOGUE[0] };
  const at = (html: string, needle: string) => html.indexOf(needle);
  const bannerOf = (html: string) => /<div\b[^>]*data-testid="fit-banner"[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? '';

  it('puts "no encaja" between the breadcrumb and the card, with its text and its link as today', async () => {
    carHolder.current = SELECTED;
    fitHolder.current = { banner: 'no-fit', vehicles: [FIT] };
    const html = await render(product());
    const banner = at(html, 'data-testid="fit-banner"');
    expect(html.match(/data-testid="fit-banner"/g)).toHaveLength(1);
    expect(banner).toBeGreaterThan(at(html, 'data-testid="breadcrumb"'));
    expect(banner).toBeLessThan(at(html, 'data-testid="product-card"'));
    expect(banner).toBeLessThan(at(html, 'data-testid="shops"'));
    expect(bannerOf(html)).toContain('data-fit="no-fit"');
    expect(bannerOf(html)).toContain('Seat León III 1.6 TDI');
    expect(html).toContain('data-testid="fit-banner-link"');
  });

  it.each(['fits', 'unknown', 'unchecked'] as const)('puts the %s banner below the two columns: after the shops note, before the vehicle list', async (kind) => {
    carHolder.current = SELECTED;
    fitHolder.current = { banner: kind, vehicles: [FIT] };
    const html = await render(product());
    const banner = at(html, 'data-testid="fit-banner"');
    expect(html.match(/data-testid="fit-banner"/g)).toHaveLength(1);
    expect(bannerOf(html)).toContain(`data-fit="${kind}"`);
    expect(banner).toBeGreaterThan(at(html, 'data-testid="shops-note"'));
    expect(banner).toBeLessThan(at(html, 'data-testid="vehicle-list"'));
  });

  it('draws no banner without a selected car', async () => {
    expect(await render(product())).not.toContain('fit-banner');
  });
});

// AC 47: the structured data is the same whichever blocks are drawn.
describe('the structured data (AC 47)', () => {
  it('is one script, the same whatever the shops, and holds no spread or same-price figure', async () => {
    const apart = ldsOf(await render(product({ shopCount: 2, savingCents: 650 })));
    const equal = ldsOf(await render(product({ shopCount: 2, savingCents: 0 })));
    expect(apart).toHaveLength(1);
    expect(equal).toHaveLength(1);
    expect(equal).toEqual(apart);
    expect(apart.join('')).not.toMatch(/diferencia|650|6[.,]50|mismo precio/);
  });

  it('is the same with and without a car, a banner and the compatible tag', async () => {
    const without = ldsOf(await render(oilProduct()));
    carHolder.current = SELECTED;
    fitHolder.current = { banner: 'fits', vehicles: [] };
    expect(ldsOf(await render(oilProduct()))).toEqual(without);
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
    // Shops, description and block: three h2 (the card's facts carry no heading since S19.13).
    expect(levels.filter((level) => level === 2)).toHaveLength(3);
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
        oil: { viscosity: '5W-30', volumeMl: 4000, acea: ['A3/B4', 'C2'], pricePerLitreCents: 737, isBestPerLitre: false },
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
      row('aceite-vacio', { categorySlug: 'aceite-de-motor', oil: { viscosity: null, volumeMl: null, acea: null, pricePerLitreCents: null, isBestPerLitre: false } }),
      row('aceite-sin-volumen', { categorySlug: 'aceite-de-motor', oil: { viscosity: '5W-30', volumeMl: null, acea: null, pricePerLitreCents: null, isBestPerLitre: false } }),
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

// US-20.7 ACs 11 to 15 (D-3): the banner of every kind but "no encaja" and a short description sit in the right
// column under the shops; "no encaja" sits between the title block and the columns; a long description keeps its
// card after the vehicle list.
describe('the page order and the two columns (AC 1, 45, 48; US-20.7 ACs 11 to 15)', () => {
  const FIT = { ...VEHICLE_CATALOGUE[0] };
  const SHORT = 'b'.repeat(120);
  const LONG = 'b'.repeat(121);
  const ORDER = [
    ['the breadcrumb', 'data-testid="breadcrumb"'],
    ['the title block', 'data-testid="product-title"'],
    ['the card', 'data-testid="product-card"'],
    ['the shops', 'data-testid="shops"'],
    ['the fit banner', 'data-testid="fit-banner"'],
    ['the description', 'data-testid="product-description"'],
    ['the vehicle list', 'data-testid="vehicle-list"'],
    ['the similar block', 'data-testid="similar-products"'],
  ] as const;
  const NAMES: string[] = ORDER.map(([name]) => name);
  /** The names with `name` moved to sit right before `before`. */
  const moved = (names: string[], name: string, before: string) => {
    const rest = names.filter((one) => one !== name);
    rest.splice(rest.indexOf(before), 0, name);
    return rest;
  };

  /** The landmarks the page draws, in document order. */
  const landmarks = (html: string) =>
    ORDER.filter(([, needle]) => html.includes(needle))
      .map(([name, needle]) => [name, html.indexOf(needle)] as const)
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name);

  async function fullPage(page: PublicProductPage, banner: 'fits' | 'no-fit' = 'fits'): Promise<string> {
    carHolder.current = SELECTED;
    fitHolder.current = { banner, vehicles: [FIT] };
    similarHolder.current = [row('uno')];
    return render(page);
  }

  it('is breadcrumb, title, card, shops, banner, short description, vehicle list, block, for an oil and for a filter (ACs 13, 15)', async () => {
    for (const page of [oilProduct({ description: SHORT }), product({ description: SHORT })]) {
      expect(landmarks(await fullPage(page)), page.slug).toEqual(NAMES);
    }
  });

  it('draws a description of 121 characters after the vehicle list (AC 13)', async () => {
    expect(landmarks(await fullPage(product({ description: LONG })))).toEqual(moved(NAMES, 'the description', 'the similar block'));
  });

  it('draws a short description with a line break inside after the vehicle list (AC 13)', async () => {
    expect(landmarks(await fullPage(product({ description: 'Uno.\nDos.' })))).toEqual(moved(NAMES, 'the description', 'the similar block'));
  });

  it('moves only the "no encaja" banner, to between the title block and the card (ACs 12, 15)', async () => {
    expect(landmarks(await fullPage(oilProduct({ description: SHORT }), 'no-fit'))).toEqual(moved(NAMES, 'the fit banner', 'the card'));
  });

  it('draws the short description right after the shops when there is no banner, and nothing for no description (ACs 13, 14)', async () => {
    similarHolder.current = [];
    const html = await render(product({ description: SHORT }));
    const shopsEnd = html.indexOf('</section>', html.indexOf('data-testid="shops"')) + '</section>'.length;
    expect(html.slice(shopsEnd)).toMatch(/^<section\b[^>]*data-testid="product-description"/);
    expect(await render(product({ description: null }))).not.toContain('product-description');
  });

  it('holds the banner and a short description in the right column, which closes the columns; the rest is outside them (AC 11)', async () => {
    const html = await fullPage(oilProduct({ description: SHORT }));
    const shops = html.indexOf('data-testid="shops"');
    const shopsEnd = html.indexOf('</section>', shops) + '</section>'.length;
    // The shops, the banner, the description, then the right column and the columns close, then the vehicle list.
    expect(html.slice(shopsEnd)).toMatch(
      /^<div\b[^>]*data-testid="fit-banner"[\s\S]*?<section\b[^>]*data-testid="product-description"[\s\S]*?<\/section><\/div><\/div><div\b[^>]*data-testid="vehicle-list"/,
    );
    // The card wrapper closes before the shops wrapper opens: the two are siblings in the columns.
    const cardEnd = html.indexOf('</section>', html.indexOf('data-testid="product-card"')) + '</section>'.length;
    expect(html.slice(cardEnd, shops)).toMatch(/^<\/div><div\b[^>]*><section\b[^>]*$/);
  });

  it('keeps a long description outside the columns, after the vehicle list (AC 13)', async () => {
    const html = await fullPage(product({ description: LONG }));
    const columnsEnd = html.indexOf('</div></div>', html.indexOf('data-testid="fit-banner"'));
    expect(html.indexOf('data-testid="product-description"')).toBeGreaterThan(columnsEnd);
    expect(html.indexOf('data-testid="product-description"')).toBeGreaterThan(html.indexOf('data-testid="vehicle-list"'));
  });

  it('draws no Características card, no side column and no saving summary on any product (AC 14, 46)', async () => {
    for (const page of [oilProduct(), product()]) {
      const html = await fullPage(page);
      expect(html).not.toMatch(/Características|data-testid="shop-(count|line)"|de diferencia|todas al mismo precio/);
      expect(html.match(/data-testid="product-card"/g)).toHaveLength(1);
    }
  });
});
