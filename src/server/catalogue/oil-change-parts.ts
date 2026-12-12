// The five parts of an oil change (S19.8, D-8): each is found by its starting category address, written out
// here as data. Data only: nothing in this file compares or looks up (seams S18.4 guard, D-17).

/** The five parts, in the order of AC 1. The key is the block's data-part value. */
export const OIL_CHANGE_PARTS = [
  { key: 'oil', categorySlug: 'aceite-de-motor' },
  { key: 'oil-filter', categorySlug: 'filtros-de-aceite' },
  { key: 'air-filter', categorySlug: 'filtros-de-aire' },
  { key: 'fuel-filter', categorySlug: 'filtros-de-combustible' },
  { key: 'cabin-filter', categorySlug: 'filtros-de-habitaculo' },
] as const;

export type OilChangePartKey = (typeof OIL_CHANGE_PARTS)[number]['key'];
