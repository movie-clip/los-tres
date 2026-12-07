import 'server-only';

import { eq, sql, type SQL } from 'drizzle-orm';

import { getDb } from '../../db/client';
import { feeds, offers, products, shops } from '../../db/schema';
import { offerOnSiteWhere } from '../visibility';

// The one definition of "a number of shops" (S17.4, 06-design § Shops count
// shared with S17.3): distinct shops.id over the offers the site shows now,
// never a count of offers. S17.3 extends it to one product: the SQL text of the
// count for a reader over offers ⋈ feeds ⋈ shops, and the pure spread over the
// rows the product read already holds.

/**
 * count(distinct shops.id)::int, for a query over offers ⋈ feeds ⋈ shops under
 * the visibility builders. The one SQL text of a distinct-shop count (S17.3 DL-3).
 */
export function distinctShopCountSql(): SQL<number> {
  return sql<number>`count(distinct ${shops.id})::int`;
}

/**
 * shops.name of the lowest-priced row of the group; a tie by shops.name, then
 * offers.id, the order the product page lists its offers in (S19.4 D-9, AC 9).
 * For a grouped query over offers ⋈ feeds ⋈ shops under the visibility
 * builders, so the group's rows are the visible offers and the name is never null.
 */
export function lowestPriceShopNameSql(): SQL<string> {
  return sql<string>`(array_agg(${shops.name} order by ${offers.priceCents}, ${shops.name}, ${offers.id}))[1]`;
}

/**
 * Distinct shops with at least one offer on the site now (D-2), across the whole
 * catalogue, whatever car is selected (D-7). Counts shops.id, never offers.
 * Visibility is offerOnSiteWhere() only, never restated here (guardrail 1).
 * One round trip, no cache, no try/catch: a failure reaches the caller.
 */
export async function countPublicShops(): Promise<number> {
  const rows = await getDb()
    .select({ count: distinctShopCountSql() })
    .from(offers)
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .innerJoin(products, eq(offers.productId, products.id))
    .where(offerOnSiteWhere());
  return Number(rows[0]?.count ?? 0);
}

/** One visible offer as the product read holds it: the shop it is from and its price. */
export type ShopPrice = { shopId: number; priceCents: number };

export type ShopSpread = {
  /** Distinct shopId over `offers`. Integer >= 1 for a non-empty input, <= offers.length. 0 for []. */
  shopCount: number;
  /**
   * The highest shop price minus the lowest shop price, where a shop's price is the
   * lowest priceCents among its offers (D-6). Integer cents, >= 0.
   * Null exactly when shopCount < 2. 0 when every shop's price is equal.
   */
  savingCents: number | null;
};

/**
 * The shop count and the saving of one product (S17.3 D-2, D-6). Pure integer
 * arithmetic: the lowest price per shop, then the dearest shop minus the
 * cheapest; no float, no division, no rounding, never stored (guardrail 4).
 * The caller passes only offers read under visibleProductWhere() and
 * visibleOfferWhere(), the offer list's own rows, so nothing the list does not
 * show is counted (AC 12, 13).
 */
export function shopSpread(offers: readonly ShopPrice[]): ShopSpread {
  const shopPrices = new Map<number, number>();
  for (const { shopId, priceCents } of offers) {
    const held = shopPrices.get(shopId);
    if (held === undefined || priceCents < held) shopPrices.set(shopId, priceCents);
  }
  const shopCount = shopPrices.size;
  if (shopCount < 2) return { shopCount, savingCents: null };
  const prices = [...shopPrices.values()];
  return { shopCount, savingCents: Math.max(...prices) - Math.min(...prices) };
}
