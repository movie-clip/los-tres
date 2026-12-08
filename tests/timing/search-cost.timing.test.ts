import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';

import { resetDatabase } from '../support/db';
import {
  FIT_COST_BRANDS,
  FIT_COST_PRODUCTS,
  median,
  seedEngineOilCostCategory,
  seedFitCostCategory,
  timingHeader,
  writeTimingReport,
} from '../support/scale-fixtures';
import { CUT_SHORT, measureUntilCeiling, NOT_MEASURED } from '../support/timing-run';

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
