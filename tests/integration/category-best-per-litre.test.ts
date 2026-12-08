import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicCategoryPage, type PublicCategoryPage } from '@/server/catalogue/category-page';
import type { CategorySort } from '@/server/catalogue/category-query';
import { getPublicSearchPage } from '@/server/catalogue/search-page';

import { CAR, OTHER_MAKE } from '../support/car';
import { insertCategory, insertFeed, insertFitment, insertListedProduct, insertShop, vehicleIdBySlug } from '../support/catalogue';
import { resetDatabase } from '../support/db';

vi.setConfig({ testTimeout: 30_000 });

// S19.6 T19.6.2 (TT-3; AC 11, 37): "Mejor €/L" is the lowest per-litre figure over every product the category or
// group lists for the visitor's car, on every page, before any brand or attribute selection, and only with two
// distinct figures. Each category below is its own world; the figures are hand-computed (price in cents for the
// volume: 1.000 c for 1 L is 1.000 c/L, 5.000 c for 10 L is 500 c/L). Invented data only.

const PAGING = 'aceites-paginas';
const CARS = 'aceites-coche';
const TIE = 'aceites-empate';
const SINGLE = 'aceites-una-cifra';
const PLAIN = 'filtros-sin-aceite';
const GROUP = 'grupo-aceites';
const LEAF_ONE = 'aceites-hoja-uno';
const LEAF_TWO = 'aceites-hoja-dos';
const TERM = 'empatelitro';

let carId = 0;

beforeAll(async () => {
  await resetDatabase();
  carId = await vehicleIdBySlug(CAR.slug);
  const otherId = await vehicleIdBySlug(OTHER_MAKE.slug);
  const parent = await insertCategory({ slug: 'grupo-de-pruebas-litro', name: 'Grupo de pruebas' });
  const leaf = async (slug: string, parentId = parent.id) =>
    (await insertCategory({ slug, name: slug, parentId, filterSet: 'engine_oil' })).id;
  const oil = (slug: string, categoryId: number, priceCents: number, volumeMl: number | null, o: { brand?: string; title?: string } = {}) =>
    insertListedProduct({
      slug,
      prices: [priceCents],
      categoryId,
      title: o.title ?? `Aceite ${slug}`,
      brand: o.brand ?? 'Otra',
      extra: { brandNormalised: (o.brand ?? 'Otra').toUpperCase(), attrVolumeMl: volumeMl },
    });

  // Paging: 25 oils of 1 L at 10,00..10,24 € fill page 1 by price; the 10 L one at 50,00 € (500 c/L) is on page 2.
  const paging = await leaf(PAGING);
  for (let i = 0; i < 25; i += 1) await oil(`litro-${i}`, paging, 1000 + i, 1000);
  await oil('bidon-diez', paging, 5000, 10_000, { brand: 'Grande' });

  // Cars: N does not fit the car (a fitment to another car only) and is the cheapest per litre; M fits; K is unknown.
  const cars = await leaf(CARS);
  const fitFeed = await insertFeed((await insertShop({ name: 'Tienda fitments' })).id);
  const n = await oil('coche-no-cabe', cars, 100, 1000);
  const m = await oil('coche-cabe', cars, 800, 1000);
  await oil('coche-sin-datos', cars, 900, 1000);
  await insertFitment(n.id, otherId, fitFeed);
  await insertFitment(m.id, carId, fitFeed);

  // Tie: two at 700 c/L and one at 800 c/L; their titles match TERM for the search case.
  const tie = await leaf(TIE);
  await oil('empate-a', tie, 700, 1000, { title: `Aceite ${TERM} a` });
  await oil('empate-b', tie, 1400, 2000, { title: `Aceite ${TERM} b` });
  await oil('empate-caro', tie, 800, 1000, { title: `Aceite ${TERM} caro` });

  // A single figure: two at 700 c/L, and one with no volume (no figure at all).
  const single = await leaf(SINGLE);
  await oil('una-a', single, 700, 1000);
  await oil('una-b', single, 2800, 4000);
  await oil('una-sin-volumen', single, 100, null);

  // Filter set none: the attributes are stored but never shown, so no row has a figure or a tag.
  const plain = (await insertCategory({ slug: PLAIN, name: PLAIN, parentId: parent.id })).id;
  await oil('filtro-a', plain, 500, 1000);
  await oil('filtro-b', plain, 900, 1000);

  // A group of two leaves: the group's best is in leaf one (600 c/L), leaf two's own best is 650 c/L.
  const group = await insertCategory({ slug: GROUP, name: 'Grupo aceites' });
  const one = await leaf(LEAF_ONE, group.id);
  const two = await leaf(LEAF_TWO, group.id);
  await oil('hoja-uno-a', one, 600, 1000);
  await oil('hoja-dos-a', two, 650, 1000);
  await oil('hoja-dos-b', two, 700, 1000);
});
afterAll(async () => {
  await closeDb();
});

async function page(
  slug: string,
  o: { page?: number; brand?: string; sort?: CategorySort; car?: boolean; volumeMl?: number } = {},
): Promise<PublicCategoryPage> {
  const read = await getPublicCategoryPage(
    slug,
    o.page ?? 1,
    o.brand ?? null,
    o.sort ?? 'price-asc',
    o.car ? carId : null,
    null,
    o.volumeMl ?? null,
    null,
  );
  if (read === null) throw new Error(`${slug} has no page`);
  return read;
}

/** The slugs the page tags "Mejor €/L", in listing order. */
const tagged = (read: PublicCategoryPage) => read.products.filter((card) => card.oil?.isBestPerLitre).map((card) => card.slug);

describe('"Mejor €/L" over the listed set (TT-3, AC 11, 37)', () => {
  it('a product on page 2 holds the lowest figure: it is tagged there, and nothing on page 1 is', async () => {
    const first = await page(PAGING);
    expect(first.products).toHaveLength(24);
    expect(tagged(first)).toEqual([]);
    const second = await page(PAGING, { page: 2 });
    expect(second.products.map((card) => card.slug)).toContain('bidon-diez');
    expect(tagged(second)).toEqual(['bidon-diez']);
  });

  it('the sort does not move it: by price per litre the 10 L oil leads page 1 and keeps the tag', async () => {
    const read = await page(PAGING, { sort: 'price-per-litre' });
    expect(read.products[0].slug).toBe('bidon-diez');
    expect(tagged(read)).toEqual(['bidon-diez']);
    expect(tagged(await page(PAGING, { sort: 'price-desc' }))).toEqual(['bidon-diez']);
  });

  it('a brand selection does not move it: without the best product no card is tagged, with it the tag stays', async () => {
    const others = await page(PAGING, { brand: 'otra' });
    expect(others.selectedBrand?.slug).toBe('otra');
    expect(tagged(others)).toEqual([]);
    expect(tagged(await page(PAGING, { brand: 'grande' }))).toEqual(['bidon-diez']);
  });

  it('an attribute selection does not move it: 1 L only tags nothing, 10 L tags the best product', async () => {
    const litre = await page(PAGING, { volumeMl: 1000 });
    expect(litre.productCount).toBe(25);
    expect(tagged(litre)).toEqual([]);
    expect(tagged(await page(PAGING, { volumeMl: 10_000 }))).toEqual(['bidon-diez']);
  });

  it('with a car the cheaper no-fit product is dropped from the scope; without a car it is the best', async () => {
    expect(tagged(await page(CARS))).toEqual(['coche-no-cabe']);
    const withCar = await page(CARS, { car: true });
    expect(withCar.products.map((card) => card.slug)).toEqual(['coche-cabe', 'coche-sin-datos']);
    expect(tagged(withCar)).toEqual(['coche-cabe']);
  });

  it('a tie at the lowest tags every tied product', async () => {
    expect(tagged(await page(TIE))).toEqual(['empate-a', 'empate-b']);
  });

  it('a single distinct figure tags none, and a product with no volume is never tagged', async () => {
    const read = await page(SINGLE);
    expect(read.products.map((card) => card.oil?.pricePerLitreCents)).toEqual([null, 700, 700]);
    expect(tagged(read)).toEqual([]);
  });

  it('a category whose filter set is none tags none', async () => {
    const read = await page(PLAIN);
    expect(read.products).toHaveLength(2);
    expect(read.products.every((card) => card.oil === null)).toBe(true);
  });

  it('a group page decides over its whole subtree; the leaf decides over its own', async () => {
    expect(tagged(await page(GROUP))).toEqual(['hoja-uno-a']);
    expect(tagged(await page(LEAF_TWO))).toEqual(['hoja-dos-a']);
  });

  it('the search page tags none, even where the category tags two', async () => {
    for (const vehicleId of [null, carId]) {
      const read = await getPublicSearchPage(TERM, 1, vehicleId);
      if (read?.state !== 'results') throw new Error('no search results');
      expect(read.products.map((card) => card.slug).sort()).toEqual(['empate-a', 'empate-b', 'empate-caro']);
      expect(read.products.map((card) => card.oil?.pricePerLitreCents).sort()).toEqual([700, 700, 800]);
      expect(read.products.every((card) => card.oil?.isBestPerLitre === false)).toBe(true);
    }
  });
});
