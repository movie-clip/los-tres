// The filter sets a category can have (S18.4): the one list. The schema's enum,
// the admin screen, the action and the readers use it. Pure data with no import
// at all, so the admin area may read it and reach no reading rule through it
// (the rules stay in src/server/category-attributes.ts; seams, AC 26).

/** The filter sets a category can have (S18.4), in the admin select's order. */
export const FILTER_SETS = ['none', 'engine_oil'] as const;

export type FilterSet = (typeof FILTER_SETS)[number];

/** A value of the list, from a form field or any input; false for anything else. */
export function isFilterSet(raw: unknown): raw is FilterSet {
  return typeof raw === 'string' && (FILTER_SETS as readonly string[]).includes(raw);
}
