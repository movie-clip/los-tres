import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';

import { insertFeed, insertFitment, insertListedProduct, insertShop, insertVehicle } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { captureQueries, type CapturedQuery } from '../support/query-count';
import {
  explainAnalyzePlan,
  explainPlan,
  perRowLimitSubplans,
  seedFitCostCategory,
  subqueryScanLoops,
  type PlanNode,
} from '../support/scale-fixtures';

/** True when the node or any node under it scans the `fitments` table. */
function scansFitments(node: PlanNode & { 'Relation Name'?: string }): boolean {
  return node['Relation Name'] === 'fitments' || (node.Plans ?? []).some((child) => scansFitments(child));
}

/**
 * The SubPlan and InitPlan nodes at or under `node` that scan `fitments`: one per
 * copy of a fit probe the planner placed in the statement. The InitPlan of a CTE (`m` of
 * the S17.8 statements) holds the probes and is not one: they are counted inside it.
 */
function fitmentSubplans(node: PlanNode & { 'Subplan Name'?: string }): number {
  const isCte = node['Subplan Name']?.startsWith('CTE ') === true;
  const own =
    !isCte &&
    (node['Parent Relationship'] === 'SubPlan' || node['Parent Relationship'] === 'InitPlan') && scansFitments(node) ? 1 : 0;
  return own + (node.Plans ?? []).reduce((sum, child) => sum + fitmentSubplans(child), 0);
}

const LISTING_TABLES = ['offers', 'products', 'feeds', 'shops'] as const;

/**
 * The analysed plans of `queries` while PostgreSQL believes every listing table holds one row: what a
 * table analysed just after a reset, or just before a large import, says until the next analyse. Set in a
 * transaction that is rolled back, on one client, so no other read and no autovacuum sees or undoes it.
 */
async function plansWithOneRowStatistics(queries: readonly CapturedQuery[]): Promise<PlanNode[]> {
  const client = await getDb().$client.connect();
  try {
    await client.query('begin');
    for (const table of LISTING_TABLES) {
      await client.query(
        `update pg_class set reltuples = 1, relpages = greatest(1, pg_relation_size(oid) / current_setting('block_size')::int)
         where oid = $1::regclass`,
        [`public.${table}`],
      );
      await client.query('delete from pg_statistic where starelid = $1::regclass', [`public.${table}`]);
    }
    const plans: PlanNode[] = [];
    for (const { text, params } of queries) {
      const { rows } = await client.query(`explain (analyze, format json) ${text}`, params);
      plans.push(rows[0]['QUERY PLAN'][0].Plan as PlanNode);
    }
    return plans;
  } finally {
    await client.query('rollback');
    client.release();
  }
}

// CR-1 of US-7.7: the with-car search smoke test (search-smoke.test.ts) timed out
// on CI. Its own file, so the 5,000-product seed does not lengthen that one.

beforeEach(resetDatabase);
afterAll(closeDb);
describe('getPublicSearchPage with a car plan cost (CR-1)', () => {
  // The CI timeout of the test above: on a worker whose planner statistics still
  // describe the 5,000-product cost fixture (analysed, then emptied by the reset),
  // a per-product text match was priced as matching half the visible products,
  // the with-car statements passed jit_above_cost, and PostgreSQL's JIT compile
  // took seconds. A cost, not a time: what the machine's speed cannot change.
  it('no with-car search statement reaches the JIT threshold after the planner saw a large catalogue', { timeout: 60_000 }, async () => {
    const { carId, shopSlugs } = await seedFitCostCategory();
    // 334 follow-ups, order 06: on the full fixture, the text match set (text_pick) is
    // built and filtered once per statement. Run under a loop, it re-applied the
    // full-text filter for every joined row: 3.6 s for one brand, 36 s for every
    // product. Analysed, so the loop count is the executor's own.
    const narrow = await captureQueries(() => getPublicSearchPage(parseSearchTerm('marca 3'), 1, carId));
    expect(narrow.result?.state === 'results' ? narrow.result.productCount : 0).toBeGreaterThan(0);
    // S17.8: the list, the cards and the counts; with a choice each is another statement, under the same rules.
    expect(narrow.queries).toHaveLength(3);
    const narrowChosen = await captureQueries(() =>
      getPublicSearchPage(parseSearchTerm('marca 3'), 1, carId, 'marca-3', 'price-asc', shopSlugs[0]),
    );
    expect(narrowChosen.result).toMatchObject({ state: 'results', selectedBrand: { slug: 'marca-3' } });
    expect(narrowChosen.queries).toHaveLength(3);
    for (const [index, query] of [...narrow.queries, ...narrowChosen.queries].entries()) {
      const loops = subqueryScanLoops(await explainAnalyzePlan(query), 'text_pick');
      expect(loops.length, `statement ${index + 1}: the match set is scanned`).toBeGreaterThan(0);
      expect(loops.filter((count) => count > 1), `statement ${index + 1}: match set loops`).toEqual([]);
    }
    await resetDatabase();
    const car = await insertVehicle();
    const other = await insertVehicle();
    const shop = await insertShop();
    const feed = await insertFeed(shop.id);
    const fits = await insertListedProduct({ slug: 'ajusta', title: 'Filtro ajusta', prices: [900], feedId: feed });
    await insertListedProduct({ slug: 'desconocido', title: 'Filtro desconocido', prices: [100] });
    const exact = await insertListedProduct({
      slug: 'exacto',
      title: 'Filtro exacto',
      prices: [50],
      feedId: feed,
      extra: { partNumberNormalised: 'SM1' },
    });
    await insertFitment(fits.id, car.id, feed);
    await insertFitment(exact.id, other.id, feed);

    const client = getDb().$client;
    const threshold = Number((await client.query("select current_setting('jit_above_cost') as cost")).rows[0].cost);
    expect(threshold).toBeGreaterThan(0);
    for (const term of ['filtro', 'SM1']) {
      const { result, queries } = await captureQueries(() => getPublicSearchPage(term, 1, car.id));
      expect(result?.state).toBe('results');
      expect(queries).toHaveLength(3);
      const chosen = await captureQueries(() => getPublicSearchPage(term, 1, car.id, null, 'price-asc', shop.slug));
      expect(chosen.result).toMatchObject({ state: 'results' });
      expect(chosen.queries).toHaveLength(3);
      for (const query of [...queries, ...chosen.queries]) {
        const plan = await explainPlan(query);
        expect(Number(plan['Total Cost'])).toBeLessThan(threshold);
        // 334 follow-ups, point 3: the text offer is picked as one set, not per joined offer row.
        expect(perRowLimitSubplans(plan), `${term}: per-row text pick`).toBe(0);
      }
    }
  });

  // #521: on the broad term the fit scope was pulled up into both with-car statements,
  // so the fit state's CASE and its two fitment probes were copied into every reference
  // to `fit` (8 probes in the count, 12 in the card; 314 ms against a 250 ms threshold).
  // Fenced, the state is evaluated once per product: one probe pair per statement. Its
  // cost stayed far below jit_above_cost, so only the plan's shape can catch it.
  it('each with-car search statement probes the fitments once per product on the broad term', { timeout: 60_000 }, async () => {
    const { carId, shopSlugs } = await seedFitCostCategory();
    const broad = await captureQueries(() => getPublicSearchPage(parseSearchTerm('producto'), 1, carId));
    // The answer on the fixture is unchanged: a third of the products fit, a third are
    // unknown, a third are no-fit by text only (left out); 3,333 listed over 139 pages.
    expect(broad.result).toMatchObject({
      state: 'results',
      page: 1,
      pageCount: 139,
      productCount: 3333,
      fit: { fitsCount: 1666, unknownCount: 1667, leftOutCount: 1667, exactNoFitCount: 0 },
    });
    expect(broad.queries).toHaveLength(3);
    const chosen = await captureQueries(() =>
      getPublicSearchPage(parseSearchTerm('producto'), 1, carId, 'marca-3', 'price-asc', shopSlugs[0]),
    );
    expect(chosen.result).toMatchObject({ state: 'results' });
    expect(chosen.queries).toHaveLength(3);
    // A shop alone: its cards are read beside the list, narrowed by the requested address. No second card read.
    const byShop = await captureQueries(() =>
      getPublicSearchPage(parseSearchTerm('producto'), 1, carId, null, 'price-asc', shopSlugs[0]),
    );
    expect(byShop.result).toMatchObject({ state: 'results', productCount: 3333 });
    expect(byShop.queries).toHaveLength(3);
    const probes: number[] = [];
    for (const query of [...broad.queries, ...chosen.queries, ...byShop.queries]) probes.push(fitmentSubplans(await explainPlan(query)));
    // Per statement (the list, the cards and the counts, plain and with a choice): at least one probe, so the count is not vacuous.
    expect(Math.min(...probes), `fitment subplans per statement: ${probes.join(', ')}`).toBeGreaterThan(0);
    expect(Math.max(...probes), `fitment subplans per statement: ${probes.join(', ')}`).toBeLessThanOrEqual(2);
  });

  // CR-1 and CR-2 of US-17.8: on statistics saying one row, the planner looped the fit scope and, inside it,
  // the text match over every product (7 s and 2.5 million table scans on 40 products). Every list and
  // counts statement with a car, and the ones S17.8 added without one, build the match once. The cards are not
  // covered: the same cure put them over 250 ms on six shops, so they keep their text (D-43). Nor is the plain
  // list without a car, whose text is older.
  it('the list and the counts of a search build the match set once, whatever the statistics say', { timeout: 60_000 }, async () => {
    const car = await insertVehicle();
    const feed = await insertFeed((await insertShop({ slug: 'tienda-elegida' })).id);
    for (let i = 0; i < 40; i += 1) {
      const { id } = await insertListedProduct({
        slug: `estadistica-${i}`,
        title: i < 3 ? `Filtro estadistica ${i}` : `Aceite ${i}`,
        prices: [1000 + i],
        brand: 'Marca',
        extra: { brandNormalised: 'MARCA' },
        ...(i === 0 ? { feedId: feed } : {}),
      });
      if (i === 1) await insertFitment(id, car.id, feed);
    }
    const choices = [
      { choice: 'nothing', brand: null, shop: null },
      { choice: 'a brand', brand: 'marca', shop: null },
      { choice: 'a shop (early cards)', brand: null, shop: 'tienda-elegida' },
      { choice: 'a brand and a shop', brand: 'marca', shop: 'tienda-elegida' },
      { choice: 'no valid shop (cards read again)', brand: null, shop: 'no-existe' },
    ] as const;
    const statements: { label: string; query: CapturedQuery }[] = [];
    for (const vehicleId of [null, car.id]) {
      for (const { choice, brand, shop } of choices) {
        const read = await captureQueries(() => getPublicSearchPage('estadistica', 1, vehicleId, brand, 'price-asc', shop));
        expect(read.result).toMatchObject({ state: 'results', termProductCount: 3 });
        expect(read.queries).toHaveLength(shop === 'no-existe' ? 4 : 3);
        for (const query of read.queries) {
          if (query.text.includes('page_cards')) continue;
          const name = query.text.includes('brand_counts') ? 'counts' : 'list';
          if (vehicleId === null && name === 'list' && choice === 'nothing') continue;
          statements.push({ label: `${vehicleId === null ? 'no car' : 'car'}, ${choice}, ${name}`, query });
        }
      }
    }
    expect(statements).toHaveLength(9 + 10);
    const plans = await plansWithOneRowStatistics(statements.map(({ query }) => query));
    const looped = statements.flatMap(({ label }, index) => {
      const match = subqueryScanLoops(plans[index], 'text_pick');
      expect(match.length, `${label}: the match set is scanned`).toBeGreaterThan(0);
      return Math.max(...match) > 1 ? [`${label}: ${match.join(', ')}`] : [];
    });
    expect(looped).toEqual([]);
  });
});
