// The engine-oil data of a result row (S17.2): the three held attributes a row
// shows as tags and the per-litre figure of the row's pack price. Pure: no
// `server-only`, no database, relative imports only. Integer cents, never a
// formatted amount: the page formats (guardrail 4).

import type { FilterSet } from '../../db/filter-sets';
import {
  hasEngineOilFilters,
  isAceaSequence,
  isOilType,
  isViscosityGrade,
  type AceaSequence,
  type OilType,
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
  /**
   * "Mejor €/L" (S19.6 AC 11): true iff pricePerLitreCents is not null and equals the best figure the
   * reader passed (bestPerLitreCents over its listed set). Always false where the reader passes none
   * (search, similar).
   */
  isBestPerLitre: boolean;
};

/**
 * One row of the per-litre range read (category-filters.ts perLitreRangeSql): per filter set, the
 * [priceCents, volumeMl] pair of the lowest and of the highest exact per-litre ratio of the listed set.
 */
export type PerLitreRangeRow = {
  filterSet: FilterSet;
  lowest: [priceCents: number, volumeMl: number];
  highest: [priceCents: number, volumeMl: number];
};

/**
 * The figures of the engine-oil rows of a range read: ppl(lowest) and ppl(highest) per row whose
 * filter set passes hasEngineOilFilters, the one reading of the setting (S18.4). [] for null or [].
 */
export function perLitreRangeFigures(rows: readonly PerLitreRangeRow[] | null): number[] {
  return (rows ?? [])
    .filter((row) => hasEngineOilFilters(row.filterSet))
    .flatMap((row) => [
      pricePerLitreCents(row.lowest[0], row.lowest[1]),
      pricePerLitreCents(row.highest[0], row.highest[1]),
    ]);
}

/**
 * The lowest figure iff the list holds at least two distinct values; else null (also for []).
 * pricePerLitreCents never decreases as the ratio grows, so the lowest rounded figure is the
 * rounding of the lowest ratio, and two distinct figures exist iff ppl(highest) > ppl(lowest).
 */
export function bestPerLitreCents(figures: readonly number[]): number | null {
  if (figures.length === 0) return null;
  const lowest = Math.min(...figures);
  return figures.some((figure) => figure > lowest) ? lowest : null;
}

/** What the row query selects, through the non-attr aliases of `oilRowColumns`. */
export type HeldOilAttributes = {
  viscosity: string | null;
  volumeMl: number | null;
  acea: string[] | null;
};

/** Tipo and Homologaciones of a compare record (S19.7 AC 41, 49). Category page reader only. */
export type OilDetail = {
  /** A key of OIL_TYPES; a stored value outside it is null. */
  oilType: OilType | null;
  /** As held (never empty); null when none. */
  approvals: readonly string[] | null;
};

/** What the category reader selects through compareOilColumns (category-filters.ts). */
export type HeldOilDetail = { oilType: string | null; approvals: string[] | null };

/** Null exactly off the engine-oil filter set (S18.4), whatever is stored; else the held values, absent ones null. */
export function toOilDetail(filterSet: FilterSet, held: HeldOilDetail): OilDetail | null {
  if (!hasEngineOilFilters(filterSet)) return null;
  return {
    oilType: held.oilType !== null && isOilType(held.oilType) ? held.oilType : null,
    approvals: held.approvals !== null && held.approvals.length > 0 ? held.approvals : null,
  };
}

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
  bestPerLitre: number | null = null,
): OilRow | null {
  if (!hasEngineOilFilters(filterSet)) return null;
  const acea = held.acea?.filter(isAceaSequence) ?? [];
  const figure = held.volumeMl === null ? null : pricePerLitreCents(lowestPriceCents, held.volumeMl);
  return {
    viscosity: held.viscosity !== null && isViscosityGrade(held.viscosity) ? held.viscosity : null,
    volumeMl: held.volumeMl,
    acea: acea.length > 0 ? acea : null,
    pricePerLitreCents: figure,
    isBestPerLitre: figure !== null && bestPerLitre !== null && figure === bestPerLitre,
  };
}
