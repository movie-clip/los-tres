import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { CATEGORY_PAGE_SIZE, getPublicCategoryPage } from '@/server/catalogue/category-page';
import { shopsArg, type CategorySort } from '@/server/catalogue/category-query';

import { resetDatabase } from '../support/db';
import { captureQueries } from '../support/query-count';
import {
  FIT_COST_BRAND,
  FIT_COST_PRODUCTS,
  seedEngineOilCostCategory,
  seedFitCostCategory,
} from '../support/scale-fixtures';

// S5.8 AC 43 and 05-design § Cost measurement, as the gate sees it: what the
// car-filtered category listing costs on a category of 5,000 public products.
// The gate asserts no time (no-clock-in-gate, S-1): it checks the data the cost
// depends on and that every call stays within a ceiling of database round trips,
// which the speed of the machine cannot change. The timing table (medians with
// and without a car, the 3,000 ms ceiling) is tests/timing/
// category-fit-cost.timing.test.ts, run by `npm run test:timing`.

// A ceiling, not an exact number: a deliberate extra query is a change to this
// constant, a read per listed product is a failure. Measured today at the first
// build of this test: 6 with no car and no brand, 7 with a car or a brand. Still
// 6 and 7 with the shop read of S19.12 (statement S), chosen shop or not: the
// indexed count became a column of the count statement to make room for it. And 7
// at most with a price range (S17.7): off the engine-oil filters the shop read
// counts the list, so a range saves the count statement (6).
const MAX_QUERIES_PER_CALL = 7;

/** The fixture's shop slugs, in id order: the values `tienda` can name (S19.12). */
async function fixtureShopSlugs(): Promise<string[]> {
  const rows = await getDb().execute<{ slug: string }>(sql`select slug from shops order by id`);
  return rows.rows.map((row) => row.slug);
}

/**
 * A price range (S17.7 AC 68) inside the fixture's prices, 5,00 to 94,99 €: page 1 and the last page of what `read`
 * lists stay in the ceiling and cost the same. Returns the calls it counted.
 */
async function expectRangeInCeiling(label: string, read: (page: number) => ReturnType<typeof getPublicCategoryPage>): Promise<number> {
  const first = await captureQueries(() => read(1));
  expect(first.result?.state, label).toBe('results');
  const last = first.result?.pageCount ?? 1;
  expect(last, label).toBeGreaterThan(1);
  const beyond = await captureQueries(() => read(last));
  expect(beyond.result?.products.length, label).toBeGreaterThan(0);
  expect(first.queries.length, label).toBeLessThanOrEqual(MAX_QUERIES_PER_CALL);
  // A cost that grows with the page number is a read per page.
  expect(beyond.queries.length, label).toBe(first.queries.length);
  return 2;
}

/** No shop chosen, one, and several (S19.12 AC 48): the loader's ninth argument. */
function shopStates(slugs: string[]): { label: string; shops: string | null }[] {
  expect(slugs.length).toBeGreaterThanOrEqual(2);
  return [
    { label: 'no shop', shops: null },
    { label: 'one shop', shops: shopsArg([slugs[0]]) },
    { label: 'several shops', shops: shopsArg([...slugs].sort()) },
  ];
}

beforeEach(resetDatabase);
afterAll(async () => {
  await closeDb();
});

describe('the filtered category listing on 5,000 products (AC 43)', () => {
  it('stays within the query ceiling on page 1 and the last page, two sorts, with and without a brand and a car', async () => {
    const { slug, carId } = await seedFitCostCategory();

    // The data is what the cost depends on: the three counts are the thirds.
    const probe = await getPublicCategoryPage(slug, 1, null, 'price-asc', carId);
    const noCar = await getPublicCategoryPage(slug, 1, null, 'price-asc');
    expect(noCar?.productCount).toBe(FIT_COST_PRODUCTS);
    expect(probe?.fit).not.toBeNull();
    expect((probe?.fit?.fitsCount ?? 0) + (probe?.fit?.unknownCount ?? 0) + (probe?.fit?.leftOutCount ?? 0)).toBe(
      FIT_COST_PRODUCTS,
    );
    expect(probe?.fit?.fitsCount).toBeGreaterThan(1600);
    expect(probe?.fit?.leftOutCount).toBeGreaterThan(1600);
    expect(probe?.fit?.unknownCount).toBeGreaterThan(1600);

    const sorts: CategorySort[] = ['price-asc', 'name'];
    const brands: (string | null)[] = [null, FIT_COST_BRAND];
    const cars: (number | null)[] = [null, carId];
    let calls = 0;
    // S19.12: the shop states ride the default sort only; the name sort keeps the no-shop calls.
    const states = shopStates(await fixtureShopSlugs());

    const runs = sorts.flatMap((sort) => (sort === 'price-asc' ? states : states.slice(0, 1)).map((state) => ({ sort, ...state })));

    for (const { sort, label: shopLabel, shops } of runs) {
      for (const brand of brands) {
        for (const car of cars) {
          const label = `${sort}, ${shopLabel}, ${brand === null ? 'no brand' : 'one brand'}, ${car === null ? 'no car' : 'with car'}`;
          const read = (page: number) => getPublicCategoryPage(slug, page, brand, sort, car, null, null, null, shops);
          const first = await captureQueries(() => read(1));
          const last = first.result?.pageCount ?? 1;
          expect(last, label).toBeGreaterThan(1);
          const counts: number[] = [];
          for (const page of [1, last]) {
            const { result, queries } = page === 1 ? first : await captureQueries(() => read(page));
            const call = `${label}, page ${page}`;
            // The call answers a real page, not an empty one that happens to be cheap.
            expect(result?.page, call).toBe(page);
            expect(result?.products.length, call).toBeGreaterThan(0);
            expect(queries.length, call).toBeGreaterThan(0);
            expect(queries.length, call).toBeLessThanOrEqual(MAX_QUERIES_PER_CALL);
            counts.push(queries.length);
            calls += 1;
          }
          // A cost that grows with the page number is a read per page.
          expect(counts[1], label).toBe(counts[0]);
        }
      }
    }

    // (Two sorts + two more shop states of the default sort) x two brand states x two pages x with or without a car.
    expect(calls).toBe(32);

    // S17.7 AC 68: a range of both ends, with and without shops, a brand and a car.
    let rangeCalls = 0;
    for (const { label: shopLabel, shops } of [states[0], states[2]]) {
      for (const brand of brands) {
        for (const car of cars) {
          const label = `both ends, ${shopLabel}, ${brand === null ? 'no brand' : 'one brand'}, ${car === null ? 'no car' : 'with car'}`;
          rangeCalls += await expectRangeInCeiling(label, (page) => getPublicCategoryPage(slug, page, brand, 'price-asc', car, null, null, null, shops, 2000, 7000));
        }
      }
    }
    expect(rangeCalls).toBe(16);
  }, 600000);
});

// S15.5 AC 64: the same ceiling covers a filtered engine-oil call. The filters draw on the fixed `aceite-de-motor`
// only, so `cinco-mil` above never reaches them; this is the same 5,000 products in the category that does. The
// ceiling is the constant above, unchanged: the facets, the counts and the fit counts are one statement there.
describe('the filtered engine-oil listing on 5,000 products (S15.5, AC 64)', () => {
  type Selection = { label: string; viscosity: string | null; volumeMl: number | null; acea: string | null };
  const SELECTIONS: Selection[] = [
    { label: 'no selection', viscosity: null, volumeMl: null, acea: null },
    { label: 'one selection', viscosity: '5W-30', volumeMl: null, acea: null },
    { label: 'three selections', viscosity: '5W-30', volumeMl: 4000, acea: 'C3' },
    // A well-formed value no product holds: an empty listing is still within the ceiling.
    { label: 'a value nobody holds', viscosity: '15W-40', volumeMl: null, acea: null },
  ];

  it('stays within the query ceiling on page 1 and the last page, with and without a selection, a brand and a car', async () => {
    const { slug, carId } = await seedEngineOilCostCategory();

    // The data is what the cost depends on: every group draws, a third of the list holds nothing, a selection narrows.
    const whole = await getPublicCategoryPage(slug, 1, null, 'price-asc');
    expect(whole?.productCount).toBe(FIT_COST_PRODUCTS);
    expect(whole?.attributeFilter?.groups.map((group) => group.key)).toEqual(['viscosity', 'volume', 'acea']);
    const one = await getPublicCategoryPage(slug, 1, null, 'price-asc', null, '5W-30', null, null);
    expect(one?.productCount).toBeGreaterThan(CATEGORY_PAGE_SIZE);
    expect(one?.productCount).toBeLessThan(FIT_COST_PRODUCTS / 2);
    expect(one?.attributeFilter?.leftOutCount).toBeGreaterThan(1000);
    const three = await getPublicCategoryPage(slug, 1, null, 'price-asc', null, '5W-30', 4000, 'C3');
    expect(three?.productCount).toBeGreaterThan(0);
    const nobody = await getPublicCategoryPage(slug, 1, null, 'price-asc', null, '15W-40', null, null);
    expect(nobody?.state).toBe('no-match');
    expect(nobody?.productCount).toBe(0);

    const brands: (string | null)[] = [null, FIT_COST_BRAND];
    const cars: (number | null)[] = [null, carId];
    let calls = 0;
    let listed = 0;

    for (const selection of SELECTIONS) {
      for (const brand of brands) {
        for (const car of cars) {
          const label = `${selection.label}, ${brand === null ? 'no brand' : 'one brand'}, ${car === null ? 'no car' : 'with car'}`;
          const call = (page: number) =>
            getPublicCategoryPage(slug, page, brand, 'price-asc', car, selection.viscosity, selection.volumeMl, selection.acea);
          const first = await captureQueries(() => call(1));
          const last = first.result?.pageCount ?? 1;
          const counts: number[] = [];
          for (const page of last > 1 ? [1, last] : [1]) {
            const { result, queries } = page === 1 ? first : await captureQueries(() => call(page));
            expect(result, `${label}, page ${page}`).not.toBeNull();
            expect(queries.length, `${label}, page ${page}`).toBeGreaterThan(0);
            expect(queries.length, `${label}, page ${page}`).toBeLessThanOrEqual(MAX_QUERIES_PER_CALL);
            if (result && result.productCount > 0) listed += 1;
            counts.push(queries.length);
            calls += 1;
          }
          // A cost that grows with the page number is a read per page.
          if (counts.length === 2) expect(counts[1], label).toBe(counts[0]);
        }
      }
    }

    // Most calls answer a real page (not an empty one that happens to be cheap), and every one stayed in the ceiling.
    expect(calls).toBeGreaterThanOrEqual(20);
    expect(listed).toBeGreaterThanOrEqual(calls - 4);

    // S19.12 (AC 48): one and several chosen shops under the same ceiling, with and without a selection, a brand
    // and a car, page 1 and the last page costing the same.
    let shopCalls = 0;
    const states = shopStates(await fixtureShopSlugs());
    for (const { label: shopLabel, shops } of states.slice(1)) {
      for (const selection of [SELECTIONS[0], SELECTIONS[2]]) {
        for (const brand of brands) {
          for (const car of cars) {
            const label = `${shopLabel}, ${selection.label}, ${brand === null ? 'no brand' : 'one brand'}, ${car === null ? 'no car' : 'with car'}`;
            const call = (page: number) =>
              getPublicCategoryPage(slug, page, brand, 'price-asc', car, selection.viscosity, selection.volumeMl, selection.acea, shops);
            const first = await captureQueries(() => call(1));
            expect(first.result?.state, label).toBe('results');
            const last = first.result?.pageCount ?? 1;
            const counts: number[] = [];
            for (const page of last > 1 ? [1, last] : [1]) {
              const { result, queries } = page === 1 ? first : await captureQueries(() => call(page));
              expect(result?.products.length, `${label}, page ${page}`).toBeGreaterThan(0);
              expect(queries.length, `${label}, page ${page}`).toBeLessThanOrEqual(MAX_QUERIES_PER_CALL);
              counts.push(queries.length);
              shopCalls += 1;
            }
            if (counts.length === 2) expect(counts[1], label).toBe(counts[0]);
          }
        }
      }
    }
    expect(shopCalls).toBeGreaterThanOrEqual(16);

    // S17.7 AC 68: a range of one end beside a brand and a selection, with and without shops and a car.
    let rangeCalls = 0;
    for (const { label: shopLabel, shops } of [states[0], states[2]]) {
      for (const car of cars) {
        const label = `one end, ${shopLabel}, ${car === null ? 'no car' : 'with car'}`;
        rangeCalls += await expectRangeInCeiling(label, (page) => getPublicCategoryPage(slug, page, FIT_COST_BRAND, 'price-asc', car, '5W-30', null, null, shops, 2000));
      }
    }
    expect(rangeCalls).toBe(8);

    // S17.2 (AC 49, D-33): the per-litre sort on the same 5,000 products stays under the same ceiling and costs the same
    // statements as the default sort of the same call (the order is a term of the one row query, and the no-volume count
    // a column of the one facets statement), with and without a selection and a car; and it orders the whole list by the
    // exact ratio, read against an oracle over the rows the database holds.
    let perLitreCalls = 0;
    for (const selection of SELECTIONS) {
      for (const car of cars) {
        const label = `per litre, ${selection.label}, ${car === null ? 'no car' : 'with car'}`;
        const call = (page: number, sort: CategorySort) =>
          getPublicCategoryPage(slug, page, null, sort, car, selection.viscosity, selection.volumeMl, selection.acea);
        const firstLitre = await captureQueries(() => call(1, 'price-per-litre'));
        const last = firstLitre.result?.pageCount ?? 1;
        for (const page of last > 1 ? [1, last] : [1]) {
          const litre = page === 1 ? firstLitre : await captureQueries(() => call(page, 'price-per-litre'));
          const price = await captureQueries(() => call(page, 'price-asc'));
          expect(litre.result, `${label}, page ${page}`).not.toBeNull();
          expect(litre.queries.length, `${label}, page ${page}`).toBeLessThanOrEqual(MAX_QUERIES_PER_CALL);
          expect(litre.queries.length, `${label}, page ${page}`).toBe(price.queries.length);
          perLitreCalls += 1;
        }
      }
    }
    expect(perLitreCalls).toBeGreaterThanOrEqual(12);

    const held = await getDb().execute<{ slug: string; id: number; volume: number | null; price: number }>(sql`
      select p.slug, p.id::int as id, p.attr_volume_ml as volume, min(o.price_cents)::int as price
      from products p join offers o on o.product_id = p.id group by p.id
    `);
    type Held = (typeof held.rows)[number];
    const before = (a: Held, b: Held): boolean => BigInt(a.price) * BigInt(b.volume ?? 0) < BigInt(b.price) * BigInt(a.volume ?? 0);
    const withVolume = held.rows.filter((row) => row.volume !== null).sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : a.id - b.id));
    const without = held.rows.filter((row) => row.volume === null).sort((a, b) => a.price - b.price || a.id - b.id);
    const wanted = [...withVolume, ...without].map((row) => row.slug);
    expect(wanted).toHaveLength(FIT_COST_PRODUCTS);
    // The third that hold nothing is real, so the tail of the order is the rows with no volume.
    expect(without.length).toBeGreaterThan(1000);
    const pages = Math.ceil(FIT_COST_PRODUCTS / CATEGORY_PAGE_SIZE);
    for (const page of [1, 2, Math.ceil(pages / 3), Math.ceil(pages / 2), pages - Math.ceil(without.length / CATEGORY_PAGE_SIZE), pages]) {
      const got = await getPublicCategoryPage(slug, page, null, 'price-per-litre');
      expect(got?.products.map((card) => card.slug), `page ${page}`).toEqual(wanted.slice((page - 1) * CATEGORY_PAGE_SIZE, page * CATEGORY_PAGE_SIZE));
    }
  }, 600000);
});
