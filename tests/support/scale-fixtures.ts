import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { eq, sql } from 'drizzle-orm';
import { expect } from 'vitest';

import { getDb } from '@/db/client';
import { categories } from '@/db/schema';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';

import { defaultCategoryId, insertCategory, insertFeed, insertShop, vehicleIdBySlug } from './catalogue';
import { engineOilTarget } from './attributes';
import { assertTestDatabase } from './db';
import type { CapturedQuery } from './query-count';

// Data sets at the scale the cost tests need, shared by the gate's counting tests
// (tests/integration/category-fit-cost.test.ts, sitemap-performance.test.ts) and
// the timing tests (tests/timing/, `npm run test:timing`), so the two always
// measure the same rows (no-clock-in-gate S-1). Each seed ends with
// `vacuum (analyze)` of the tables it fills: it sets the visibility map and the
// statistics before anything is measured, so autovacuum cannot change a plan
// halfway through a test.

export const FIT_COST_PRODUCTS = 5000;
export const FIT_COST_BRANDS = 10;
/** The slug of the brand whose products the "one brand" calls list (Marca 3). */
export const FIT_COST_BRAND = 'marca-3';
export const FIT_COST_SLUG = 'cinco-mil';

/**
 * S5.8 AC 43: 5,000 public products in one leaf category `cinco-mil`, ten brands,
 * two offers each from two approved feeds, prices spread over 5 to 95 euros. One
 * third fit the car (the car and seven others), one third fit only other
 * vehicles (so they are no-fit), one third have no fitment. Returns the car's
 * vehicle id. The test database must be this worker's own.
 */
export async function seedFitCostCategory(): Promise<{
  slug: 'cinco-mil';
  carId: number;
  products: 5000;
  shopSlugs: string[];
}> {
  await assertTestDatabase();
  const category = await insertCategory({ slug: FIT_COST_SLUG });
  const { carId, shopSlugs } = await seedCostRows({ categoryId: category.id, slugPrefix: 'costo-', attributes: false });
  return { slug: FIT_COST_SLUG, carId, products: FIT_COST_PRODUCTS, shopSlugs };
}

export const ENGINE_OIL_COST_SLUG = 'aceite-de-motor';

/**
 * S15.5 AC 64: the same 5,000 products, brands, offers, prices and fitments as `seedFitCostCategory`, in the
 * fixed engine-oil category (the filters draw there only, so `cinco-mil` cannot stand in). A third of the
 * products hold no attribute at all; the rest hold one of four viscosity grades, one of four volumes and one of
 * four ACEA sets (one of them two tokens), chosen by independent digits of the product number so any mix of the
 * three selections lists something, so every group draws and each selection narrows a real share of the list. Returns the car's vehicle id. The test database must be this worker's own.
 */
export async function seedEngineOilCostCategory(
  o: { shopsPerProduct?: number; shopsInCatalogue?: number } = {},
): Promise<{ slug: 'aceite-de-motor'; carId: number; products: 5000; shopSlugs: string[] }> {
  await assertTestDatabase();
  const target = await engineOilTarget();
  // The filters follow the category's filter set (S18.4), so the fixture sets it rather than resting on the start step.
  await getDb().update(categories).set({ filterSet: 'engine_oil' }).where(eq(categories.id, target.id));
  const { carId, shopSlugs } = await seedCostRows({
    categoryId: target.id,
    slugPrefix: 'aceite-costo-',
    attributes: true,
    shopsPerProduct: o.shopsPerProduct,
    shopsInCatalogue: o.shopsInCatalogue,
  });
  return { slug: ENGINE_OIL_COST_SLUG, carId, products: FIT_COST_PRODUCTS, shopSlugs };
}

/** The number of approved shops (one feed each) and of offers per product the cost fixtures seed unless told otherwise. */
export const FIT_COST_SHOPS_PER_PRODUCT = 2;

async function seedCostRows(o: {
  categoryId: number;
  slugPrefix: string;
  attributes: boolean;
  /** Approved shops, each with one approved feed, and so offers per product, at distinct prices. Default 2. */
  shopsPerProduct?: number;
  /**
   * Approved shops in the catalogue, at least `shopsPerProduct`; default `shopsPerProduct`, which is the
   * cross join (every shop sells every product). Above it a product's offers come from `shopsPerProduct`
   * consecutive shops, the first one rotating with the product id, so a chosen shop narrows the list.
   */
  shopsInCatalogue?: number;
}): Promise<{ carId: number; shopSlugs: string[] }> {
  const db = getDb();
  const shopsPerProduct = o.shopsPerProduct ?? FIT_COST_SHOPS_PER_PRODUCT;
  const shopsInCatalogue = o.shopsInCatalogue ?? shopsPerProduct;
  expect(shopsPerProduct).toBeGreaterThanOrEqual(1);
  expect(shopsInCatalogue).toBeGreaterThanOrEqual(shopsPerProduct);
  await compactListingTables();
  const feedIds: number[] = [];
  const shopSlugs: string[] = [];
  for (let shop = 0; shop < shopsInCatalogue; shop += 1) {
    const inserted = await insertShop();
    shopSlugs.push(inserted.slug);
    feedIds.push(await insertFeed(inserted.id));
  }
  const feedA = feedIds[0];
  const feedValues = sql.join(
    feedIds.map((feedId) => sql`(${feedId}::int)`),
    sql`, `,
  );
  // Only for shopsInCatalogue > shopsPerProduct: each feed with its position, to pick consecutive shops per product.
  const rotatingFeedValues = sql.join(
    feedIds.map((feedId, position) => sql`(${feedId}::int, ${position}::int)`),
    sql`, `,
  );

  const carId = await vehicleIdBySlug(VEHICLE_CATALOGUE[0].slug);
  const otherRows = await db.execute<{ id: number }>(sql`select id from vehicles where id <> ${carId} order by id`);
  const others = otherRows.rows.map((row) => Number(row.id));
  expect(others.length).toBeGreaterThanOrEqual(40);
  const othersArray = sql.raw(`array[${others.join(',')}]`);
  const n = others.length;

  // The attribute columns and their values, only for the engine-oil fixture: a third none, the rest by modulus.
  const attributeColumns = o.attributes ? sql`, attr_viscosity, attr_volume_ml, attr_acea` : sql``;
  const attributeValues = o.attributes
    ? sql`,
           case when g % 3 = 0 then null else (array['0W-20', '5W-30', '5W-40', '10W-40'])[1 + g % 4] end,
           case when g % 3 = 0 then null else (array[1000, 4000, 4500, 5000])[1 + (g / 4) % 4] end,
           case when g % 3 = 0 then null else case (g / 16) % 4
             when 0 then array['C3'] when 1 then array['A3/B4'] when 2 then array['A3/B4', 'C3'] else array['C2'] end end`
    : sql``;

  await db.execute(sql`
    insert into products (slug, title, brand, brand_normalised, category_id${attributeColumns})
    select ${o.slugPrefix}::text || g,
           'Producto ' || lpad(((g * 7919) % ${FIT_COST_PRODUCTS})::text, 5, '0'),
           'Marca ' || (g % ${FIT_COST_BRANDS}),
           'MARCA ' || (g % ${FIT_COST_BRANDS}),
           ${o.categoryId}${attributeValues}
    from generate_series(1, ${FIT_COST_PRODUCTS}) as g
  `);
  // The cross join below is the fixture every earlier table was measured on: its text stays as it was.
  if (shopsInCatalogue === shopsPerProduct) {
    await db.execute(sql`
      insert into offers (product_id, feed_id, external_id, price_cents, url, price_updated_at, title, description)
      select p.id, f.feed_id, 'e-' || p.id || '-' || f.feed_id, 500 + ((p.id * 37 + f.feed_id * 11) % 9000),
             'https://affiliate.example/never-public', now(), p.title, p.description
      from products p cross join (values ${feedValues}) as f(feed_id)
    `);
  } else {
    await db.execute(sql`
      insert into offers (product_id, feed_id, external_id, price_cents, url, price_updated_at, title, description)
      select p.id, f.feed_id, 'e-' || p.id || '-' || f.feed_id, 500 + ((p.id * 37 + f.feed_id * 11) % 9000),
             'https://affiliate.example/never-public', now(), p.title, p.description
      from products p cross join (values ${rotatingFeedValues}) as f(feed_id, position)
      where ((p.id - f.position) % ${shopsInCatalogue}::int + ${shopsInCatalogue}::int) % ${shopsInCatalogue}::int < ${shopsPerProduct}::int
    `);
  }
  await db.execute(sql`
    insert into fitments (product_id, vehicle_id, feed_id)
    select p.id, ${carId}::int, ${feedA}::int from products p where p.id % 3 = 0
  `);
  await db.execute(sql`
    insert into fitments (product_id, vehicle_id, feed_id)
    select p.id, (${othersArray})[1 + ((p.id + k) % ${n}::int)], ${feedA}::int
    from products p, generate_series(1, 8) as k
    where p.id % 3 = 1 or (p.id % 3 = 0 and k <= 7)
  `);
  await db.execute(sql`vacuum (analyze) products`);
  await db.execute(sql`vacuum (analyze) offers`);
  await db.execute(sql`vacuum (analyze) fitments`);
  // The small tables a listing joins, too: otherwise their statistics are whatever
  // autovacuum last sampled on this worker, at a moment no test controls (order 07).
  await db.execute(sql`vacuum (analyze) feeds, shops, vehicles, categories`);

  return { carId, shopSlugs };
}

/**
 * Rewrites the tables a listing reads to their live rows (`vacuum full`), so a
 * seed's statistics are its own. resetDatabase deletes rows and a plain vacuum
 * keeps the file, so every earlier seed on the worker left dead pages: the
 * planner prices a scan by pages, and the same statement cost 96,451 in a file
 * run alone and 101,912 after other seeds on its worker (relpages of products
 * 97 vs 222, offers 173 vs 348; order 07). The worker's own database only.
 */
async function compactListingTables(): Promise<void> {
  await assertTestDatabase();
  await getDb().execute(sql`vacuum full products, offers, fitments, feeds, shops, vehicles, categories`);
}

/**
 * S6.2: `count` public products `perf-<n>` in the default category, one offer
 * each (1000 cents, an approved feed), so the sitemap lists every one of them.
 * The test database must be this worker's own.
 */
export async function seedSitemapProducts(count: number): Promise<void> {
  await assertTestDatabase();
  const db = getDb();
  const categoryId = await defaultCategoryId();
  const feedId = await insertFeed((await insertShop()).id);

  await db.execute(sql`
    insert into products (slug, title, category_id)
    select 'perf-' || g, 'Producto ' || g, ${categoryId} from generate_series(1, ${count}) as g
  `);
  await db.execute(sql`
    insert into offers (product_id, feed_id, external_id, price_cents, url, price_updated_at, title, description)
    select id, ${feedId}, 'e-' || id, 1000, 'https://affiliate.example/never-public', now(), title, description from products
  `);
  await db.execute(sql`vacuum (analyze) products`);
  await db.execute(sql`vacuum (analyze) offers`);
}

/** What `seedAdminSourcesCost` stored and what `listSourcesForAdmin()` must therefore count, summed over every feed. */
export type AdminSourcesCostSeed = {
  shops: number;
  feeds: number;
  /** Every offer row, removed ones included (`offerRowCount`). */
  offerRowCount: number;
  /** The offers not removed (`offerCount`). */
  offerCount: number;
  /** The offers the public product page lists (`onSiteOfferCount`), the local flag off. */
  onSiteOfferCount: number;
};

/**
 * #383: the catalogue /admin/tiendas lists, at the size a cost table needs. `shops` shops of `feedsPerShop`
 * feeds each, `products` public products in the starting tree's first category, `offersPerProduct` offers
 * each, spread over the feeds round robin. Invented rows only, integer-cent prices. The states are disjoint
 * residue classes of the zero-based offer number `o` (feed `f = o % feeds`, shop `s = floor(f / feedsPerShop)`),
 * so every total is a closed formula, computed here and returned: a feed is unapproved when `f % 10 = 9`, a
 * shop when `s % 20 = 19`, an offer is hidden when `o % 10 = 0`, removed when `o % 10 = 1`, in review when
 * `o % 10 = 2`. Needs the number of feeds to be a multiple of 10, so the classes stay disjoint. The test
 * database must be this worker's own.
 */
export async function seedAdminSourcesCost(o: {
  shops: number;
  feedsPerShop: number;
  products: number;
  offersPerProduct: number;
}): Promise<AdminSourcesCostSeed> {
  await assertTestDatabase();
  const db = getDb();
  const feedCount = o.shops * o.feedsPerShop;
  expect(feedCount % 10).toBe(0);
  await compactListingTables();

  const feedIds: number[] = [];
  for (let shop = 0; shop < o.shops; shop += 1) {
    const inserted = await insertShop({ isApproved: shop % 20 !== 19 });
    for (let feed = 0; feed < o.feedsPerShop; feed += 1) {
      const f = shop * o.feedsPerShop + feed;
      feedIds.push(await insertFeed(inserted.id, { isApproved: f % 10 !== 9 }));
    }
  }

  const first = await db.execute<{ id: number }>(
    sql`select id from categories where parent_id is not null order by id limit 1`,
  );
  const categoryId = Number(first.rows[0]?.id);
  expect(Number.isInteger(categoryId)).toBe(true);

  await db.execute(sql`
    insert into products (slug, title, category_id)
    select 'admin-costo-' || g, 'Producto ' || g, ${categoryId}
    from generate_series(0, ${o.products - 1}) as g
  `);
  const feedArray = sql.raw(`array[${feedIds.join(',')}]`);
  await db.execute(sql`
    insert into offers (product_id, feed_id, external_id, price_cents, url, price_updated_at, title,
                        is_hidden, is_removed, in_review)
    select p.id, (${feedArray})[1 + n % ${feedCount}::int], 'e-' || n, 500 + (n * 37) % 9000,
           'https://affiliate.example/never-public', now(), p.title,
           n % 10 = 0, n % 10 = 1, n % 10 = 2
    from (select id, title, row_number() over (order by id) - 1 as g from products where slug like 'admin-costo-%') p
    cross join lateral generate_series(p.g * ${o.offersPerProduct}, p.g * ${o.offersPerProduct} + ${o.offersPerProduct - 1}) as n
  `);
  await db.execute(sql`vacuum (analyze) products, offers, feeds, shops, categories`);

  const total = o.products * o.offersPerProduct;
  let offerCount = 0;
  let onSiteOfferCount = 0;
  for (let n = 0; n < total; n += 1) {
    const f = n % feedCount;
    const removed = n % 10 === 1;
    const listed = !removed && n % 10 !== 0 && n % 10 !== 2 && f % 10 !== 9 && Math.floor(f / o.feedsPerShop) % 20 !== 19;
    if (!removed) offerCount += 1;
    if (listed) onSiteOfferCount += 1;
  }
  return { shops: o.shops, feeds: feedCount, offerRowCount: total, offerCount, onSiteOfferCount };
}

// Plan shape (the plan-cost tests, tests/integration/*-plan-cost.test.ts). A cost
// and a shape of a statement's plan, never a time: what the machine's speed cannot change.

/** One node of `explain (format json)`, the fields the plan-cost tests read. */
export type PlanNode = {
  'Node Type': string;
  'Parent Relationship'?: string;
  'Total Cost': number;
  Plans?: PlanNode[];
  /** Present on a scan of a named relation or subquery. */
  Alias?: string;
  /** Present only under `explain (analyze)`. */
  'Actual Loops'?: number;
};

/** The root plan node of a captured statement, planned (not run) on the worker's database. */
export async function explainPlan(query: CapturedQuery): Promise<PlanNode> {
  const plan = await getDb().$client.query(`explain (format json) ${query.text}`, query.params);
  return plan.rows[0]['QUERY PLAN'][0].Plan as PlanNode;
}

/**
 * The root plan node of a captured statement, run with `explain (analyze)`, so
 * every node carries its `Actual Loops`. It executes the statement: read-only
 * statements only.
 */
export async function explainAnalyzePlan(query: CapturedQuery): Promise<PlanNode> {
  const plan = await getDb().$client.query(`explain (analyze, format json) ${query.text}`, query.params);
  return plan.rows[0]['QUERY PLAN'][0].Plan as PlanNode;
}

/**
 * The `Actual Loops` of every scan of a subquery aliased `alias` or `<alias>_<n>`
 * (PostgreSQL numbers a repeated alias), in plan order. A loop count above 1 is a
 * set the executor rebuilt and re-filtered for every row of the loop above it.
 * Needs an analysed plan.
 */
export function subqueryScanLoops(node: PlanNode, alias: string): number[] {
  const named = node.Alias === alias || node.Alias?.startsWith(`${alias}_`) === true;
  const own = named ? [node['Actual Loops'] ?? 0] : [];
  return [...own, ...(node.Plans ?? []).flatMap((child) => subqueryScanLoops(child, alias))];
}

/**
 * The number of `Limit` nodes at or under a node whose parent relationship is
 * `SubPlan`: a correlated `order by ... limit 1` pick, which the executor runs
 * once per row of the node it hangs on. Zero when the plan has none.
 */
export function perRowLimitSubplans(node: PlanNode, insideSubplan = false): number {
  const inside = insideSubplan || node['Parent Relationship'] === 'SubPlan';
  const own = inside && node['Node Type'] === 'Limit' ? 1 : 0;
  return own + (node.Plans ?? []).reduce((sum, child) => sum + perRowLimitSubplans(child, inside), 0);
}

// Timing output (tests/timing/). A table is printed and written before any
// assertion, so a failing run still leaves its numbers.

/** The median of an odd or even count of samples (the upper middle one for an even count). */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * The header every timing table starts with:
 * `cpus=<n> integrationWorkers=<n> label=<TIMING_LABEL or local> <select version()>`.
 */
export async function timingHeader(): Promise<string> {
  // vitest.config.mts is outside tests/, and TypeScript cannot resolve a `.mts`
  // path without allowImportingTsExtensions: a computed specifier loads it.
  const config = path.resolve(process.cwd(), 'vitest.config.mts');
  const { integrationWorkers } = (await import(/* @vite-ignore */ pathToFileURL(config).href)) as {
    integrationWorkers: () => number;
  };
  const version = await getDb().execute<{ version: string }>(sql`select version() as version`);
  const label = process.env.TIMING_LABEL?.trim() || 'local';
  return `cpus=${availableParallelism()} integrationWorkers=${integrationWorkers()} label=${label} ${version.rows[0]?.version ?? 'unknown'}`;
}

/** Prints `lines` and writes them to `timing-results/<name>.md` at the repo root (git-ignored, docker-ignored). */
export function writeTimingReport(name: string, lines: string[]): void {
  const text = `${lines.join('\n')}\n`;
  const folder = path.resolve(process.cwd(), 'timing-results');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, `${name}.md`), text, 'utf8');
  console.log(`\n${text}`);
}
