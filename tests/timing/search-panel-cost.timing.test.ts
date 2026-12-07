import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/(public)/api/buscar/route';
import { closeDb, getDb } from '@/db/client';
import { categories } from '@/db/schema';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import type { SearchPanelAnswer } from '@/server/catalogue/search-panel';
import { parseSearchTerm } from '@/server/catalogue/search-query';

import { resetDatabase } from '../support/db';
import {
  FIT_COST_BRANDS,
  FIT_COST_PRODUCTS,
  FIT_COST_SLUG,
  median,
  seedFitCostCategory,
  timingHeader,
  writeTimingReport,
} from '../support/scale-fixtures';
import { CUT_SHORT, measureUntilCeiling, NOT_MEASURED } from '../support/timing-run';

// S19.4 T15 (AC 57, D-2 Q-16): what the home panel's route costs in milliseconds on the 5,000-product
// cost fixture, in the shape of search-cost.timing.test.ts. Run by `npm run test:timing` (one worker,
// on demand); the gate does not run it. The fixture's category is renamed "Cinco mil" so one term
// matches it. Four terms: one in every title, one brand (a tenth), the category, and nothing. Every
// call goes through `measureUntilCeiling`; the table is written to timing-results/ before any
// assertion. Only the 3,000 ms ceiling is asserted; the 250 ms threshold is printed per row and is
// the human's to accept.

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (options: string | { namespace: string }) =>
      createTranslator({
        locale: 'es-ES',
        messages: all,
        namespace: typeof options === 'string' ? options : options.namespace,
      } as never) as unknown,
  };
});

const RUNS = 5;
const CEILING_MS = 3000;
const THRESHOLD_MS = 250;

beforeEach(resetDatabase);
afterAll(async () => {
  await closeDb();
});

async function ask(raw: string): Promise<SearchPanelAnswer> {
  const response = await GET(new Request(`http://127.0.0.1:3000/api/buscar?${new URLSearchParams({ q: raw })}`));
  if (response.status !== 200) throw new Error(`status ${response.status}`);
  return (await response.json()) as SearchPanelAnswer;
}

describe('the home panel route on 5,000 products, timed', () => {
  it('measures a broad, a narrow, a category and a no-match term', async () => {
    await seedFitCostCategory();
    await getDb().update(categories).set({ name: 'Cinco mil' }).where(eq(categories.slug, FIT_COST_SLUG));

    // A drifting term would be a cheap row, not a measurement: every count is pinned.
    const terms = [
      { raw: 'producto', matched: FIT_COST_PRODUCTS, products: 5, categories: 0 },
      { raw: 'marca 3', matched: FIT_COST_PRODUCTS / FIT_COST_BRANDS, products: 5, categories: 0 },
      { raw: 'cinco mil', matched: 0, products: 0, categories: 1 },
      { raw: 'zzzz', matched: 0, products: 0, categories: 0 },
    ];
    const labelOf = ({ raw, matched, products, categories: cats }: (typeof terms)[number]) =>
      `"${raw}" (${matched} products match; rows ${cats} + ${products})`;
    const planned = terms.map(labelOf);

    type Row = { label: string; samples: number[]; median: number; met: boolean };
    const rows: Row[] = [];

    const breach = await measureUntilCeiling(
      CEILING_MS,
      () => performance.now(),
      async (measure) => {
        for (const term of terms) {
          const label = labelOf(term);
          const page = await getPublicSearchPage(parseSearchTerm(term.raw), 1, null);
          expect(page?.state === 'results' ? page.productCount : 0, `"${term.raw}" /buscar matches`).toBe(term.matched);
          const { value: first } = await measure(`${label}, warm-up call`, () => ask(term.raw));
          expect(first.products, `"${term.raw}" product rows`).toHaveLength(term.products);
          expect(first.categories, `"${term.raw}" category rows`).toHaveLength(term.categories);
          if (term.categories === 1) expect(first.categories[0].productCount).toBe(FIT_COST_PRODUCTS);
          const samples: number[] = [];
          for (let run = 0; run < RUNS; run += 1) {
            samples.push((await measure(`${label}, timed call ${run + 1} of ${RUNS}`, () => ask(term.raw))).ms);
          }
          const value = median(samples);
          rows.push({ label, samples, median: value, met: value <= THRESHOLD_MS });
        }
      },
    );

    const ms = (value: number, width: number): string => value.toFixed(1).padStart(width);
    const width = Math.max(...planned.map((label) => label.length));
    const stateOf = (index: number): string => (index === rows.length ? CUT_SHORT : NOT_MEASURED);
    const lines = [
      await timingHeader(),
      '',
      `search-panel-cost: GET /api/buscar, ${FIT_COST_PRODUCTS} public products, ${FIT_COST_BRANDS} brands, 2 offers each, category renamed "Cinco mil"; median and max of ${RUNS} warm calls (ms)`,
      '',
      `${'term'.padEnd(width)} | median | max    | threshold (<= ${THRESHOLD_MS} ms)`,
      ...planned.map((label, index) => {
        const row = rows[index];
        if (row === undefined) {
          const word = stateOf(index);
          return `${label.padEnd(width)} | ${word} | ${word} | ${word}`;
        }
        return `${row.label.padEnd(width)} | ${ms(row.median, 6)} | ${ms(Math.max(...row.samples), 6)} | ${row.met ? 'met' : 'NOT MET'}`;
      }),
      '',
      ...(breach === null
        ? []
        : [`cut short at ${breach.call}: ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`]),
      ...rows.map((row) => `raw samples, ${row.label}: ${row.samples.map((v) => v.toFixed(1)).join(', ')}`),
    ];
    writeTimingReport('search-panel-cost', lines);

    expect(
      breach,
      breach === null ? '' : `${breach.call} took ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`,
    ).toBeNull();
    expect(rows).toHaveLength(terms.length);
    for (const row of rows) expect(row.median, `${row.label}, median`).toBeLessThan(CEILING_MS);
  }, 600000);
});
