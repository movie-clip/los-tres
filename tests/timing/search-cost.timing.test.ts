import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';

import { resetDatabase } from '../support/db';
import {
  FIT_COST_BRAND,
  FIT_COST_BRANDS,
  FIT_COST_PRODUCTS,
  median,
  seedEngineOilCostCategory,
  seedFitCostCategory,
  timingHeader,
  writeTimingReport,
} from '../support/scale-fixtures';
import { type Breach, CUT_SHORT, measureUntilCeiling, NOT_MEASURED } from '../support/timing-run';

// 334 follow-ups, point 2: what the public search (/buscar) costs in milliseconds on the
// 5,000-product cost fixture, with and without a car, in the shape of
// category-fit-cost.timing.test.ts. Run by `npm run test:timing` (one worker, on demand);
// the gate does not run it. Every call (page-count, warm-up and timed, with and without a car)
// goes through `measureUntilCeiling`: the first one at or over the ceiling ends the test body,
// so a regression fails in about one slow call. The table is printed and written to
// timing-results/ before any assertion, with every planned row: the row in progress reads
// `cut short`, the rows after it `not measured`, and neither shows a number. Then the breach
// assertion, then the ceiling on every median. The threshold (every median with a car <= 250 ms
// and <= 3x the no-car median) is printed per row and is the human's to accept. Two terms:
// `producto` is in every shown title (the broad search), `marca 3` is one brand (the narrow one).

const RUNS = 5;
const CEILING_MS = 3000;
const THRESHOLD_MS = 250;
const THRESHOLD_RATIO = 3;

beforeEach(resetDatabase);
afterAll(async () => {
  await closeDb();
});

describe('the public search on 5,000 products, timed', () => {
  it('measures page 1 and the last page of a broad and a narrow term, with and without a car', async () => {
    const { carId } = await seedFitCostCategory();

    type Row = {
      label: string;
      samplesWithout: number[];
      samplesWith: number[];
      without: number;
      withCar: number;
      ratio: number;
      met: boolean;
    };
    const rows: Row[] = [];
    const terms = [
      { raw: 'producto', matched: FIT_COST_PRODUCTS },
      { raw: 'marca 3', matched: FIT_COST_PRODUCTS / FIT_COST_BRANDS },
    ];
    const positions = ['page 1', 'last page'] as const;
    const labelOf = (position: string, raw: string, matched: number): string => `${position}, "${raw}" (${matched})`;
    // Every planned row, in loop order: a cut leaves the rows after it unmeasured, never missing.
    const planned = terms.flatMap(({ raw, matched }) => positions.map((position) => labelOf(position, raw, matched)));

    const breach = await measureUntilCeiling(
      CEILING_MS,
      () => performance.now(),
      async (measure) => {
        for (const { raw, matched } of terms) {
          const term = parseSearchTerm(raw);
          // A page-count call takes the label of its group's `page 1` row.
          const pageOne = labelOf('page 1', raw, matched);
          const { value: first } = await measure(`${pageOne}, page-count call, no car`, () => getPublicSearchPage(term, 1));
          const { value: firstWith } = await measure(`${pageOne}, page-count call, with car`, () =>
            getPublicSearchPage(term, 1, carId),
          );
          // A drifting term would be a cheap row, not a measurement: the match count is pinned.
          expect(first?.state === 'results' ? first.productCount : 0, `"${raw}" no-car matches`).toBe(matched);
          const lastWithout = first?.state === 'results' ? first.pageCount : 1;
          const lastWith = firstWith?.state === 'results' ? firstWith.pageCount : 1;
          for (const position of positions) {
            const label = labelOf(position, raw, matched);
            const pageWithout = position === 'page 1' ? 1 : lastWithout;
            const pageWith = position === 'page 1' ? 1 : lastWith;
            const samplesWithout: number[] = [];
            const samplesWith: number[] = [];
            // One warm-up call each, then RUNS timed calls.
            await measure(`${label}, warm-up call, no car`, () => getPublicSearchPage(term, pageWithout));
            await measure(`${label}, warm-up call, with car`, () => getPublicSearchPage(term, pageWith, carId));
            for (let run = 0; run < RUNS; run += 1) {
              const timedCall = `timed call ${run + 1} of ${RUNS}`;
              samplesWithout.push((await measure(`${label}, ${timedCall}, no car`, () => getPublicSearchPage(term, pageWithout))).ms);
              samplesWith.push((await measure(`${label}, ${timedCall}, with car`, () => getPublicSearchPage(term, pageWith, carId))).ms);
            }
            const without = median(samplesWithout);
            const withCar = median(samplesWith);
            const ratio = withCar / without;
            rows.push({
              label,
              samplesWithout,
              samplesWith,
              without,
              withCar,
              ratio,
              met: withCar <= THRESHOLD_MS && ratio <= THRESHOLD_RATIO,
            });
          }
        }
      },
    );

    const ms = (value: number, width: number): string => value.toFixed(1).padStart(width);
    const cut = (word: string, width: number): string => word.padStart(width);
    const width = Math.max(...planned.map((label) => label.length));
    // The first planned row without a result is the one in progress; the rest were never reached.
    const stateOf = (index: number): string => (index === rows.length ? CUT_SHORT : NOT_MEASURED);
    const first = rows[0];
    const lines = [
      await timingHeader(),
      '',
      `search-cost: ${FIT_COST_PRODUCTS} public products, ${FIT_COST_BRANDS} brands, 2 offers each, median and max of ${RUNS} warm calls (ms)`,
      '',
      `${'call'.padEnd(width)} | no car median | no car max | with car median | with car max | ratio | threshold (<= ${THRESHOLD_MS} ms and <= ${THRESHOLD_RATIO}x)`,
      ...planned.map((label, index) => {
        const row = rows[index];
        if (row === undefined) {
          const word = stateOf(index);
          return `${label.padEnd(width)} | ${cut(word, 13)} | ${cut(word, 10)} | ${cut(word, 15)} | ${cut(word, 12)} | ${cut(word, 5)} | ${word}`;
        }
        return `${row.label.padEnd(width)} | ${ms(row.without, 13)} | ${ms(Math.max(...row.samplesWithout), 10)} | ${ms(row.withCar, 15)} | ${ms(Math.max(...row.samplesWith), 12)} | ${row.ratio.toFixed(2).padStart(5)} | ${row.met ? 'met' : 'NOT MET'}`;
      }),
      '',
      ...(breach === null
        ? []
        : [
            `cut short at ${breach.call}: ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling; that row's other calls and the ${planned.length - rows.length - 1} rows after it were not measured, so they show no median`,
          ]),
      first === undefined
        ? `raw samples of the first row (${planned[0]}): ${stateOf(0)}`
        : `raw samples of the first row (${first.label}), in call order: no car ${first.samplesWithout.map((v) => v.toFixed(1)).join(', ')}; with car ${first.samplesWith.map((v) => v.toFixed(1)).join(', ')}`,
    ];
    writeTimingReport('search-cost', lines);

    expect(
      breach,
      breach === null ? '' : `${breach.call} took ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`,
    ).toBeNull();
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.without, `${row.label}, no car, median`).toBeLessThan(CEILING_MS);
      expect(row.withCar, `${row.label}, with car, median`).toBeLessThan(CEILING_MS);
    }
  }, 600000);
});

// US-19.6 (#616, 05-design § Timing method item 3): the search results carry a line per shop too, so the broad
// term `producto` is timed on the six-shop engine-oil fixture (5,000 products, six approved shops and six offers
// each, seedEngineOilCostCategory({ shopsPerProduct: 6 })), page 1 and the last page. A row holds the no-car and
// the with-car cells, so two rows are four measured cells. Same columns and ceiling as above.
describe('the public search on 5,000 products with six shops each (US-19.6), timed', () => {
  it('measures page 1 and the last page of the broad term, with and without a car', async () => {
    const { carId } = await seedEngineOilCostCategory({ shopsPerProduct: 6 });

    type Row = {
      label: string;
      samplesWithout: number[];
      samplesWith: number[];
      without: number;
      withCar: number;
      ratio: number;
      met: boolean;
    };
    const rows: Row[] = [];
    const raw = 'producto';
    const matched = FIT_COST_PRODUCTS;
    const positions = ['page 1', 'last page'] as const;
    const labelOf = (position: string): string => `${position}, "${raw}" (${matched}), 6 shops`;
    // Every planned row, in loop order: a cut leaves the rows after it unmeasured, never missing.
    const planned = positions.map((position) => labelOf(position));

    const breach = await measureUntilCeiling(
      CEILING_MS,
      () => performance.now(),
      async (measure) => {
        const term = parseSearchTerm(raw);
        // A page-count call takes the label of the `page 1` row.
        const pageOne = labelOf('page 1');
        const { value: first } = await measure(`${pageOne}, page-count call, no car`, () => getPublicSearchPage(term, 1));
        const { value: firstWith } = await measure(`${pageOne}, page-count call, with car`, () =>
          getPublicSearchPage(term, 1, carId),
        );
        // A drifting term would be a cheap row, not a measurement: the match count is pinned.
        expect(first?.state === 'results' ? first.productCount : 0, `"${raw}" no-car matches`).toBe(matched);
        const lastWithout = first?.state === 'results' ? first.pageCount : 1;
        const lastWith = firstWith?.state === 'results' ? firstWith.pageCount : 1;
        for (const position of positions) {
          const label = labelOf(position);
          const pageWithout = position === 'page 1' ? 1 : lastWithout;
          const pageWith = position === 'page 1' ? 1 : lastWith;
          const samplesWithout: number[] = [];
          const samplesWith: number[] = [];
          // One warm-up call each, then RUNS timed calls.
          await measure(`${label}, warm-up call, no car`, () => getPublicSearchPage(term, pageWithout));
          await measure(`${label}, warm-up call, with car`, () => getPublicSearchPage(term, pageWith, carId));
          for (let run = 0; run < RUNS; run += 1) {
            const timedCall = `timed call ${run + 1} of ${RUNS}`;
            samplesWithout.push((await measure(`${label}, ${timedCall}, no car`, () => getPublicSearchPage(term, pageWithout))).ms);
            samplesWith.push((await measure(`${label}, ${timedCall}, with car`, () => getPublicSearchPage(term, pageWith, carId))).ms);
          }
          const without = median(samplesWithout);
          const withCar = median(samplesWith);
          const ratio = withCar / without;
          rows.push({
            label,
            samplesWithout,
            samplesWith,
            without,
            withCar,
            ratio,
            met: withCar <= THRESHOLD_MS && ratio <= THRESHOLD_RATIO,
          });
        }
      },
    );

    const ms = (value: number, width: number): string => value.toFixed(1).padStart(width);
    const cut = (word: string, width: number): string => word.padStart(width);
    const width = Math.max(...planned.map((label) => label.length));
    // The first planned row without a result is the one in progress; the rest were never reached.
    const stateOf = (index: number): string => (index === rows.length ? CUT_SHORT : NOT_MEASURED);
    const first = rows[0];
    const lines = [
      await timingHeader(),
      '',
      `search-six-shops-cost: ${FIT_COST_PRODUCTS} public products, ${FIT_COST_BRANDS} brands, 6 shops and 6 offers each, median and max of ${RUNS} warm calls (ms)`,
      '',
      `${'call'.padEnd(width)} | no car median | no car max | with car median | with car max | ratio | threshold (<= ${THRESHOLD_MS} ms and <= ${THRESHOLD_RATIO}x)`,
      ...planned.map((label, index) => {
        const row = rows[index];
        if (row === undefined) {
          const word = stateOf(index);
          return `${label.padEnd(width)} | ${cut(word, 13)} | ${cut(word, 10)} | ${cut(word, 15)} | ${cut(word, 12)} | ${cut(word, 5)} | ${word}`;
        }
        return `${row.label.padEnd(width)} | ${ms(row.without, 13)} | ${ms(Math.max(...row.samplesWithout), 10)} | ${ms(row.withCar, 15)} | ${ms(Math.max(...row.samplesWith), 12)} | ${row.ratio.toFixed(2).padStart(5)} | ${row.met ? 'met' : 'NOT MET'}`;
      }),
      '',
      ...(breach === null
        ? []
        : [
            `cut short at ${breach.call}: ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling; that row's other calls and the ${planned.length - rows.length - 1} rows after it were not measured, so they show no median`,
          ]),
      first === undefined
        ? `raw samples of the first row (${planned[0]}): ${stateOf(0)}`
        : `raw samples of the first row (${first.label}), in call order: no car ${first.samplesWithout.map((v) => v.toFixed(1)).join(', ')}; with car ${first.samplesWith.map((v) => v.toFixed(1)).join(', ')}`,
    ];
    writeTimingReport('search-six-shops-cost', lines);

    expect(
      breach,
      breach === null ? '' : `${breach.call} took ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`,
    ).toBeNull();
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.without, `${row.label}, no car, median`).toBeLessThan(CEILING_MS);
      expect(row.withCar, `${row.label}, with car, median`).toBeLessThan(CEILING_MS);
    }
  }, 600000);
});

// US-17.8 (#677, ACs 56 and 57, D-14, D-15): the sorts and the brand and shop choices of the search, on the two repo
// fixtures (two shops and six shops per product), and the default sort on the four-shop spread fixture. The rows above
// are today's default search; the first row of each table below repeats it so a table reads on its own. A row holds the
// no-car and the with-car cells at page 1 and at the last page of its own result (a brand or a shop changes the page
// count, so each row reads its own). The threshold of AC 56 is printed per row. The spread has none of its own: its
// with-car median is read against the unchanged search measured on origin/main in the same session (AC 57, AC 58), so
// the table only prints the figures and the ratio. Every call goes through `measureUntilCeiling`, as above. A drift of
// a row's match count is collected and asserted after the table is written, so a checkout whose search ignores the
// three arguments (origin/main) still leaves its default-sort rows.

/** The sorts of a search (src/server/catalogue/search-listing-query.ts); typed here so the file also runs on a tree that lacks it. */
type SearchSortName = 'price-asc' | 'price-desc' | 'name';

type Variant = { name: string; brand: string | null; sort: SearchSortName; shops: string | null; matched: number };

type VariantRow = {
  label: string;
  samplesWithout: number[];
  samplesWith: number[];
  without: number;
  withCar: number;
  ratio: number;
  met: boolean;
};

const POSITIONS = ['page 1', 'last page'] as const;
/** The spread fixture is the close one (a 10 % margin on a median of about 550 ms), so it takes more timed calls. */
const SPREAD_RUNS = 7;

/** The rows of AC 56 for one fixture: the default sort, the two other sorts, a brand, a shop, and a brand with a shop. */
function variantsOf(shop: string): Variant[] {
  const perBrand = FIT_COST_PRODUCTS / FIT_COST_BRANDS;
  return [
    { name: 'default sort', brand: null, sort: 'price-asc', shops: null, matched: FIT_COST_PRODUCTS },
    { name: 'Mayor precio', brand: null, sort: 'price-desc', shops: null, matched: FIT_COST_PRODUCTS },
    { name: 'Nombre', brand: null, sort: 'name', shops: null, matched: FIT_COST_PRODUCTS },
    { name: 'a brand', brand: FIT_COST_BRAND, sort: 'price-asc', shops: null, matched: perBrand },
    { name: 'a shop', brand: null, sort: 'price-asc', shops: shop, matched: FIT_COST_PRODUCTS },
    { name: 'a brand and a shop', brand: FIT_COST_BRAND, sort: 'price-asc', shops: shop, matched: perBrand },
  ];
}

/** Times every variant at page 1 and at its last page, with and without the car. Returns the rows and what drifted. */
async function timeVariants(o: {
  carId: number;
  raw: string;
  variants: Variant[];
  runs: number;
  labelOf: (position: string, variant: Variant) => string;
}): Promise<{ rows: VariantRow[]; planned: string[]; breach: Breach | null; drift: string[] }> {
  const term = parseSearchTerm(o.raw);
  const rows: VariantRow[] = [];
  const drift: string[] = [];
  // Every planned row, in loop order: a cut leaves the rows after it unmeasured, never missing.
  const planned = o.variants.flatMap((variant) => POSITIONS.map((position) => o.labelOf(position, variant)));
  const breach = await measureUntilCeiling(
    CEILING_MS,
    () => performance.now(),
    async (measure) => {
      for (const variant of o.variants) {
        const read = (page: number, vehicleId: number | null) =>
          getPublicSearchPage(term, page, vehicleId, variant.brand, variant.sort, variant.shops);
        const pageOne = o.labelOf('page 1', variant);
        // A page-count call takes the label of its variant's `page 1` row.
        const { value: first } = await measure(`${pageOne}, page-count call, no car`, () => read(1, null));
        const { value: firstWith } = await measure(`${pageOne}, page-count call, with car`, () => read(1, o.carId));
        // A drifting choice would be a cheap row, not a measurement: the match count is pinned, after the table.
        const matched = first?.state === 'results' ? first.productCount : 0;
        if (matched !== variant.matched) drift.push(`${pageOne}: ${matched} matches without a car, expected ${variant.matched}`);
        if (firstWith?.state !== 'results') drift.push(`${pageOne}: the car's page 1 is not a results page`);
        const lastWithout = first?.state === 'results' ? first.pageCount : 1;
        const lastWith = firstWith?.state === 'results' ? firstWith.pageCount : 1;
        for (const position of POSITIONS) {
          const label = o.labelOf(position, variant);
          const pageWithout = position === 'page 1' ? 1 : lastWithout;
          const pageWith = position === 'page 1' ? 1 : lastWith;
          const samplesWithout: number[] = [];
          const samplesWith: number[] = [];
          // One warm-up call each, then `runs` timed calls.
          await measure(`${label}, warm-up call, no car`, () => read(pageWithout, null));
          await measure(`${label}, warm-up call, with car`, () => read(pageWith, o.carId));
          for (let run = 0; run < o.runs; run += 1) {
            const timedCall = `timed call ${run + 1} of ${o.runs}`;
            samplesWithout.push((await measure(`${label}, ${timedCall}, no car`, () => read(pageWithout, null))).ms);
            samplesWith.push((await measure(`${label}, ${timedCall}, with car`, () => read(pageWith, o.carId))).ms);
          }
          const without = median(samplesWithout);
          const withCar = median(samplesWith);
          const ratio = withCar / without;
          rows.push({
            label,
            samplesWithout,
            samplesWith,
            without,
            withCar,
            ratio,
            met: withCar <= THRESHOLD_MS && ratio <= THRESHOLD_RATIO,
          });
        }
      }
    },
  );
  return { rows, planned, breach, drift };
}

/** The table of one timing: the same columns as the tables above, the last one set by `verdict`. */
async function variantTable(o: {
  title: string;
  verdictHeader: string;
  verdict: (row: VariantRow) => string;
  runs: number;
  result: { rows: VariantRow[]; planned: string[]; breach: Breach | null };
}): Promise<string[]> {
  const { rows, planned, breach } = o.result;
  const ms = (value: number, width: number): string => value.toFixed(1).padStart(width);
  const cut = (word: string, width: number): string => word.padStart(width);
  const width = Math.max(...planned.map((label) => label.length));
  // The first planned row without a result is the one in progress; the rest were never reached.
  const stateOf = (index: number): string => (index === rows.length ? CUT_SHORT : NOT_MEASURED);
  const first = rows[0];
  return [
    await timingHeader(),
    '',
    o.title,
    '',
    `${'call'.padEnd(width)} | no car median | no car max | with car median | with car max | ratio | ${o.verdictHeader}`,
    ...planned.map((label, index) => {
      const row = rows[index];
      if (row === undefined) {
        const word = stateOf(index);
        return `${label.padEnd(width)} | ${cut(word, 13)} | ${cut(word, 10)} | ${cut(word, 15)} | ${cut(word, 12)} | ${cut(word, 5)} | ${word}`;
      }
      return `${row.label.padEnd(width)} | ${ms(row.without, 13)} | ${ms(Math.max(...row.samplesWithout), 10)} | ${ms(row.withCar, 15)} | ${ms(Math.max(...row.samplesWith), 12)} | ${row.ratio.toFixed(2).padStart(5)} | ${o.verdict(row)}`;
    }),
    '',
    ...(breach === null
      ? []
      : [
          `cut short at ${breach.call}: ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling; that row's other calls and the ${planned.length - rows.length - 1} rows after it were not measured, so they show no median`,
        ]),
    first === undefined
      ? `raw samples of the first row (${planned[0]}): ${stateOf(0)}`
      : `raw samples of the first row (${first.label}), in call order: no car ${first.samplesWithout.map((v) => v.toFixed(1)).join(', ')}; with car ${first.samplesWith.map((v) => v.toFixed(1)).join(', ')}`,
  ];
}

/** After the table is written: no breach, no drift, every row planned was measured, and every median under the ceiling. */
function expectUnderCeiling(result: { rows: VariantRow[]; planned: string[]; breach: Breach | null; drift: string[] }): void {
  expect(
    result.breach,
    result.breach === null ? '' : `${result.breach.call} took ${result.breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`,
  ).toBeNull();
  expect(result.drift, 'every row lists the products it was planned to list').toEqual([]);
  expect(result.rows).toHaveLength(result.planned.length);
  for (const row of result.rows) {
    expect(row.without, `${row.label}, no car, median`).toBeLessThan(CEILING_MS);
    expect(row.withCar, `${row.label}, with car, median`).toBeLessThan(CEILING_MS);
  }
}

describe('the sorted and filtered public search on 5,000 products (US-17.8), timed', () => {
  it('measures every sort and choice on the two-shop fixture, with and without a car', async () => {
    const { carId, shopSlugs } = await seedFitCostCategory();
    const raw = 'producto';
    const result = await timeVariants({
      carId,
      raw,
      runs: RUNS,
      variants: variantsOf(shopSlugs[0]),
      labelOf: (position, variant) => `${position}, "${raw}", 2 shops, ${variant.name}`,
    });
    writeTimingReport(
      'search-filters-cost',
      await variantTable({
        title: `search-filters-cost: ${FIT_COST_PRODUCTS} public products, ${FIT_COST_BRANDS} brands, 2 shops and 2 offers each, median and max of ${RUNS} warm calls (ms)`,
        verdictHeader: `threshold (<= ${THRESHOLD_MS} ms and <= ${THRESHOLD_RATIO}x)`,
        verdict: (row) => (row.met ? 'met' : 'NOT MET'),
        runs: RUNS,
        result,
      }),
    );
    expectUnderCeiling(result);
  }, 600000);

  it('measures every sort and choice on the six-shop fixture, with and without a car', async () => {
    const { carId, shopSlugs } = await seedEngineOilCostCategory({ shopsPerProduct: 6 });
    const raw = 'producto';
    const result = await timeVariants({
      carId,
      raw,
      runs: RUNS,
      variants: variantsOf(shopSlugs[0]),
      labelOf: (position, variant) => `${position}, "${raw}", 6 shops, ${variant.name}`,
    });
    writeTimingReport(
      'search-filters-six-shops-cost',
      await variantTable({
        title: `search-filters-six-shops-cost: ${FIT_COST_PRODUCTS} public products, ${FIT_COST_BRANDS} brands, 6 shops and 6 offers each, median and max of ${RUNS} warm calls (ms)`,
        verdictHeader: `threshold (<= ${THRESHOLD_MS} ms and <= ${THRESHOLD_RATIO}x)`,
        verdict: (row) => (row.met ? 'met' : 'NOT MET'),
        runs: RUNS,
        result,
      }),
    );
    expectUnderCeiling(result);
  }, 600000);

  it('measures the default sort on the four-shop spread fixture, with and without a car (AC 57)', async () => {
    // Two offers over four shops (the category shop-filter fixture): the one fixture where the search costs most.
    const { carId } = await seedEngineOilCostCategory({ shopsPerProduct: 2, shopsInCatalogue: 4 });
    const raw = 'producto';
    const result = await timeVariants({
      carId,
      raw,
      runs: SPREAD_RUNS,
      variants: variantsOf('unused').slice(0, 1),
      labelOf: (position) => `${position}, "${raw}", 2 offers over 4 shops, default sort`,
    });
    writeTimingReport(
      'search-spread-cost',
      await variantTable({
        title: `search-spread-cost: ${FIT_COST_PRODUCTS} public products, 2 offers each over 4 shops, median and max of ${SPREAD_RUNS} warm calls (ms)`,
        verdictHeader: 'against the unchanged search (origin/main, same session): the with-car median may be about 10 % over',
        verdict: () => 'read against origin/main',
        runs: SPREAD_RUNS,
        result,
      }),
    );
    expectUnderCeiling(result);
  }, 600000);
});
