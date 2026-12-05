// The engine-oil data of a result row (S17.2): the three held attributes a row
// shows as tags and the per-litre figure of the row's pack price. Pure: no
// `server-only`, no database, relative imports only. Integer cents, never a
// formatted amount: the page formats (guardrail 4).

import type { FilterSet } from '../../db/filter-sets';
import {
  hasEngineOilFilters,
  isAceaSequence,
  isViscosityGrade,
  type AceaSequence,
  type ViscosityGrade,
} from '../category-attributes';
import { pricePerLitreCents } from '../money';

export type OilRow = {
  /** Stored grade, '5W-30'; a value outside VISCOSITY_GRADES is null. */
  viscosity: ViscosityGrade | null;
  /** Integer millilitres, VOLUME_MIN_ML..VOLUME_MAX_ML; null when not held. */
  volumeMl: number | null;
  /** As held (closed-set order), filtered to ACEA_SEQUENCES; never empty, null when none. */
  acea: readonly AceaSequence[] | null;
  /** pricePerLitreCents(lowestPriceCents, volumeMl). Integer >= 0. Null exactly when volumeMl is null. */
  pricePerLitreCents: number | null;
};

/** What the row query selects, through the non-attr aliases of `oilRowColumns`. */
export type HeldOilAttributes = {
  viscosity: string | null;
  volumeMl: number | null;
  acea: string[] | null;
};

/**
 * The oil data of one row. Null exactly when the row's own category does not
 * have the engine-oil filter set (A-4, AC 6; S18.4), whatever is stored. An oil product holding
 * none of the three gets an OilRow of four nulls, and the page draws nothing
 * for it (AC 5). A stored value outside its closed set is treated as absent.
 */
export function toOilRow(
  filterSet: FilterSet,
  lowestPriceCents: number,
  held: HeldOilAttributes,
): OilRow | null {
  if (!hasEngineOilFilters(filterSet)) return null;
  const acea = held.acea?.filter(isAceaSequence) ?? [];
  return {
    viscosity: held.viscosity !== null && isViscosityGrade(held.viscosity) ? held.viscosity : null,
    volumeMl: held.volumeMl,
    acea: acea.length > 0 ? acea : null,
    pricePerLitreCents:
      held.volumeMl === null ? null : pricePerLitreCents(lowestPriceCents, held.volumeMl),
  };
}
