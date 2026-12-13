import 'server-only';

import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';

import { getDb } from '../../db/client';
import { feeds, offers, products, shops } from '../../db/schema';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { inPriceRange, priceBoundsSql } from './category-price';
import { fencedFitScope } from './fit-listing';
import type { ListCounts } from './listing-state';
import type { PriceRange } from './price-range';
import type { ShopChosenRow, ShopStripRow } from './shop-strip';

// The category page's shop read (S19.12, 05-design § Statement plan, statement S): the only reader of
// offers by shop for the category page. One statement, under the two visibility builders and nothing
// else (guardrail 1): it names no flag. It turns the chosen slugs into the shops they validly name and
// keeps their ids inside the reader: what leaves the loader is slugs, names and counts. The slugs are bound
// parameters; nothing is logged here (the loader's catch logs the code only, guardrail 5).

export type CategoryShopsRead = {
  /**
   * The public shops of the list L (listed products only), each with its two counts. Unordered. With a range
   * (S17.7 AC 21, 22) a shop counts the products whose lowest price at that shop is inside it, and is absent at
   * 0; it is cheapest among the products whose lowest price over all shops is inside it.
   */
  strip: ShopStripRow[];
  /** The chosen slugs that name a public shop of the subtree (AC 3), before any product filter. */
  chosen: ShopChosenRow[];
  /**
   * The internal ids of `chosen`, for the card statement's filter and listingShops' partition inside the
   * reader (S19.12 order B). Never returned by the loader: the page knows shops by slug only.
   */
  chosenIds: number[];
  /**
   * Null when no chosen shop is valid. Else the shown list: L's products with a public offer of a chosen
   * shop, with a range those whose lowest price among the chosen shops is inside it. `productCount` counts
   * the listed ones (with a car, fits + unknown); `fit` is null without a car.
   */
  shown: ListCounts | null;
  /**
   * Null with no range. Else L before the shop filter: `base` whatever the price, `unshopped` inside the range
   * at each product's lowest price over all public shops.
   */
  ranged: { base: ListCounts; unshopped: ListCounts } | null;
  /** The lowest and the highest of the subtree's lowest public prices, one per product, whatever narrows L; null with none. */
  bounds: { minCents: number; maxCents: number } | null;
};

type CountsRow = { count: number; fits: number; unknown: number; leftOut: number };

type ShopsRow = {
  strip: ShopStripRow[] | null;
  chosen: (ShopChosenRow & { id: number })[] | null;
  shown: CountsRow | null;
  bounds: [number, number] | [null, null];
  base?: CountsRow;
  unshopped?: CountsRow;
};

/**
 * Statement S. `subtree` is the category's subtree condition over `products`; `listWhere` narrows the
 * list L further (the brand and the attribute selection), and with a car L holds the fit state of each
 * product (no-fit ones included, for the shown left-out count; the strip counts the listed ones only).
 *
 * The cheapest count is bestPriceFlags per product: a shop is cheapest for a product when its lowest
 * offer equals the product's lowest public offer, the product has a higher one too, and at least two
 * shops sell it (shop_count, one row per product and shop in shop_product_shop; owner ruling D-4 of #601).
 * A tie gives the product to every tied shop; one price, all-equal prices or one shop give it to none. The
 * counts run over the list before any shop filter, so a filter never moves a win. No LIMIT inside, so no
 * per-row subplan.
 *
 * The price range (S17.7) narrows the counts, never the flags: `shop_low`, `lo`, `hi` and `shop_count` are read
 * over every public offer, and the range is tested beside them. With no range the statement is the one without
 * it plus the hint's column, which costs a scan of its own only when a brand or a selection narrows L.
 */
export async function readCategoryShops(
  subtree: SQL,
  listWhere: SQL | undefined,
  vehicleId: number | null,
  slugs: readonly string[],
  range: PriceRange | null,
): Promise<CategoryShopsRead> {
  const scopeWhere = and(visibleProductWhere(), subtree, listWhere);
  let list: SQL;
  if (vehicleId === null) {
    list = sql`${new QueryBuilder()
      .select({ id: products.id, fit: sql<string | null>`null::text`.as('fit') })
      .from(products)
      .where(scopeWhere)}`;
  } else {
    const scope = fencedFitScope(vehicleId, scopeWhere);
    list = sql`${new QueryBuilder().select({ id: scope.id, fit: scope.fit }).from(scope)}`;
  }

  const productShop = sql`select ${offers.productId} as product_id, ${feeds.shopId} as shop_id, min(${offers.priceCents}) as shop_low, max(${offers.priceCents}) as shop_high
    from ${offers}
    inner join ${feeds} on ${feeds.id} = ${offers.feedId}
    inner join ${shops} on ${shops.id} = ${feeds.shopId}
    inner join shop_list on shop_list.id = ${offers.productId}
    where ${visibleOfferWhere()}
    group by 1, 2`;

  const withChosen = slugs.length > 0;
  // A chosen shop is valid when it has a public offer on a public product of the subtree, whatever the
  // product filters (AC 3). `shops` inside visibleOfferWhere() is the outer row.
  const chosen = withChosen
    ? sql`, shop_chosen as (
        select ${shops.id} as id, ${shops.slug} as slug, ${shops.name} as name from ${shops}
        where ${inArray(shops.slug, [...slugs])} and exists (
          select 1 from ${offers}
          inner join ${feeds} on ${feeds.id} = ${offers.feedId}
          inner join ${products} on ${products.id} = ${offers.productId}
          where ${eq(feeds.shopId, shops.id)} and ${visibleOfferWhere()} and ${visibleProductWhere()} and ${subtree}
        )
      )`
    : sql``;

  const listed = sql`shop_list.fit is distinct from 'no-fit'`;
  const counts = sql`json_build_object(
          'count', count(*) filter (where ${listed}),
          'fits', count(*) filter (where shop_list.fit = 'fits'),
          'unknown', count(*) filter (where shop_list.fit = 'unknown'),
          'leftOut', count(*) filter (where shop_list.fit = 'no-fit'))`;
  const shown = !withChosen
    ? sql`null::json`
    : range === null
      ? sql`(select ${counts}
        from shop_list
        where exists (
          select 1 from shop_product_shop
          inner join shop_chosen on shop_chosen.id = shop_product_shop.shop_id
          where shop_product_shop.product_id = shop_list.id))`
      : sql`(select ${counts}
        from shop_list
        inner join (
          select shop_product_shop.product_id, min(shop_product_shop.shop_low) as low from shop_product_shop
          inner join shop_chosen on shop_chosen.id = shop_product_shop.shop_id
          group by shop_product_shop.product_id
        ) as chosen_price on chosen_price.product_id = shop_list.id
        where ${inPriceRange(sql`chosen_price.low`, range)})`;
  const rangedCounts =
    range === null
      ? sql``
      : sql`,
      (select ${counts} from shop_list) as base,
      (select ${counts} from shop_list
        inner join shop_product_range on shop_product_range.product_id = shop_list.id
        where ${inPriceRange(sql`shop_product_range.lo`, range)}) as unshopped`;
  // L is the whole subtree when nothing narrows it, and its per-product prices are then already here.
  const bounds =
    listWhere === undefined
      ? sql`(select json_build_array(min(shop_product_range.lo), max(shop_product_range.lo)) from shop_product_range)`
      : priceBoundsSql(subtree);

  // A shop's number tests that shop's own lowest price, a win the product's over all shops.
  const soldInRange = range === null ? undefined : inPriceRange(sql`shop_product_shop.shop_low`, range);
  const sold = soldInRange === undefined ? sql`count(*)` : sql`count(*) filter (where ${soldInRange})`;
  const winInRange = range === null ? sql`` : sql` and ${inPriceRange(sql`shop_product_range.lo`, range)}`;
  const soldAny = soldInRange === undefined ? sql`` : sql` having ${sold} > 0`;

  const result = await getDb().execute<ShopsRow>(sql`
    with shop_list as (${list}),
    shop_product_shop as (${productShop}),
    shop_product_range as (
      select product_id, min(shop_low) as lo, max(shop_high) as hi, count(*) as shop_count from shop_product_shop group by product_id
    )${chosen}
    select
      (select json_agg(json_build_object('slug', ${shops.slug}, 'name', ${shops.name}, 'productCount', counted.sold, 'cheapestCount', counted.cheapest))
        from (
          select shop_product_shop.shop_id,
            ${sold}::int as sold,
            count(*) filter (where shop_product_shop.shop_low = shop_product_range.lo and shop_product_range.hi > shop_product_range.lo and shop_product_range.shop_count > 1${winInRange})::int as cheapest
          from shop_product_shop
          inner join shop_product_range on shop_product_range.product_id = shop_product_shop.product_id
          inner join shop_list on shop_list.id = shop_product_shop.product_id
          where ${listed}
          group by shop_product_shop.shop_id${soldAny}
        ) as counted
        inner join ${shops} on ${shops.id} = counted.shop_id) as strip,
      ${withChosen ? sql`(select json_agg(json_build_object('id', shop_chosen.id, 'slug', shop_chosen.slug, 'name', shop_chosen.name)) from shop_chosen)` : sql`null::json`} as chosen,
      ${shown} as shown,
      ${bounds} as bounds${rangedCounts}
  `);

  const row = result.rows[0];
  const chosenRows = row?.chosen ?? [];
  const shownRow = row?.shown ?? null;
  const listOf = (read: CountsRow | undefined): ListCounts => ({
    productCount: read?.count ?? 0,
    fit:
      vehicleId === null
        ? null
        : { fitsCount: read?.fits ?? 0, unknownCount: read?.unknown ?? 0, leftOutCount: read?.leftOut ?? 0 },
  });
  const [minCents, maxCents] = row?.bounds ?? [null, null];
  return {
    strip: row?.strip ?? [],
    chosen: chosenRows.map(({ slug, name }) => ({ slug, name })),
    chosenIds: chosenRows.map(({ id }) => id),
    shown: chosenRows.length === 0 || shownRow === null ? null : listOf(shownRow),
    ranged: range === null ? null : { base: listOf(row?.base), unshopped: listOf(row?.unshopped) },
    bounds: minCents === null || maxCents === null ? null : { minCents, maxCents },
  };
}
