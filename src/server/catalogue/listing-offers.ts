import 'server-only';

import { and, eq, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';

import { feeds, offers, shops } from '../../db/schema';
import { visibleOfferWhere } from '../visibility';
import { bestPriceFlags } from './best-price';
import type { PublicOffer } from './product-page';
import { shopSpread } from './shop-count';

// The lines of a listing card (S19.6, 05-design § Contract): every public offer of a listed product, in the
// product page's order, with the product page's best flags, shop count and saving. One correlated scalar
// subquery the category and search readers put in the select over their page of cards (after LIMIT and
// OFFSET), and one pure step over its rows. It names no visibility flag: the offer rule is visibleOfferWhere()
// alone, inside a page already narrowed by visibleProductWhere() (guardrail 1). Integer cents (guardrail 4).

/** One public offer of a listed product: the product page's PublicOffer without its date (S19.6). */
export type ListingOffer = Pick<PublicOffer, 'offerId' | 'shopName' | 'priceCents' | 'isBestPrice'>;

/** One element of the lines column as the database returns it; shopId feeds shopSpread only and is not returned. */
export type ListingOfferRow = { offerId: number; shopId: number; shopName: string; priceCents: number };

/**
 * Correlated scalar subquery: the visible offers of `productId` as a JSON array, ordered by price, then shop
 * name (the column's collation, as the product page orders), then offer id. '[]' when none. No LIMIT inside:
 * the readers place it above their own LIMIT, so it runs once per card of the page.
 */
export function listingOffersSql(productId: AnyColumn | SQL): SQL<ListingOfferRow[]> {
  const lines = new QueryBuilder()
    .select({
      lines: sql`coalesce(json_agg(json_build_object('offerId', ${offers.id}, 'shopId', ${shops.id}, 'shopName', ${shops.name}, 'priceCents', ${offers.priceCents}) order by ${offers.priceCents}, ${shops.name}, ${offers.id}), '[]'::json)`,
    })
    .from(offers)
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .where(and(eq(offers.productId, productId), visibleOfferWhere()));
  return sql<ListingOfferRow[]>`(${lines})`;
}

/**
 * The lines and the figures a card shows, from the lines only: bestPriceFlags and shopSpread, the product
 * page's two rules, never a second one. offerCount = lines.length; savingCents is null iff shopCount < 2.
 */
export function listingShops(rows: readonly ListingOfferRow[]): {
  lines: ListingOffer[];
  offerCount: number;
  shopCount: number;
  savingCents: number | null;
} {
  const flags = bestPriceFlags(rows.map((row) => row.priceCents));
  const spread = shopSpread(rows);
  return {
    lines: rows.map((row, i) => ({
      offerId: row.offerId,
      shopName: row.shopName,
      priceCents: row.priceCents,
      isBestPrice: flags[i],
    })),
    offerCount: rows.length,
    shopCount: spread.shopCount,
    savingCents: spread.savingCents,
  };
}
