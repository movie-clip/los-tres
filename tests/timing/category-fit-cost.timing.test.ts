import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb } from '@/db/client';
import { FIXED_CATEGORY_TREE } from '@/db/category-tree';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import type { CategorySort } from '@/server/catalogue/category-query';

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
import { CUT_SHORT, measureUntilCeiling, NOT_MEASURED } from '../support/timing-run';

// S5.8 AC 43 and 05-design § Cost measurement: what the car-filtered category
// listing costs in milliseconds on a category of 5,000 public products, against
// the same listing without a car. Run by `npm run test:timing` (one worker, on
// demand); the gate does not run it and asserts no time (no-clock-in-gate, S-1).
// Every call (page-count, warm-up and timed, with and without a car) goes through
// `measureUntilCeiling`: the first one at or over the ceiling ends the test body, so a
// regression fails in about one slow call. The table is printed and written to
// timing-results/ before any assertion, so a failing run still shows its numbers:
// every planned row appears, the row in progress reads `cut short` and the rows after
// it `not measured`, and neither shows a number. Then the breach assertion, then
// D-11's generous regression ceiling on the median of RUNS warm calls; the proposed
// pass threshold (every median with a car <= 250 ms and <= 3x the no-car median of
// the same call) is printed per row and is the human's to accept.

const RUNS = 5;
const CEILING_MS = 3000;
const THRESHOLD_MS = 250;
const THRESHOLD_RATIO = 3;

beforeEach(resetDatabase);
afterAll(async () => {
  await closeDb();
});

describe('the filtered category listing on 5,000 products (AC 43), timed', () => {
  it('measures page 1 and the last page, two sorts, with and without a brand, with and without a car', async () => {
    const { slug, carId } = await seedFitCostCategory();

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
    const sorts: CategorySort[] = ['price-asc', 'name'];
    const brands: (string | null)[] = [null, FIT_COST_BRAND];
    const positions = ['page 1', 'last page'] as const;
    const labelOf = (position: string, sort: CategorySort, brand: string | null): string =>
      `${position}, ${sort}, ${brand === null ? 'no brand' : 'one brand'}`;
    // Every planned row, in loop order: a cut leaves the rows after it unmeasured, never missing.
    const planned = sorts.flatMap((sort) =>
      brands.flatMap((brand) => positions.map((position) => labelOf(position, sort, brand))),
    );

    const breach = await measureUntilCeiling(
      CEILING_MS,
      () => performance.now(),
      async (measure) => {
        for (const sort of sorts) {
          for (const brand of brands) {
            // A page-count call takes the label of its group's `page 1` row.
            const pageOne = labelOf('page 1', sort, brand);
            const { value: firstWithout } = await measure(`${pageOne}, page-count call, no car`, () =>
              getPublicCategoryPage(slug, 1, brand, sort),
            );
            const { value: firstWith } = await measure(`${pageOne}, page-count call, with car`, () =>
              getPublicCategoryPage(slug, 1, brand, sort, carId),
            );
            const lastWithout = firstWithout?.pageCount ?? 1;
            const lastWith = firstWith?.pageCount ?? 1;
            for (const position of positions) {
              const label = labelOf(position, sort, brand);
              const pageWithout = position === 'page 1' ? 1 : lastWithout;
              const pageWith = position === 'page 1' ? 1 : lastWith;
              const samplesWithout: number[] = [];
              const samplesWith: number[] = [];
              // One warm-up call each, then RUNS timed calls.
              await measure(`${label}, warm-up call, no car`, () => getPublicCategoryPage(slug, pageWithout, brand, sort));
              await measure(`${label}, warm-up call, with car`, () =>
                getPublicCategoryPage(slug, pageWith, brand, sort, carId),
              );
              for (let run = 0; run < RUNS; run += 1) {
                const timedCall = `timed call ${run + 1} of ${RUNS}`;
                samplesWithout.push(
                  (await measure(`${label}, ${timedCall}, no car`, () => getPublicCategoryPage(slug, pageWithout, brand, sort))).ms,
                );
                samplesWith.push(
                  (await measure(`${label}, ${timedCall}, with car`, () => getPublicCategoryPage(slug, pageWith, brand, sort, carId))).ms,
                );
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
      `category-fit-cost: ${FIT_COST_PRODUCTS} public products, ${FIT_COST_BRANDS} brands, 2 offers each, median and max of ${RUNS} warm calls (ms)`,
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
    writeTimingReport('category-fit-cost', lines);

    expect(
      breach,
      breach === null ? '' : `${breach.call} took ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`,
    ).toBeNull();
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.without, `${row.label}, no car, median`).toBeLessThan(CEILING_MS);
      expect(row.withCar, `${row.label}, with car, median`).toBeLessThan(CEILING_MS);
    }
  }, 600000);
});

// S15.5 AC 64 and architecture § Integration review item 7: the facets statement is a new query on a measured
// listing, so the engine-oil page is timed too, in the same shape: the same 5,000 products in the fixed
// `aceite-de-motor`, with no selection, one and three selections, each with and without a car, page 1 and the last
// page. Same ceiling as above and no pass threshold of its own: the table is for the human to read.
describe('the filtered engine-oil listing on 5,000 products (S15.5, AC 64), timed', () => {
  it('measures page 1 and the last page with no selection, one and three selections, with and without a car', async () => {
    const { slug, carId } = await seedEngineOilCostCategory();

    type Selection = { label: string; viscosity: string | null; volumeMl: number | null; acea: string | null };
    const selections: Selection[] = [
      { label: 'no selection', viscosity: null, volumeMl: null, acea: null },
      { label: 'one selection', viscosity: '5W-30', volumeMl: null, acea: null },
      { label: 'three selections', viscosity: '5W-30', volumeMl: 4000, acea: 'C3' },
    ];
    type Row = { label: string; without: number; withCar: number; ratio: number; samplesWithout: number[]; samplesWith: number[] };
    const rows: Row[] = [];
    const positions = ['page 1', 'last page'] as const;
    const labelOf = (position: string, selection: Selection): string => `${position}, ${selection.label}`;
    // Every planned row, in loop order: a cut leaves the rows after it unmeasured, never missing.
    const planned = selections.flatMap((selection) => positions.map((position) => labelOf(position, selection)));

    const breach = await measureUntilCeiling(
      CEILING_MS,
      () => performance.now(),
      async (measure) => {
        for (const selection of selections) {
          const call = (page: number, car: number | null) =>
            getPublicCategoryPage(slug, page, null, 'price-asc', car, selection.viscosity, selection.volumeMl, selection.acea);
          // A page-count call takes the label of its group's `page 1` row.
          const pageOne = labelOf('page 1', selection);
          const { value: firstWithout } = await measure(`${pageOne}, page-count call, no car`, () => call(1, null));
          const { value: firstWith } = await measure(`${pageOne}, page-count call, with car`, () => call(1, carId));
          const lastWithout = firstWithout?.pageCount ?? 1;
          const lastWith = firstWith?.pageCount ?? 1;
          for (const position of positions) {
            const label = labelOf(position, selection);
            const pageWithout = position === 'page 1' ? 1 : lastWithout;
            const pageWith = position === 'page 1' ? 1 : lastWith;
            const samplesWithout: number[] = [];
            const samplesWith: number[] = [];
            await measure(`${label}, warm-up call, no car`, () => call(pageWithout, null));
            await measure(`${label}, warm-up call, with car`, () => call(pageWith, carId));
            for (let run = 0; run < RUNS; run += 1) {
              const timedCall = `timed call ${run + 1} of ${RUNS}`;
              samplesWithout.push((await measure(`${label}, ${timedCall}, no car`, () => call(pageWithout, null))).ms);
              samplesWith.push((await measure(`${label}, ${timedCall}, with car`, () => call(pageWith, carId))).ms);
            }
            const without = median(samplesWithout);
            const withCar = median(samplesWith);
            rows.push({ label, without, withCar, ratio: withCar / without, samplesWithout, samplesWith });
          }
        }
      },
    );

    const ms = (value: number, width: number): string => value.toFixed(1).padStart(width);
    const cut = (word: string, width: number): string => word.padStart(width);
    const width = Math.max(...planned.map((label) => label.length));
    // The first planned row without a result is the one in progress; the rest were never reached.
    const stateOf = (index: number): string => (index === rows.length ? CUT_SHORT : NOT_MEASURED);
    const lines = [
      await timingHeader(),
      '',
      `category-engine-oil-cost: ${FIT_COST_PRODUCTS} public products in aceite-de-motor, ${FIT_COST_BRANDS} brands, 2 offers each, a third with no attribute, median and max of ${RUNS} warm calls (ms)`,
      '',
      `${'call'.padEnd(width)} | no car median | no car max | with car median | with car max | ratio`,
      ...planned.map((label, index) => {
        const row = rows[index];
        if (row === undefined) {
          const word = stateOf(index);
          return `${label.padEnd(width)} | ${cut(word, 13)} | ${cut(word, 10)} | ${cut(word, 15)} | ${cut(word, 12)} | ${cut(word, 5)}`;
        }
        return `${row.label.padEnd(width)} | ${ms(row.without, 13)} | ${ms(Math.max(...row.samplesWithout), 10)} | ${ms(row.withCar, 15)} | ${ms(Math.max(...row.samplesWith), 12)} | ${row.ratio.toFixed(2).padStart(5)}`;
      }),
      ...(breach === null
        ? []
        : [
            '',
            `cut short at ${breach.call}: ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling; that row's other calls and the ${planned.length - rows.length - 1} rows after it were not measured, so they show no median`,
          ]),
    ];
    writeTimingReport('category-engine-oil-cost', lines);

    expect(
      breach,
      breach === null ? '' : `${breach.call} took ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`,
    ).toBeNull();
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.without, `${row.label}, no car, median`).toBeLessThan(CEILING_MS);
      expect(row.withCar, `${row.label}, with car, median`).toBeLessThan(CEILING_MS);
    }
  }, 600000);
});

// US-19.6 (#616, 05-design § Timing method item 2): the listing carries a line per shop, so the same 5,000
// engine-oil products are seeded with six approved shops and six offers each (the other tables have two), and
// the engine-oil leaf and its group are timed with the sort `price-asc`, page 1 and the last page, each with
// and without a car. A row holds the no-car and the with-car cells, so four rows are eight measured cells. The
// group is the leaf's parent in the starting tree: it lists the leaf's products and has no filter set, the
// shape the "Mejor €/L" read must also survive. The group's address is read from the starting tree, never
// written here. No pass threshold of its own beyond the printed one; the table is for the human to read.
describe('the engine-oil listing and its group on 5,000 products with six shops each (US-19.6), timed', () => {
  it('measures the leaf and its group, page 1 and the last page, price-asc, with and without a car', async () => {
    const { slug: leafSlug, carId } = await seedEngineOilCostCategory({ shopsPerProduct: 6 });
    const targets = [
      { name: 'leaf', slug: leafSlug },
      { name: 'group', slug: FIXED_CATEGORY_TREE.slug },
    ] as const;
    const sort: CategorySort = 'price-asc';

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
    const positions = ['page 1', 'last page'] as const;
    const labelOf = (position: string, name: string): string => `${position}, ${name}, ${sort}`;
    // Every planned row, in loop order: a cut leaves the rows after it unmeasured, never missing.
    const planned = targets.flatMap((target) => positions.map((position) => labelOf(position, target.name)));

    const breach = await measureUntilCeiling(
      CEILING_MS,
      () => performance.now(),
      async (measure) => {
        for (const target of targets) {
          const call = (page: number, car: number | null) => getPublicCategoryPage(target.slug, page, null, sort, car);
          // A page-count call takes the label of its group's `page 1` row.
          const pageOne = labelOf('page 1', target.name);
          const { value: firstWithout } = await measure(`${pageOne}, page-count call, no car`, () => call(1, null));
          const { value: firstWith } = await measure(`${pageOne}, page-count call, with car`, () => call(1, carId));
          // A drifting target would be a cheap row, not a measurement: the product count is pinned.
          expect(firstWithout?.productCount, `${target.name} lists the engine-oil products`).toBe(FIT_COST_PRODUCTS);
          const lastWithout = firstWithout?.pageCount ?? 1;
          const lastWith = firstWith?.pageCount ?? 1;
          for (const position of positions) {
            const label = labelOf(position, target.name);
            const pageWithout = position === 'page 1' ? 1 : lastWithout;
            const pageWith = position === 'page 1' ? 1 : lastWith;
            const samplesWithout: number[] = [];
            const samplesWith: number[] = [];
            await measure(`${label}, warm-up call, no car`, () => call(pageWithout, null));
            await measure(`${label}, warm-up call, with car`, () => call(pageWith, carId));
            for (let run = 0; run < RUNS; run += 1) {
              const timedCall = `timed call ${run + 1} of ${RUNS}`;
              samplesWithout.push((await measure(`${label}, ${timedCall}, no car`, () => call(pageWithout, null))).ms);
              samplesWith.push((await measure(`${label}, ${timedCall}, with car`, () => call(pageWith, carId))).ms);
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
      `category-six-shops-cost: ${FIT_COST_PRODUCTS} public products in aceite-de-motor and its group, 6 shops and 6 offers each, no selection, median and max of ${RUNS} warm calls (ms)`,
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
    writeTimingReport('category-six-shops-cost', lines);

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
