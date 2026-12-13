import 'server-only';

import { and, arrayContains, eq, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';

import { getDb } from '../../db/client';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import { PER_LITRE_ORDER_SCALE } from '../category-attributes';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import type { AttributeSelection } from './category-query';
import type { AttributeFacets, FacetValue } from './filter-groups';
import { fencedFitScope, fitCountsSql, listedFitSql } from './fit-listing';
import { fitStateSql, type FitState } from './fit-state';
import type { PerLitreRangeRow } from './oil-row';

// The engine-oil attribute filter of the category page (S15.5): the predicates of
// a selection and the one facets read; and the row columns and per-litre order
// the category and search listings compose (S17.2 DL-3). With the product page
// reader, the only reader of `products.attr_*`; it reads them through non-attr
// aliases and writes nothing. Every predicate narrows inside visibleProductWhere(): no flag, no
// second visibility scope (guardrail 1). The selected values are bound
// parameters only, never logged (guardrail 5). Logs nothing: the loader's catch
// does.

/**
 * The three held attributes a result row shows, aliased to non-attr keys (D13 of
 * S15.3). Spread into the row select of the category and search listings, which
 * then name no stored column themselves; toOilRow (oil-row.ts) reads them.
 */
export const oilRowColumns = {
  viscosity: products.attrViscosity,
  volumeMl: products.attrVolumeMl,
  acea: products.attrAcea,
};

/**
 * Tipo and Homologaciones of the compare record (S19.7), aliased to non-attr keys. Only the category reader
 * spreads it (seams): search and similar products select nothing new. toOilDetail (oil-row.ts) reads them.
 */
export const compareOilColumns = {
  oilType: products.attrOilType,
  approvals: products.attrApprovals,
};

/**
 * ORDER BY terms of the per-litre sort (S17.2 § Sort), before the products.id
 * tie-break the caller appends. First the rows holding a volume (AC 33); among
 * them the exact ratio p / v as the integer quotient `div(p · K, v)`, K above
 * VOLUME_MAX_ML squared so different ratios never share a key (AC 29, 30); the
 * rows with no volume then follow the default order among themselves (A-2). The
 * key is `numeric` because p · K passes bigint; it is ordered on only, never
 * selected, stored or sent (guardrail 4). `lowestPrice` is the row's min over
 * visible offers, the price the row shows (AC 11).
 */
export function perLitreOrder(lowestPrice: SQL<number>): SQL[] {
  return [
    sql`${products.attrVolumeMl} is null`,
    perLitreKey(lowestPrice, sql`${products.attrVolumeMl}`),
    sql`case when ${products.attrVolumeMl} is null then ${lowestPrice} end`,
  ];
}

/**
 * The one text of the per-litre key: the exact ratio price / volume as the integer quotient
 * `div(p · K, v)` (S17.2 AC 29, 30). Ordered on only, never selected, stored or sent (guardrail 4).
 */
function perLitreKey(price: SQL, volume: SQL): SQL {
  return sql`div(${price}::numeric * ${PER_LITRE_ORDER_SCALE}::numeric, ${volume})`;
}

/**
 * "Mejor €/L" (S19.6 § Mejor €/L, D-4): an uncorrelated scalar subquery (an InitPlan, run once) for the
 * category reader's always-run count statement. Its products are every one the category or group lists
 * for the visitor's car (`subtree`, under visibleProductWhere(); with a car, the fits and unknown ones),
 * before any brand or attribute selection, that hold a volume. Each one's figure is its lowest visible
 * offer (visibleOfferWhere()) over its volume, the card's own figure. Grouped by the product's own
 * filter set, each group gives the [price, volume] pair of the lowest and the highest exact ratio, as
 * JSON; null when no product holds a volume. No filter set is compared here: oil-row.ts
 * perLitreRangeFigures keeps the rows hasEngineOilFilters passes (S18.4).
 */
export function perLitreRangeSql(subtree: SQL, vehicleId: number | null): SQL<PerLitreRangeRow[] | null> {
  const scopeWhere = and(visibleProductWhere(), subtree);
  const scope = vehicleId === null ? null : fencedFitScope(vehicleId, scopeWhere);
  const base = new QueryBuilder()
    .select({
      filterSet: sql`${categories.filterSet}`.as('filter_set'),
      price: sql`min(${offers.priceCents})`.as('price'),
      volume: sql`${products.attrVolumeMl}`.as('volume'),
    })
    .from(offers)
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .innerJoin(products, eq(offers.productId, products.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .$dynamic();
  const perProduct = (scope === null ? base : base.innerJoin(scope, eq(scope.id, products.id)))
    .where(
      and(
        scopeWhere,
        visibleOfferWhere(),
        isNotNull(products.attrVolumeMl),
        scope === null ? undefined : listedFitSql(scope.fit),
      ),
    )
    .groupBy(products.id, categories.filterSet);
  const key = perLitreKey(sql`per_product.price`, sql`per_product.volume`);
  const pair = sql`json_build_array(per_product.price, per_product.volume)`;
  return sql<PerLitreRangeRow[] | null>`(select json_agg(json_build_object('filterSet', ranges.filter_set, 'lowest', ranges.lowest, 'highest', ranges.highest)) from (select per_product.filter_set, (json_agg(${pair} order by ${key} asc)) -> 0 as lowest, (json_agg(${pair} order by ${key} desc)) -> 0 as highest from (${perProduct}) as per_product group by per_product.filter_set) as ranges)`;
}

/** One predicate per group, undefined for a group with no selection. */
export type AttributeGroupPredicates = {
  viscosity: SQL | undefined;
  volume: SQL | undefined;
  acea: SQL | undefined;
};

/**
 * The predicate of each group's selection over `products`: viscosity equal,
 * volume equal (an exact written value, never a range, D-9), ACEA set holding
 * the token.
 */
export function attributeGroupPredicates(selection: AttributeSelection): AttributeGroupPredicates {
  return {
    viscosity:
      selection.viscosity === null ? undefined : eq(products.attrViscosity, selection.viscosity),
    volume:
      selection.volumeMl === null ? undefined : eq(products.attrVolumeMl, selection.volumeMl),
    acea: selection.acea === null ? undefined : arrayContains(products.attrAcea, [selection.acea]),
  };
}

/** Every group's selection ANDed; undefined when nothing is selected. */
export function attributeSelectionWhere(selection: AttributeSelection): SQL | undefined {
  const predicates = attributeGroupPredicates(selection);
  return and(predicates.viscosity, predicates.volume, predicates.acea);
}

export type AttributeFacetsRead = {
  facets: AttributeFacets;
  /** The listed set under every selection: L0 narrowed by all three groups. */
  productCount: number;
  /** With a car, the fit counts of the scope narrowed by brand and selection (D-10); else null. */
  fit: { fitsCount: number; unknownCount: number; leftOutCount: number } | null;
  /**
   * The listed set's products holding no volume, across all pages: L0 under all
   * three selections (with a car, fits + unknown). Integer >= 0 (S17.2 DL-9, D-31).
   */
  withoutVolumeCount: number;
};

type FacetRow = [string | number, number];

function facetValues<T extends string | number>(rows: FacetRow[] | null): FacetValue<T>[] {
  return (rows ?? []).map(([value, count]) => ({ value: value as T, count }));
}

/**
 * The facets of the listing of a category with the engine-oil filter set (S18.4) in one statement (05-design § Reads
 * and cost, D-6). One CTE holds the scope (visible products of the subtree,
 * narrowed by the brand), the three attributes, whether each group's selection
 * holds and, with a car, the fit state; L0 is its listed rows. The single-row
 * select reads per group the values of L0 with their counts under the other two
 * selections, the left-out count over L0, and the narrowed count (with a car,
 * the fit counts under all three selections) with its no-volume part, the per-litre
 * sort note's count (S17.2). `pricedWhere` is the price range's condition
 * (pricedProductWhere, S17.7), undefined with no range: it narrows the scope, so the
 * chips, the left-out count and the note follow the range.
 */
export async function readAttributeFacets(
  subtree: SQL,
  brandWhere: SQL | undefined,
  selection: AttributeSelection,
  vehicleId: number | null,
  pricedWhere: SQL | undefined,
): Promise<AttributeFacetsRead> {
  const db = getDb();
  const predicates = attributeGroupPredicates(selection);
  const holds = (predicate: SQL | undefined) => sql<boolean>`${predicate ?? sql`true`}`;
  const scope = db.$with('facet_scope').as(
    db
      .select({
        id: products.id,
        // Aliased to non-attr keys: only the importer may write an attr key (D13).
        viscosity: products.attrViscosity,
        volumeMl: products.attrVolumeMl,
        acea: products.attrAcea,
        holdsViscosity: holds(predicates.viscosity).as('holds_viscosity'),
        holdsVolume: holds(predicates.volume).as('holds_volume'),
        holdsAcea: holds(predicates.acea).as('holds_acea'),
        // No car: a null column, never read (`listed` and the fit counts are unused then).
        fit: (vehicleId === null ? sql<FitState>`null::text` : fitStateSql(vehicleId)).as('fit'),
      })
      .from(products)
      .where(and(visibleProductWhere(), subtree, brandWhere, pricedWhere)),
  );

  // L0: with a car, only the rows the car lists (A-1).
  const listed: SQL | undefined = vehicleId === null ? undefined : listedFitSql(scope.fit);
  const inL0 = (condition: SQL) => and(listed, condition) ?? condition;

  const valueCounts = (value: SQL, others: SQL, from: SQL) =>
    sql<FacetRow[] | null>`(select json_agg(json_build_array(g.value, g.count)) from (select ${value} as value, count(*) filter (where ${others})::int as count from ${from} where ${inL0(isNotNull(value))} group by 1) as g)`;

  const viscosity = sql`${scope.viscosity}`;
  const volume = sql`${scope.volumeMl}`;
  const token = sql`facet_acea.token`;
  const leftOutWhere = or(
    selection.viscosity === null ? undefined : isNull(scope.viscosity),
    selection.volumeMl === null ? undefined : isNull(scope.volumeMl),
    selection.acea === null ? undefined : isNull(scope.acea),
  );

  const fitCounts = fitCountsSql(scope.fit);
  const [row] = await db
    .with(scope)
    .select({
      viscosity: valueCounts(
        viscosity,
        sql`${scope.holdsVolume} and ${scope.holdsAcea}`,
        sql`${scope}`,
      ),
      volume: valueCounts(
        volume,
        sql`${scope.holdsViscosity} and ${scope.holdsAcea}`,
        sql`${scope}`,
      ),
      // An ACEA product counts once under each token it holds (AC 33).
      acea: valueCounts(
        token,
        sql`${scope.holdsViscosity} and ${scope.holdsVolume}`,
        sql`${scope} cross join lateral unnest(${scope.acea}) as facet_acea(token)`,
      ),
      filterLeftOutCount:
        leftOutWhere === undefined
          ? sql<number>`0`
          : sql<number>`(select count(*)::int from ${scope} where ${inL0(leftOutWhere)})`,
      narrowedCount: sql<number>`count(*)::int`,
      withoutVolumeCount: sql<number>`count(*) filter (where ${inL0(isNull(scope.volumeMl))})::int`,
      fitsCount: fitCounts.fitsCount,
      unknownCount: fitCounts.unknownCount,
      carLeftOutCount: fitCounts.leftOutCount,
    })
    .from(scope)
    .where(sql`${scope.holdsViscosity} and ${scope.holdsVolume} and ${scope.holdsAcea}`);

  const facets: AttributeFacets = {
    viscosity: facetValues<string>(row?.viscosity ?? null),
    volume: facetValues<number>(row?.volume ?? null),
    acea: facetValues<string>(row?.acea ?? null),
    leftOutCount: row?.filterLeftOutCount ?? 0,
  };
  const withoutVolumeCount = row?.withoutVolumeCount ?? 0;
  if (vehicleId === null) {
    return { facets, productCount: row?.narrowedCount ?? 0, fit: null, withoutVolumeCount };
  }
  const fit = {
    fitsCount: row?.fitsCount ?? 0,
    unknownCount: row?.unknownCount ?? 0,
    leftOutCount: row?.carLeftOutCount ?? 0,
  };
  return { facets, productCount: fit.fitsCount + fit.unknownCount, fit, withoutVolumeCount };
}
