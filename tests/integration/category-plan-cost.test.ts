import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import type { CategorySort } from '@/server/catalogue/category-query';

import { insertCategory, insertFeed, insertFitment, insertListedProduct, insertShop, insertVehicle } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { captureQueries } from '../support/query-count';
import { explainPlan, FIT_COST_BRAND, perRowLimitSubplans, seedFitCostCategory } from '../support/scale-fixtures';

// 334 follow-ups, point 3: the category listing picks the text offer (S7.7) as one
// set per statement, not once per joined offer row. The correlated pick is an
// `order by id limit 1` subplan the executor ran for every offer row a card
// statement joins (10,000 on the cost fixture), before GROUP BY and LIMIT. A plan
// shape and a cost, never a time: what the machine's speed cannot change.

beforeEach(resetDatabase);
afterAll(closeDb);

const SORTS: CategorySort[] = ['price-asc', 'name'];

describe('getPublicCategoryPage plan cost (334 follow-ups, point 3)', () => {
  it('no statement picks the text offer per row, and none reaches the JIT threshold after the planner saw a large catalogue', { timeout: 60_000 }, async () => {
    // The seed starts from compacted tables (seedFitCostCategory), so the statistics
    // below are the fixture's own, whatever the worker ran before (order 07).
    const { slug, carId } = await seedFitCostCategory();
    const client = getDb().$client;
    const threshold = Number((await client.query("select current_setting('jit_above_cost') as cost")).rows[0].cost);
    expect(threshold).toBeGreaterThan(0);
    // S19.12: one chosen shop (the fixture's first) beside none; the shop read is statement S of every call.
    const [firstShop] = (await getDb().execute<{ slug: string }>(sql`select slug from shops order by id limit 1`)).rows;
    for (const sort of SORTS) {
      for (const car of [null, carId]) {
        for (const brand of [null, FIT_COST_BRAND]) {
          for (const shops of sort === 'price-asc' ? [null, firstShop.slug] : [null]) {
            const label = `${sort}, car ${car}, brand ${brand}, shops ${shops}`;
            const { result, queries } = await captureQueries(() => getPublicCategoryPage(slug, 1, brand, sort, car, null, null, null, shops));
            expect(result?.state, label).toBe('results');
            for (const query of queries) {
              const plan = await explainPlan(query);
              expect(perRowLimitSubplans(plan), `${label}: per-row text pick`).toBe(0);
              // Above it, PostgreSQL JIT-compiles the statement on every call (06: 420-940 ms).
              expect(plan['Total Cost'], `${label}: cost on the 5,000 fixture`).toBeLessThan(threshold);
            }
          }
        }
      }
    }

    // As search-plan-cost.test.ts: the worker's statistics still describe the 5,000 products.
    await resetDatabase();
    const category = await insertCategory({ slug: 'pocos' });
    const vehicle = await insertVehicle();
    const feed = await insertFeed((await insertShop()).id);
    const fits = await insertListedProduct({ slug: 'ajusta', title: 'Filtro ajusta', prices: [900], categoryId: category.id });
    await insertListedProduct({ slug: 'desconocido', title: 'Filtro desconocido', prices: [100, 200], categoryId: category.id });
    await insertFitment(fits.id, vehicle.id, feed);

    for (const sort of SORTS) {
      for (const car of [null, vehicle.id]) {
        const { result, queries } = await captureQueries(() => getPublicCategoryPage('pocos', 1, null, sort, car));
        expect(result?.products.map((card) => card.slug).sort(), `${sort}, car ${car}`).toEqual(['ajusta', 'desconocido']);
        for (const query of queries) {
          const plan = await explainPlan(query);
          expect(plan['Total Cost'], `${sort}, car ${car}: cost`).toBeLessThan(threshold);
          expect(perRowLimitSubplans(plan), `${sort}, car ${car}: per-row text pick`).toBe(0);
        }
      }
    }
  });
});
