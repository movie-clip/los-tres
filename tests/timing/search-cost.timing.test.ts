import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';

import { resetDatabase } from '../support/db';
import {
  FIT_COST_BRANDS,
  FIT_COST_PRODUCTS,
  median,
  seedFitCostCategory,
  timingHeader,
  writeTimingReport,
} from '../support/scale-fixtures';

// 334 follow-ups, point 2: what the public search (/buscar) costs in milliseconds on the
// 5,000-product cost fixture, with and without a car, in the shape of
// category-fit-cost.timing.test.ts. Run by `npm run test:timing` (one worker, on demand);
// the gate does not run it. The table is printed and written to timing-results/ before any
// assertion. The only assertion is the generous regression ceiling on every median; the
// threshold (every median with a car <= 250 ms and <= 3x the no-car median) is printed per
// row and is the human's to accept. Two terms: `producto` is in every shown title (the broad
// search), `marca 3` is one brand (the narrow one).

const RUNS = 5;
const CEILING_MS = 3000;
const THRESHOLD_MS = 250;
const THRESHOLD_RATIO = 3;

beforeEach(resetDatabase);
afterAll(async () => {
  await closeDb();
});

async function timed(call: () => Promise<unknown>): Promise<number> {
  const started = performance.now();
  await call();
  return performance.now() - started;
}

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

    for (const { raw, matched } of terms) {
      const term = parseSearchTerm(raw);
      const first = await getPublicSearchPage(term, 1);
      const firstWith = await getPublicSearchPage(term, 1, carId);
      // A drifting term would be a cheap row, not a measurement: the match count is pinned.
      expect(first?.state === 'results' ? first.productCount : 0, `"${raw}" no-car matches`).toBe(matched);
      const lastWithout = first?.state === 'results' ? first.pageCount : 1;
      const lastWith = firstWith?.state === 'results' ? firstWith.pageCount : 1;
      for (const position of ['page 1', 'last page'] as const) {
        const pageWithout = position === 'page 1' ? 1 : lastWithout;
        const pageWith = position === 'page 1' ? 1 : lastWith;
        const samplesWithout: number[] = [];
        const samplesWith: number[] = [];
        // One warm-up call each, then RUNS timed calls.
        await getPublicSearchPage(term, pageWithout);
        await getPublicSearchPage(term, pageWith, carId);
        for (let run = 0; run < RUNS; run += 1) {
          samplesWithout.push(await timed(() => getPublicSearchPage(term, pageWithout)));
          samplesWith.push(await timed(() => getPublicSearchPage(term, pageWith, carId)));
        }
        const without = median(samplesWithout);
        const withCar = median(samplesWith);
        const ratio = withCar / without;
        rows.push({
          label: `${position}, "${raw}" (${matched})`,
          samplesWithout,
          samplesWith,
          without,
          withCar,
          ratio,
          met: withCar <= THRESHOLD_MS && ratio <= THRESHOLD_RATIO,
        });
      }
    }

    const ms = (value: number, width: number): string => value.toFixed(1).padStart(width);
    const width = Math.max(...rows.map((row) => row.label.length));
    const first = rows[0];
    const lines = [
      await timingHeader(),
      '',
      `search-cost: ${FIT_COST_PRODUCTS} public products, ${FIT_COST_BRANDS} brands, 2 offers each, median and max of ${RUNS} warm calls (ms)`,
      '',
      `${'call'.padEnd(width)} | no car median | no car max | with car median | with car max | ratio | threshold (<= ${THRESHOLD_MS} ms and <= ${THRESHOLD_RATIO}x)`,
      ...rows.map(
        (row) =>
          `${row.label.padEnd(width)} | ${ms(row.without, 13)} | ${ms(Math.max(...row.samplesWithout), 10)} | ${ms(row.withCar, 15)} | ${ms(Math.max(...row.samplesWith), 12)} | ${row.ratio.toFixed(2).padStart(5)} | ${row.met ? 'met' : 'NOT MET'}`,
      ),
      '',
      `raw samples of the first row (${first.label}), in call order: no car ${first.samplesWithout.map((v) => v.toFixed(1)).join(', ')}; with car ${first.samplesWith.map((v) => v.toFixed(1)).join(', ')}`,
    ];
    writeTimingReport('search-cost', lines);

    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.without, `${row.label}, no car, median`).toBeLessThan(CEILING_MS);
      expect(row.withCar, `${row.label}, with car, median`).toBeLessThan(CEILING_MS);
    }
  }, 600000);
});
