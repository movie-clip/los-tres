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
 * The product's lowest public offer whatever the shop filter (S19.7 AC 38, 50): the first shown line at the
 * lowest price when one exists, else the first line at it (hidden by the filter). With `chosen` null, rows[0].
 * Null for no rows. The rows are listingOffersSql's, in its order; nothing is read beyond them (guardrail 1).
 */
export function lowestPublicOffer(
  rows: readonly ListingOfferRow[],
  chosen: ReadonlySet<number> | null,
): { offerId: number; shopName: string } | null {
  if (rows.length === 0) return null;
  const lowest = Math.min(...rows.map((row) => row.priceCents));
  const atLowest = rows.filter((row) => row.priceCents === lowest);
  const found = atLowest.find((row) => chosen === null || chosen.has(row.shopId)) ?? atLowest[0];
  return { offerId: found.offerId, shopName: found.shopName };
}

/** The card's lines and figures (listingShops). */
export type ListingShops = {
  /** The shown lines: every public offer with no chosen set, else the chosen shops' offers only, in order. */
  lines: ListingOffer[];
  /** All public offers of the product, shown or hidden. */
  offerCount: number;
  /** All public shops of the product, shown or hidden (the header's "N tiendas", S19.12 AC 28). */
  shopCount: number;
  /** shopSpread over the shown lines: null iff fewer than two shops are shown. */
  savingCents: number | null;
  /** Distinct shops among the hidden lines; 0 when nothing is hidden. */
  hiddenShopCount: number;
  /**
   * Non-null iff some line is best and no shown line is: the first hidden line (in the lines' order) at the
   * product's lowest public price (S19.12 AC 32).
   */
  cheapestHidden: { shopName: string; priceCents: number } | null;
  /** Every public offer of the product has one price (true for one offer). */
  samePrice: boolean;
};

/**
 * The lines and the figures a card shows, from the lines only: bestPriceFlags and shopSpread, the product
 * page's two rules, never a second one. The best flags are decided over every row first, then the rows are
 * split into shown and hidden by `chosen`, the reader's validated shop ids (S19.12 D6): a filter never moves
 * a flag. With `chosen` null nothing is hidden and the result is the unfiltered card.
 */
export function listingShops(rows: readonly ListingOfferRow[], chosen: ReadonlySet<number> | null = null): ListingShops {
  const flags = bestPriceFlags(rows.map((row) => row.priceCents));
  const all = shopSpread(rows);
  const flagged = rows.map((row, i) => ({ row, isBestPrice: flags[i] }));
  const isShown = (row: ListingOfferRow) => chosen === null || chosen.has(row.shopId);
  const shown = flagged.filter(({ row }) => isShown(row));
  const hidden = flagged.filter(({ row }) => !isShown(row));
  const lowest = rows.length === 0 ? null : Math.min(...rows.map((row) => row.priceCents));
  const bestHidden = flags.some(Boolean) && !shown.some((line) => line.isBestPrice)
    ? hidden.find(({ row }) => row.priceCents === lowest)
    : undefined;
  return {
    lines: shown.map(({ row, isBestPrice }) => ({
      offerId: row.offerId,
      shopName: row.shopName,
      priceCents: row.priceCents,
      isBestPrice,
    })),
    offerCount: rows.length,
    shopCount: all.shopCount,
    savingCents: shopSpread(shown.map(({ row }) => row)).savingCents,
    hiddenShopCount: new Set(hidden.map(({ row }) => row.shopId)).size,
    cheapestHidden: bestHidden === undefined ? null : { shopName: bestHidden.row.shopName, priceCents: bestHidden.row.priceCents },
    samePrice: rows.every((row) => row.priceCents === rows[0].priceCents),
  };
}
