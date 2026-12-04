import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { getPublicSearchPage } from '@/server/catalogue/search-page';

import { insertFeed, insertFitment, insertListedProduct, insertShop, insertVehicle } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { captureQueries } from '../support/query-count';
import { explainPlan, perRowLimitSubplans, seedFitCostCategory } from '../support/scale-fixtures';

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
    await seedFitCostCategory();
    await resetDatabase();
    const car = await insertVehicle();
    const other = await insertVehicle();
    const feed = await insertFeed((await insertShop()).id);
    const fits = await insertListedProduct({ slug: 'ajusta', title: 'Filtro ajusta', prices: [900] });
    await insertListedProduct({ slug: 'desconocido', title: 'Filtro desconocido', prices: [100] });
    const exact = await insertListedProduct({
      slug: 'exacto',
      title: 'Filtro exacto',
      prices: [50],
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
      expect(queries).toHaveLength(2);
      for (const query of queries) {
        const plan = await explainPlan(query);
        expect(Number(plan['Total Cost'])).toBeLessThan(threshold);
        // 334 follow-ups, point 3: the text offer is picked as one set, not per joined offer row.
        expect(perRowLimitSubplans(plan), `${term}: per-row text pick`).toBe(0);
      }
    }
  });
});
