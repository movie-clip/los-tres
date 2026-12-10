import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { listSourcesForAdmin } from '@/server/admin/sources';

import { resetDatabase } from '../support/db';
import { stubLocalFlag } from '../support/local-flag';
import { captureQueries } from '../support/query-count';
import {
  median,
  seedAdminSourcesCost,
  timingHeader,
  writeTimingReport,
  type AdminSourcesCostSeed,
  type PlanNode,
} from '../support/scale-fixtures';
import { CUT_SHORT, measureUntilCeiling, NOT_MEASURED } from '../support/timing-run';

// #383: what listSourcesForAdmin() (the two reads /admin/tiendas pays) costs in milliseconds on a large
// invented catalogue, in the shape of search-panel-cost.timing.test.ts. Run by `npm run test:timing` (one
// worker, on demand); the gate does not run it. Two sizes, both measured, so the table shows growth: one
// warm-up call and five timed calls each, through `measureUntilCeiling`. The table is written to
// timing-results/ before any assertion. Asserted: only the 3,000 ms ceiling and the pinned counts (a
// drifting fixture must not pass as a cheap row). The 500 ms threshold and the growth ratio are printed and
// are the human's to read; the reader is not changed by this file. The flag-off reading only (the deployed case).

const RUNS = 5;
const CEILING_MS = 3000;
const THRESHOLD_MS = 500;
const GROWTH_LIMIT = 6;

const SIZES = [
  { name: 'medium', shops: 10, feedsPerShop: 2, products: 2000, offersPerProduct: 5 },
  { name: 'large', shops: 25, feedsPerShop: 2, products: 10000, offersPerProduct: 5 },
] as const;

beforeEach(async () => {
  await resetDatabase();
  stubLocalFlag('off');
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

type Analysed = PlanNode & { 'Actual Rows'?: number; 'Subplan Name'?: string };
type Totals = { shops: number; feeds: number; offerRowCount: number; offerCount: number; onSiteOfferCount: number };
type PlanFigures = { size: string; executionMs: number; subplans: { name: string; loops: number }[]; joined: number | null };
type Row = {
  size: string;
  seed: AdminSourcesCostSeed;
  totals: Totals;
  samples: number[];
  median: number;
  max: number;
  met: boolean;
};

function totalsOf(shops: Awaited<ReturnType<typeof listSourcesForAdmin>>): Totals {
  const feeds = shops.flatMap((shop) => shop.feeds);
  return {
    shops: shops.length,
    feeds: feeds.length,
    offerRowCount: feeds.reduce((sum, feed) => sum + feed.offerRowCount, 0),
    offerCount: feeds.reduce((sum, feed) => sum + feed.offerCount, 0),
    onSiteOfferCount: feeds.reduce((sum, feed) => sum + feed.onSiteOfferCount, 0),
  };
}

/** Every SubPlan root of a plan, with the loops it ran: a subquery the executor evaluates once per row of its parent shows loops above 1. */
function subplanLoops(node: Analysed, found: { name: string; loops: number }[] = []): { name: string; loops: number }[] {
  if (node['Parent Relationship'] === 'SubPlan') {
    found.push({ name: node['Subplan Name'] ?? 'SubPlan', loops: node['Actual Loops'] ?? 0 });
  }
  for (const child of node.Plans ?? []) subplanLoops(child as Analysed, found);
  return found;
}

/** The rows that went into the first aggregate: the joined offer rows the feed statement groups. */
function rowsIntoAggregate(node: Analysed): number | null {
  if (node['Node Type'].includes('Aggregate')) {
    const input = (node.Plans ?? []).find((child) => child['Parent Relationship'] !== 'SubPlan') as Analysed | undefined;
    return input === undefined ? null : (input['Actual Rows'] ?? 0) * (input['Actual Loops'] ?? 1);
  }
  for (const child of node.Plans ?? []) {
    const found = rowsIntoAggregate(child as Analysed);
    if (found !== null) return found;
  }
  return null;
}

describe('listSourcesForAdmin on a large invented catalogue, timed', () => {
  it('measures the whole call at 10,000 and at 50,000 offers, and explains the feed statement', async () => {
    const rows: Row[] = [];
    const held: { plan: PlanFigures | null } = { plan: null };

    const breach = await measureUntilCeiling(
      CEILING_MS,
      () => performance.now(),
      async (measure) => {
        for (const size of SIZES) {
          if (rows.length > 0) await resetDatabase();
          const seed = await seedAdminSourcesCost(size);
          const label = `${size.name} (${seed.shops} shops, ${seed.feeds} feeds, ${seed.offerRowCount} offers)`;
          const { value: first } = await measure(`${label}, warm-up call`, () => listSourcesForAdmin());
          const samples: number[] = [];
          for (let run = 0; run < RUNS; run += 1) {
            samples.push((await measure(`${label}, timed call ${run + 1} of ${RUNS}`, () => listSourcesForAdmin())).ms);
          }
          const value = median(samples);
          rows.push({
            size: label,
            seed,
            totals: totalsOf(first),
            samples,
            median: value,
            max: Math.max(...samples),
            met: value <= THRESHOLD_MS,
          });

          if (size.name === 'large') {
            // The feed statement is the one that groups; it is run once more under explain (analyze).
            const captured = await captureQueries(() => listSourcesForAdmin());
            const feedStatement = captured.queries.find((query) => /group by/i.test(query.text));
            if (feedStatement !== undefined) {
              const explained = await getDb().$client.query(
                `explain (analyze, format json) ${feedStatement.text}`,
                feedStatement.params,
              );
              const root = explained.rows[0]['QUERY PLAN'][0] as { Plan: Analysed; 'Execution Time': number };
              held.plan = {
                size: label,
                executionMs: root['Execution Time'],
                subplans: subplanLoops(root.Plan),
                joined: rowsIntoAggregate(root.Plan),
              };
            }
          }
        }
      },
    );

    const ms = (value: number, width: number): string => value.toFixed(1).padStart(width);
    const width = Math.max(...SIZES.map((size) => `${size.name} (${size.shops} shops, ${size.shops * size.feedsPerShop} feeds, ${size.products * size.offersPerProduct} offers)`.length));
    const stateOf = (index: number): string => (index === rows.length ? CUT_SHORT : NOT_MEASURED);
    const growth =
      rows[0] !== undefined && rows[1] !== undefined
        ? { ratio: rows[1].median / rows[0].median, offers: rows[1].seed.offerRowCount / rows[0].seed.offerRowCount }
        : null;
    const { plan } = held;
    const maxLoops = plan === null ? 0 : Math.max(0, ...plan.subplans.map((s) => s.loops));
    const lines = [
      await timingHeader(),
      '',
      `admin-sources-cost: listSourcesForAdmin(), invented offers, flag off; median and max of ${RUNS} warm calls (ms)`,
      '',
      `${'size'.padEnd(width)} | median | max    | threshold (<= ${THRESHOLD_MS} ms)`,
      ...SIZES.map((size, index) => {
        const label = `${size.name} (${size.shops} shops, ${size.shops * size.feedsPerShop} feeds, ${size.products * size.offersPerProduct} offers)`;
        const row = rows[index];
        if (row === undefined) {
          const word = stateOf(index);
          return `${label.padEnd(width)} | ${word} | ${word} | ${word}`;
        }
        return `${row.size.padEnd(width)} | ${ms(row.median, 6)} | ${ms(row.max, 6)} | ${row.met ? 'met' : 'NOT MET'}`;
      }),
      '',
      growth === null
        ? 'large/medium median ratio: not measured'
        : `large/medium median ratio: ${growth.ratio.toFixed(2)} (offers grew ${growth.offers}x; worse than linear above ${GROWTH_LIMIT}): ${growth.ratio > GROWTH_LIMIT ? 'ABOVE' : 'within'}`,
      plan === null
        ? 'feed statement plan: not captured'
        : `feed statement plan (explain analyze, ${plan.size}): execution time ${plan.executionMs.toFixed(1)} ms; joined offer rows into the aggregate ${plan.joined ?? 'n/a'}; subplans ${plan.subplans.map((s) => `${s.name} x${s.loops}`).join(', ') || 'none'}`,
      plan === null
        ? 'product-visibility subquery per joined offer row: not captured'
        : `product-visibility subquery ran once per joined offer row: ${plan.joined !== null && maxLoops >= plan.joined ? 'yes' : 'no'} (most loops of any subplan ${maxLoops}, joined offer rows ${plan.joined ?? 'n/a'})`,
      '',
      ...(breach === null
        ? []
        : [`cut short at ${breach.call}: ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`]),
      ...rows.map((row) => `raw samples, ${row.size}: ${row.samples.map((v) => v.toFixed(1)).join(', ')}`),
      ...rows.map(
        (row) =>
          `counts, ${row.size}: shops ${row.totals.shops}, feeds ${row.totals.feeds}, offerRowCount ${row.totals.offerRowCount}, offerCount ${row.totals.offerCount}, onSiteOfferCount ${row.totals.onSiteOfferCount}`,
      ),
    ];
    writeTimingReport('admin-sources-cost', lines);

    expect(
      breach,
      breach === null ? '' : `${breach.call} took ${breach.ms.toFixed(1)} ms, at or over the ${CEILING_MS} ms ceiling`,
    ).toBeNull();
    expect(rows).toHaveLength(SIZES.length);
    for (const row of rows) {
      // A drifting fixture must not pass as a cheap row: every total is the fixture's own formula.
      expect(row.totals, `${row.size}, counts`).toEqual({
        shops: row.seed.shops,
        feeds: row.seed.feeds,
        offerRowCount: row.seed.offerRowCount,
        offerCount: row.seed.offerCount,
        onSiteOfferCount: row.seed.onSiteOfferCount,
      });
      expect(row.totals.onSiteOfferCount, `${row.size}, on site`).toBeGreaterThan(0);
      expect(row.totals.onSiteOfferCount, `${row.size}, on site below current`).toBeLessThan(row.totals.offerCount);
      expect(row.totals.offerCount, `${row.size}, current below rows`).toBeLessThan(row.totals.offerRowCount);
    }
  }, 600000);
});
