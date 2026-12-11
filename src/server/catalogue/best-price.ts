// The one place the "Más barata" rule (D-1, D-4) is coded. Pure: no db, no
// `server-only`, so unit tests import it. Integer cents only (guardrail 4).

/** One public offer as the rule reads it. */
export type BestPriceOffer = { priceCents: number; shopId: number };

/**
 * Which offers carry the best-price tag. An offer is the best price when its
 * price equals the lowest of the given prices, the prices hold at least two
 * distinct values, AND the offers come from at least two distinct shops (D-4).
 * One offer, every offer at one price, or one shop flags nothing; a tie at the
 * lowest flags every tied offer. The result has the input's length and order;
 * the rule is by value, not by position.
 */
export function bestPriceFlags(offers: readonly BestPriceOffer[]): boolean[] {
  if (offers.length === 0) return [];
  const lowest = Math.min(...offers.map((offer) => offer.priceCents));
  const hasDearer = offers.some((offer) => offer.priceCents > lowest);
  const twoShops = new Set(offers.map((offer) => offer.shopId)).size > 1;
  return offers.map((offer) => hasDearer && twoShops && offer.priceCents === lowest);
}
