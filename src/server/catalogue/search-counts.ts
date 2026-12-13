import 'server-only';

import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';

import { getDb } from '../../db/client';
import { feeds, offers, products, shops } from '../../db/schema';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { fencedFitScope, fitCountsSql } from './fit-listing';
import { fitStateSql } from './fit-state';
import type { SearchBrandRow, SearchChosenShop, SearchListRead, SearchTally } from './search-choice';
import type { TermMatch } from './search-page';
import type { ShopStripRow } from './shop-strip';

// The two count statements of a search (S17.8, 07-design § Reads): L, which decides validity, the
// count and the 404, and F, the numbers of the chips. Both read under the two visibility builders
// and nothing else (guardrail 1): this file names no flag. The term, the brand, the shops and the
// vehicle are bound parameters. Nothing is caught or logged here: the loader's one catch does it,
// because a database error's message holds the term (guardrail 5).

/**
 * The head of both count statements, two materialised sets: `hit(id)`, the ids the term matches, and
 * `m(id, brand, label, fit, exact)`, the public products among them, `fit` null without a car. Each is
 * built once per statement whatever the planner estimates: with statistics saying one row it looped the
 * fit scope and the text match inside it over every product (CR-1: 7 s on 40 products). `m` being
 * materialised also keeps the fit state to one evaluation per product (#521).
 */
function matchedSets({ ids, exact }: TermMatch, vehicleId: number | null): SQL {
  const body = new QueryBuilder()
    .select({
      id: products.id,
      brand: products.brandNormalised,
      label: products.brand,
      fit: (vehicleId === null ? sql`null::text` : fitStateSql(vehicleId)).as('fit'),
      exact: (vehicleId === null ? sql`false` : sql`${exact}`).as('exact'),
    })
    .from(products)
    .where(and(visibleProductWhere(), sql`${products.id} in (select hit.id from hit)`));
  return sql`hit(id) as materialized (${ids}), m(id, brand, label, fit, exact) as materialized (${body})`;
}

/** Over `m`: the page lists the product (every match without a car; with one, not a no-fit reached by text only). */
const LISTED = sql`(m.fit is distinct from 'no-fit' or m.exact)`;

/** A tally of the rows of `m` that meet `condition`, as one JSON column. */
function tallyJson(condition: SQL): SQL {
  const count = (which: SQL) => sql`count(*) filter (where ${condition} and ${which})`;
  return sql`json_build_object(
    'listed', ${count(LISTED)},
    'fitsCount', ${count(sql`m.fit = 'fits'`)},
    'unknownCount', ${count(sql`m.fit = 'unknown'`)},
    'leftOutCount', ${count(sql`m.fit = 'no-fit' and not m.exact`)},
    'exactNoFitCount', ${count(sql`m.fit = 'no-fit' and m.exact`)})`;
}

/**
 * Statement L. With neither a brand nor a shop requested it is the plain count of the term (with a
 * car, its four fit counts), as one row. Otherwise one row per stored brand value, with the tally of
 * its matches and of the ones a chosen shop sells, and the requested shops that are a choice: those
 * with a public offer on a listed product of the term, before any filter (AC 21, D-30). `brand` is
 * resolved from the rows by resolveSearchChoice, so the slug rule is never rewritten in SQL.
 */
export async function readSearchList(
  term: TermMatch,
  vehicleId: number | null,
  brand: string | null,
  shopSlugs: readonly string[],
): Promise<SearchListRead> {
  if (brand === null && shopSlugs.length === 0) {
    const whole = await readPlainTally(term, vehicleId);
    return { rows: [{ brandNormalised: null, whole, picked: whole }], shops: [] };
  }

  const withShops = shopSlugs.length > 0;
  const shopParts = withShops
    ? sql`, sold(product_id, shop_id) as (
        select distinct ${offers.productId}, ${shops.id}
        from ${offers}
        inner join ${feeds} on ${feeds.id} = ${offers.feedId}
        inner join ${shops} on ${shops.id} = ${feeds.shopId}
        inner join m on m.id = ${offers.productId}
        where ${visibleOfferWhere()} and ${inArray(shops.slug, [...shopSlugs])}
      ), chosen(id) as (
        select distinct sold.shop_id from sold inner join m on m.id = sold.product_id where ${LISTED}
      ), picked(id) as (
        select distinct sold.product_id from sold inner join chosen on chosen.id = sold.shop_id
      )`
    : sql``;
  const result = await getDb().execute<{
    brand: string | null;
    whole: SearchTally;
    picked: SearchTally;
    shops: SearchChosenShop[] | null;
  }>(sql`
    with ${matchedSets(term, vehicleId)}${shopParts}
    select m.brand as brand,
      ${tallyJson(sql`true`)} as whole,
      ${tallyJson(withShops ? sql`picked.id is not null` : sql`true`)} as picked,
      ${
        withShops
          ? sql`(select json_agg(json_build_object('id', ${shops.id}, 'slug', ${shops.slug}, 'name', ${shops.name}) order by ${shops.slug})
              from ${shops} where ${shops.id} in (select chosen.id from chosen))`
          : sql`null::json`
      } as shops
    from m${withShops ? sql` left join picked on picked.id = m.id` : sql``}
    group by m.brand
  `);
  return {
    rows: result.rows.map((row) => ({ brandNormalised: row.brand, whole: row.whole, picked: row.picked })),
    // The same uncorrelated value on every row.
    shops: result.rows[0]?.shops ?? [],
  };
}

/** The count of a term with nothing chosen: the statements of before S17.8, their text unchanged. */
async function readPlainTally({ match, exact }: TermMatch, vehicleId: number | null): Promise<SearchTally> {
  const db = getDb();
  if (vehicleId === null) {
    const [counted] = await db
      .select({ productCount: sql<number>`count(*)::int` })
      .from(products)
      .where(and(visibleProductWhere(), match));
    return { listed: counted?.productCount ?? 0, fitsCount: 0, unknownCount: 0, leftOutCount: 0, exactNoFitCount: 0 };
  }
  // Fenced: `fit` is read by four count filters, each a copy of the fit probes if
  // the scope were pulled up (#521).
  const scope = fencedFitScope(vehicleId, and(visibleProductWhere(), match));
  const [counted] = await db
    .select(fitCountsSql(scope.fit, exact))
    .from(products)
    .innerJoin(scope, eq(scope.id, products.id));
  const fit = {
    fitsCount: counted?.fitsCount ?? 0,
    unknownCount: counted?.unknownCount ?? 0,
    leftOutCount: counted?.leftOutCount ?? 0,
    exactNoFitCount: counted?.exactNoFitCount ?? 0,
  };
  return { listed: fit.fitsCount + fit.unknownCount + fit.exactNoFitCount, ...fit };
}

/** The chips' numbers, over all results of the term and never the page (AC 17). Both lists are unordered. */
export type SearchFacets = { brands: SearchBrandRow[]; shops: ShopStripRow[] };

/**
 * Statement F, over the listed products only (AC 18). `brands`: one row per stored brand value, none
 * for the brandless (AC 14). `shops`: the products each shop sells, counted once however many offers
 * it has, of the validated brand when `brandValues` holds one (AC 16). Neither follows the shop choice.
 */
export async function readSearchFacets(
  term: TermMatch,
  vehicleId: number | null,
  brandValues: readonly string[] | null,
): Promise<SearchFacets> {
  const ofBrand = brandValues === null ? sql`` : sql` and m.brand in ${[...brandValues]}`;
  const result = await getDb().execute<{ brands: SearchBrandRow[] | null; shops: ShopStripRow[] | null }>(sql`
    with ${matchedSets(term, vehicleId)},
    brand_counts(normalised, label, sold) as (
      select m.brand, mode() within group (order by m.label), count(*)
      from m where ${LISTED} and m.brand is not null group by m.brand
    ),
    product_shop(product_id, shop_id) as (
      select distinct ${offers.productId}, ${shops.id}
      from ${offers}
      inner join ${feeds} on ${feeds.id} = ${offers.feedId}
      inner join ${shops} on ${shops.id} = ${feeds.shopId}
      inner join m on m.id = ${offers.productId}
      where ${visibleOfferWhere()} and ${LISTED}${ofBrand}
    ),
    shop_counts(id, sold) as (select product_shop.shop_id, count(*) from product_shop group by product_shop.shop_id)
    select
      (select json_agg(json_build_object('normalised', brand_counts.normalised, 'label', brand_counts.label, 'productCount', brand_counts.sold)
          order by brand_counts.normalised) from brand_counts) as brands,
      (select json_agg(json_build_object('slug', ${shops.slug}, 'name', ${shops.name}, 'productCount', shop_counts.sold, 'cheapestCount', 0))
        from shop_counts inner join ${shops} on ${shops.id} = shop_counts.id) as shops
  `);
  const row = result.rows[0];
  return { brands: row?.brands ?? [], shops: row?.shops ?? [] };
}
