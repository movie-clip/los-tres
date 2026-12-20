import type { FilterRemoveView } from './CategoryFilters';

/**
 * The filter-empty card of the category and search pages (S20.8 AC 18 to 20, 25): the count that picks the
 * sentence's plural, and the removal links. The links are the strip's own chips, in its order, from two on; one
 * chip draws no list. No chip at all counts as one, so the sentence is the singular.
 */
export function filterEmptyCard(chips: readonly FilterRemoveView[]): {
  count: number;
  links: readonly FilterRemoveView[];
} {
  return { count: Math.max(1, chips.length), links: chips.length >= 2 ? chips : [] };
}
