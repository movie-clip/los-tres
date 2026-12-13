import 'server-only';

import { and, inArray, sql, type SQL } from 'drizzle-orm';

import { feeds, offers, products, shops } from '../../db/schema';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import type { PriceRange } from './price-range';

// The SQL of the category page's price range (S17.7): the only place a range is compared with a price.
// Every price is the lowest of a product's public offers, under the two visibility builders and nothing
// else (guardrail 1): it names no flag. Cents are bound as integers (guardrail 4) and nothing is logged:
// the loader's catch logs the code only (guardrail 5).

/** `price` (integer cents) is inside the range, both ends included. A null price is not. */
export function inPriceRange(price: SQL, { fromCents, toCents }: PriceRange): SQL {
  return (
    and(
      fromCents === null ? undefined : sql`${price} >= ${fromCents}::int`,
      toCents === null ? undefined : sql`${price} <= ${toCents}::int`,
    ) ?? sql`true`
  );
}

/** The visible offers of the products `productWhere` takes, each with its feed, shop and product. */
function visibleOffersOf(productWhere: SQL | undefined): SQL {
  return sql`from ${offers}
    inner join ${feeds} on ${feeds.id} = ${offers.feedId}
    inner join ${shops} on ${shops.id} = ${feeds.shopId}
    inner join ${products} on ${products.id} = ${offers.productId}
    where ${and(visibleOfferWhere(), productWhere)}`;
}

/**
 * The product is in the list the chips count (D-35): its lowest price over all public shops is inside the
 * range or, when one of `slugs` names a shop with a public offer in the subtree, its lowest price among
 * those shops is, and a product they do not sell is out. Which slugs are valid is decided in the same scan
 * (`any_chosen`), so the brand read does not wait for statement S to validate them; the rule is S's own
 * (S19.12 AC 3). One uncorrelated set, scanned once. It narrows a statement whose own scope holds
 * visibleProductWhere(): with no slug the set does not repeat that condition (it cost two statements some
 * 20 ms each on 30,000 offers); with slugs it must, because a hidden product makes no shop valid.
 */
export function pricedProductWhere(subtree: SQL, range: PriceRange, slugs: readonly string[]): SQL {
  const low = sql`min(${offers.priceCents})`;
  if (slugs.length === 0) {
    return sql`${products.id} in (select ${offers.productId} ${visibleOffersOf(subtree)} group by ${offers.productId} having ${inPriceRange(low, range)})`;
  }
  const isChosen = inArray(shops.slug, [...slugs]);
  return sql`${products.id} in (select priced.product_id from (
      select ${offers.productId} as product_id, ${low} as low,
        ${low} filter (where ${isChosen}) as chosen_low,
        bool_or(bool_or(${isChosen})) over () as any_chosen
      ${visibleOffersOf(and(visibleProductWhere(), subtree))}
      group by ${offers.productId}
    ) as priced
    where ${inPriceRange(sql`case when priced.any_chosen then priced.chosen_low else priced.low end`, range)})`;
}

/** Scalar subquery `[lowest, highest]` of the subtree's lowest public prices, one per product; nulls with none. */
export function priceBoundsSql(subtree: SQL): SQL {
  return sql`(select json_build_array(min(per_product.low), max(per_product.low)) from (
      select min(${offers.priceCents}) as low ${visibleOffersOf(and(visibleProductWhere(), subtree))} group by ${offers.productId}
    ) as per_product)`;
}
