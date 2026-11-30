import 'server-only';

import { eq, sql } from 'drizzle-orm';

import { getDb } from '../../db/client';
import { feeds, offers, products, shops } from '../../db/schema';
import { offerOnSiteWhere } from '../visibility';

// The one definition of "a number of shops" (S17.4, 06-design § Shops count
// shared with S17.3): distinct shops.id over the offers the site shows now,
// never a count of offers. A later product-scoped count extends this module.

/**
 * Distinct shops with at least one offer on the site now (D-2), across the whole
 * catalogue, whatever car is selected (D-7). Counts shops.id, never offers.
 * Visibility is offerOnSiteWhere() only, never restated here (guardrail 1).
 * One round trip, no cache, no try/catch: a failure reaches the caller.
 */
export async function countPublicShops(): Promise<number> {
  const rows = await getDb()
    .select({ count: sql<number>`count(distinct ${shops.id})::int` })
    .from(offers)
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .innerJoin(products, eq(offers.productId, products.id))
    .where(offerOnSiteWhere());
  return Number(rows[0]?.count ?? 0);
}
