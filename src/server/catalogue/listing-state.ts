// Which state a category listing is in (S17.7, over S19.12's order): decided once here,
// from counts, so the page never re-derives it. Pure: no server-only, no database.

import type { CategoryFitCounts, CategoryListingState } from './category-page';

/** The size of one list: what it lists and, with a car, its three fit counts. */
export type ListCounts = { productCount: number; fit: CategoryFitCounts | null };

export type ListingFacts = {
  /** A price range is applied. */
  ranged: boolean;
  /** Narrowed by brand, attributes and car alone. */
  base: ListCounts;
  /** `base` inside the range, tested at each product's lowest public price. `base` itself with no range. */
  unshopped: ListCounts;
  /** Null with no valid chosen shop; else the chosen shops' list, inside the range at their lowest price. */
  shown: ListCounts | null;
  /** A brand that names a chip, an attribute selection or a car narrows the list. */
  narrowed: boolean;
};

/** The state, with the counts the page shows beside it. */
export type ListingDecision = ListCounts & { state: CategoryListingState };

const leavesOut = (list: ListCounts): boolean => list.fit !== null && list.fit.leftOutCount > 0;

/** First match wins. An empty list reads as the filters that emptied it. */
export function decideListing({ ranged, base, unshopped, shown, narrowed }: ListingFacts): ListingDecision {
  const list = shown ?? unshopped;
  // What brand, attributes and car alone leave empty keeps its own card, whatever the shop (S19.12 D-3).
  const baseEmpty = (): ListingDecision => ({ ...base, state: leavesOut(base) ? 'all-left-out' : 'no-match' });

  if (list.productCount > 0) return { ...list, state: 'results' };
  if (shown !== null) return base.productCount > 0 ? { ...shown, state: 'shop-no-match' } : baseEmpty();
  if (!ranged) return baseEmpty();
  if (leavesOut(unshopped)) return { ...unshopped, state: 'all-left-out' };
  return { ...unshopped, state: narrowed ? 'no-match' : 'price-no-match' };
}
