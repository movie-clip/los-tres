import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicSearchPage, type PublicSearchPage } from '@/server/catalogue/search-page';

import { insertFeed, insertFitment, insertOffer, insertProduct, insertShop, insertVehicle } from '../support/catalogue';
import { resetDatabase } from '../support/db';

vi.setConfig({ testTimeout: 30_000 });

// S17.8 (ACs 13 to 23, 31, 38, 40, 42, 44, 46, 48, 49): the brand and shop choices of a search, over the loader. One
// world per file, read-only cases; every expected number is counted by hand from WORLD.
//
// Products of the term "cribado", lowest price first. F fits the car, U has no data, N does not fit it.
//   p1 Bosch  F  alfa 10,00 and 11,00 (two offers of one shop), beta 12,00
//   p2 Bosch  U  beta 20,00
//   p3 Mahle  N  alfa 30,00
//   p4 Mahle  F  gamma 40,00
//   p5 none   U  alfa 50,00
//   p6 Valeo  N  delta 60,00        (Valeo and delta are held only by a left-out product)
//   p7 Bosch  N  alfa 70,00, gamma 71,00; part number CRIBADO7, whose title does not hold the term
// The code search "CRIBADO7" matches p7 exactly and p8 by its title: p8 Mahle F beta 5,00.
const TERM = 'cribado';
const CODE = 'CRIBADO7';

let carId = 0;

beforeAll(async () => {
  await resetDatabase();
  const car = await insertVehicle();
  const other = await insertVehicle();
  carId = car.id;
  const feeds: Record<string, number> = {};
  for (const name of ['Alfa', 'Beta', 'Gamma', 'Delta']) {
    feeds[name.toLowerCase()] = await insertFeed((await insertShop({ slug: name.toLowerCase(), name })).id);
  }
  const add = async (
    slug: string,
    brand: string | null,
    fit: 'F' | 'U' | 'N',
    offers: [shop: string, priceCents: number][],
    over: { title?: string; partNumber?: string } = {},
  ) => {
    const product = await insertProduct({
      slug,
      title: over.title ?? `Pieza ${TERM} ${slug}`,
      brand,
      brandNormalised: brand?.toUpperCase() ?? null,
      partNumber: over.partNumber ?? null,
      partNumberNormalised: over.partNumber ?? null,
    });
    for (const [shop, priceCents] of offers) await insertOffer({ productId: product.id, feedId: feeds[shop], priceCents });
    if (fit !== 'U') await insertFitment(product.id, fit === 'F' ? car.id : other.id, feeds.alfa);
  };
  await add('p1', 'Bosch', 'F', [['alfa', 1000], ['alfa', 1100], ['beta', 1200]]);
  await add('p2', 'Bosch', 'U', [['beta', 2000]]);
  await add('p3', 'Mahle', 'N', [['alfa', 3000]]);
  await add('p4', 'Mahle', 'F', [['gamma', 4000]]);
  await add('p5', null, 'U', [['alfa', 5000]]);
  await add('p6', 'Valeo', 'N', [['delta', 6000]]);
  await add('p7', 'Bosch', 'N', [['alfa', 7000], ['gamma', 7100]], { title: 'Recambio siete', partNumber: CODE });
  await add('p8', 'Mahle', 'F', [['beta', 500]], { title: `Recambio para ${CODE}` });
});
afterAll(closeDb);

type Choice = { term?: string; page?: number; car?: boolean; brand?: string | null; sort?: 'price-asc' | 'price-desc' | 'name'; shops?: string | null };

const read = ({ term = TERM, page = 1, car = false, brand = null, sort = 'price-asc', shops = null }: Choice = {}) =>
  getPublicSearchPage(term, page, car ? carId : null, brand, sort, shops);

async function results(choice: Choice = {}): Promise<Extract<PublicSearchPage, { state: 'results' }>> {
  const result = await read(choice);
  if (result?.state !== 'results') throw new Error(`expected results, got ${result?.state ?? 'null'}`);
  return result;
}

const listed = (r: { products: { slug: string }[] }) => r.products.map((card) => card.slug);
const brandCounts = (r: { brands: { slug: string; productCount: number }[] }) => r.brands.map((b) => [b.slug, b.productCount]);
const shopCounts = (r: { shops: { slug: string; productCount: number; chosen: boolean }[] }) =>
  r.shops.map((s) => [s.slug, s.productCount, ...(s.chosen ? ['chosen'] : [])]);

describe('the choices of a search with no car (S17.8)', () => {
  it('with nothing chosen lists every match as before and counts each group over all of it (ACs 14, 16, 23)', async () => {
    const r = await results();
    expect(listed(r)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    expect(r).toMatchObject({ sort: 'price-asc', termProductCount: 6, productCount: 6, selectedBrand: null, fit: null });
    expect(r.brands).toEqual([
      { slug: 'bosch', label: 'Bosch', productCount: 2 },
      { slug: 'mahle', label: 'Mahle', productCount: 2 },
      { slug: 'valeo', label: 'Valeo', productCount: 1 },
    ]);
    // alfa sells p1 with two offers and counts it once; no shop has a strip figure on search.
    expect(r.shops).toEqual([
      { slug: 'alfa', name: 'Alfa', productCount: 3, cheapestCount: 0, cheapestTag: null, chosen: false },
      { slug: 'beta', name: 'Beta', productCount: 2, cheapestCount: 0, cheapestTag: null, chosen: false },
      { slug: 'delta', name: 'Delta', productCount: 1, cheapestCount: 0, cheapestTag: null, chosen: false },
      { slug: 'gamma', name: 'Gamma', productCount: 1, cheapestCount: 0, cheapestTag: null, chosen: false },
    ]);
  });

  it('a brand narrows the list and the shop counts, not its own group (ACs 15, 16, 19)', async () => {
    const r = await results({ brand: 'bosch' });
    expect(listed(r)).toEqual(['p1', 'p2']);
    expect(r).toMatchObject({ termProductCount: 6, productCount: 2, selectedBrand: { slug: 'bosch', label: 'Bosch', productCount: 2 } });
    expect(r.brands).toEqual((await results()).brands);
    expect(shopCounts(r)).toEqual([['beta', 2], ['alfa', 1]]);
  });

  it('a shop narrows the list and neither group of counts; several shops are any of them (ACs 15, 16, 19, 38)', async () => {
    const plain = await results();
    const r = await results({ shops: 'alfa' });
    expect(listed(r)).toEqual(['p1', 'p3', 'p5']);
    expect(r).toMatchObject({ productCount: 3, pageCount: 1, termProductCount: 6, selectedBrand: null });
    expect(r.brands).toEqual(plain.brands);
    expect(r.shops).toEqual(plain.shops.map((shop) => ({ ...shop, chosen: shop.slug === 'alfa' })));
    expect(listed(await results({ shops: 'beta,gamma' }))).toEqual(['p1', 'p2', 'p4']);
  });

  it('a brand and a shop both apply; a chosen shop with none of the brand stays at 0 (ACs 16, 19)', async () => {
    const r = await results({ brand: 'bosch', shops: 'alfa,delta' });
    expect(listed(r)).toEqual(['p1']);
    expect(shopCounts(r)).toEqual([['beta', 2], ['alfa', 1, 'chosen'], ['delta', 0, 'chosen']]);
  });

  it('two choices that share no product are filter-empty on page 1, with every group to undo them, and 404 after (ACs 42, 44)', async () => {
    const r = await read({ brand: 'bosch', shops: 'delta' });
    expect(r).toEqual({
      state: 'filter-empty',
      term: TERM,
      sort: 'price-asc',
      termProductCount: 6,
      brands: (await results()).brands,
      selectedBrand: { slug: 'bosch', label: 'Bosch', productCount: 2 },
      shops: [
        { slug: 'beta', name: 'Beta', productCount: 2, cheapestCount: 0, cheapestTag: null, chosen: false },
        { slug: 'alfa', name: 'Alfa', productCount: 1, cheapestCount: 0, cheapestTag: null, chosen: false },
        { slug: 'delta', name: 'Delta', productCount: 0, cheapestCount: 0, cheapestTag: null, chosen: true },
      ],
    });
    expect(await read({ brand: 'bosch', shops: 'delta', page: 2 })).toBeNull();
  });

  it('returns the sort it was given and lists, counts and pages the same products under each (AC 31)', async () => {
    const plain = await results({ brand: 'bosch', shops: 'alfa,beta' });
    for (const sort of ['price-desc', 'name'] as const) {
      const r = await results({ brand: 'bosch', shops: 'alfa,beta', sort });
      expect(r.sort).toBe(sort);
      expect([...listed(r)].sort()).toEqual([...listed(plain)].sort());
      expect({ ...r, sort: null, products: null }).toEqual({ ...plain, sort: null, products: null });
    }
  });

  it('a choice is ignored where the term has no match (AC 45)', async () => {
    expect(await read({ term: 'nadaqueexista', brand: 'bosch', shops: 'alfa', sort: 'name' })).toEqual({ state: 'no-results', term: 'nadaqueexista' });
    expect(await read({ term: '', brand: 'bosch', shops: 'alfa' })).toEqual({ state: 'empty-query', term: '' });
  });

  it('a code search lists the exact match first, and a choice that does not hold it leaves it out (AC 48)', async () => {
    const r = await results({ term: CODE });
    expect(listed(r)).toEqual(['p7', 'p8']);
    expect(listed(await results({ term: CODE, brand: 'bosch' }))).toEqual(['p7']);
    expect(listed(await results({ term: CODE, shops: 'beta' }))).toEqual(['p8']);
  });
});

describe('the choices of a search with a car (S17.8)', () => {
  it('counts the listed products only: the left-out ones, their brand and their shop are in no chip (ACs 18, 21)', async () => {
    const r = await results({ car: true });
    expect(listed(r)).toEqual(['p1', 'p4', 'p2', 'p5']);
    expect(r).toMatchObject({ termProductCount: 4, productCount: 4, fit: { fitsCount: 2, unknownCount: 2, leftOutCount: 2, exactNoFitCount: 0 } });
    expect(brandCounts(r)).toEqual([['bosch', 2], ['mahle', 1]]);
    expect(shopCounts(r)).toEqual([['alfa', 2], ['beta', 2], ['gamma', 1]]);
  });

  it('a brand or a shop held only by left-out products is no choice with the car, and is one without it (AC 21, D-30)', async () => {
    const plain = await results({ car: true });
    expect(await read({ car: true, brand: 'valeo' })).toEqual(plain);
    expect(await read({ car: true, shops: 'delta' })).toEqual(plain);
    expect(await read({ car: true, brand: 'valeo', shops: 'alfa' })).toEqual(await read({ car: true, shops: 'alfa' }));
    expect(listed(await results({ brand: 'valeo' }))).toEqual(['p6']);
  });

  it('every part of the count describes the filtered list, and the parts sum to the same search without a car (AC 40)', async () => {
    const cases: [Choice, object][] = [
      [{ brand: 'mahle' }, { fitsCount: 1, unknownCount: 0, leftOutCount: 1, exactNoFitCount: 0 }],
      [{ shops: 'alfa' }, { fitsCount: 1, unknownCount: 1, leftOutCount: 1, exactNoFitCount: 0 }],
      [{ brand: 'bosch', shops: 'beta' }, { fitsCount: 1, unknownCount: 1, leftOutCount: 0, exactNoFitCount: 0 }],
      [{ term: CODE, shops: 'alfa' }, { fitsCount: 0, unknownCount: 0, leftOutCount: 0, exactNoFitCount: 1 }],
    ];
    for (const [choice, fit] of cases) {
      const r = await results({ ...choice, car: true });
      expect(r.fit, JSON.stringify(choice)).toEqual(fit);
      const sum = Object.values(r.fit ?? {}).reduce((total, count) => total + count, 0);
      expect(sum, JSON.stringify(choice)).toBe((await results(choice)).productCount);
    }
  });

  it('a choice that leaves only left-out products is filter-empty, not all-left-out (AC 44)', async () => {
    const r = await read({ car: true, brand: 'mahle', shops: 'alfa' });
    expect(r).toMatchObject({ state: 'filter-empty', selectedBrand: { slug: 'mahle' } });
    expect(r).not.toHaveProperty('fit');
  });

  it('an exact match that does not fit counts in its brand and shop chips and obeys a choice (ACs 18, 49)', async () => {
    const r = await results({ term: CODE, car: true });
    expect(r.products.map((card) => [card.slug, card.fitGroup])).toEqual([['p8', 'fits'], ['p7', 'no-fit-exact']]);
    expect(brandCounts(r)).toEqual([['bosch', 1], ['mahle', 1]]);
    expect(shopCounts(r)).toEqual([['alfa', 1], ['beta', 1], ['gamma', 1]]);
    expect(listed(await results({ term: CODE, car: true, shops: 'gamma' }))).toEqual(['p7']);
    expect(listed(await results({ term: CODE, car: true, brand: 'mahle' }))).toEqual(['p8']);
  });
});

describe('a chip keeps its promise (S17.8 ACs 15 to 17)', () => {
  it.each([[TERM, false], [TERM, true], [CODE, false], [CODE, true]] as const)(
    'for "%s", car %s: every number is the length of the list its chip leads to, with and without the other choice',
    async (term, car) => {
      const plain = await results({ term, car });
      for (const brand of plain.brands) {
        const chosen = await results({ term, car, brand: brand.slug });
        expect(chosen.productCount, brand.slug).toBe(brand.productCount);
        expect(chosen.products, brand.slug).toHaveLength(brand.productCount);
        for (const shop of chosen.shops) {
          const both = await results({ term, car, brand: brand.slug, shops: shop.slug });
          expect(both.productCount, `${brand.slug} and ${shop.slug}`).toBe(shop.productCount);
          expect(both.products, `${brand.slug} and ${shop.slug}`).toHaveLength(shop.productCount);
        }
      }
      for (const shop of plain.shops) {
        const chosen = await results({ term, car, shops: shop.slug });
        expect(chosen.productCount, shop.slug).toBe(shop.productCount);
        expect(chosen.products, shop.slug).toHaveLength(shop.productCount);
      }
    },
  );
});
