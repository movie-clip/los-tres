// The engine-oil filter groups of the category page (S15.5), assembled from the
// facets read. Pure: no server-only, no database, no environment, so the rules
// are unit-tested without one. It names no stored column: the read
// (category-filters.ts) hands it values and counts, and this file decides which
// groups draw, which options they offer, in what order, with what label and which
// selection each link carries (05-design § Contract, D-5, D-9).

import {
  ACEA_SEQUENCES,
  FILTER_ATTRIBUTES,
  formatVolumeMl,
  VISCOSITY_GRADES,
  type FilterAttributeKey,
} from '../category-attributes';
import {
  aceaParamValue,
  viscosityParamValue,
  volumeParamValue,
  type AttributeSelection,
} from './category-query';

export type CategoryFilterOption = {
  /** URL value: '5w-30', '4500', 'a3-b4'. Unique in its group. */
  value: string;
  /** Written form, never empty: '5W-30', '4,5 L' (formatVolumeMl, U+00A0), 'A3/B4'. */
  label: string;
  /**
   * Distinct products the page would list with this option chosen and every
   * other selection, the brand and the car kept. Integer >= 1, or >= 0 when
   * selected.
   */
  count: number;
  selected: boolean;
  /**
   * The selection this option's link carries: this value set (unselected) or
   * this group cleared (selected); the other two groups kept.
   */
  selection: AttributeSelection;
};

export type CategoryFilterGroup = {
  key: FilterAttributeKey;
  /**
   * Display order: viscosity by VISCOSITY_GRADES, acea by ACEA_SEQUENCES, volume
   * ascending; a selected value outside the set goes last. May be [] (D-9).
   */
  options: CategoryFilterOption[];
  /** The option whose `selected` is true, or null. Present even at count 0 and even as the only option. */
  selected: CategoryFilterOption | null;
  /** The current selection with this group's value removed: the "Cualquier ..." chip and the strip's remove chip. */
  cleared: AttributeSelection;
};

export type CategoryAttributeFilter = {
  /** Drawn groups only, in FILTER_ATTRIBUTES order. [] means no bar and no column. */
  groups: CategoryFilterGroup[];
  /** The selection applied, as parsed. */
  selection: AttributeSelection;
  /** Keys with a selection, in group order. Length 0..3: the count chip, the strip and the note's `{what}`. */
  activeKeys: FilterAttributeKey[];
  /** Listed-set products that hold no value for the attribute of at least one active filter, each once. 0 when activeKeys is empty. */
  leftOutCount: number;
};

/** One stored value of the listed set and its count under the other two groups' selections. */
export type FacetValue<T> = { value: T; count: number };

/**
 * What the facets read returns over the listed set before attribute selections
 * (L0): every distinct non-null value of each attribute, an ACEA token once per
 * token, each with the count of L0 products holding it that also satisfy the
 * other two groups' selections; and the left-out count.
 */
export type AttributeFacets = {
  viscosity: FacetValue<string>[];
  volume: FacetValue<number>[];
  acea: FacetValue<string>[];
  leftOutCount: number;
};

export const EMPTY_ATTRIBUTE_FACETS: AttributeFacets = Object.freeze({
  viscosity: [],
  volume: [],
  acea: [],
  leftOutCount: 0,
});

/** The AttributeSelection field each group key selects. */
const SELECTION_FIELD = {
  viscosity: 'viscosity',
  volume: 'volumeMl',
  acea: 'acea',
} as const satisfies Record<FilterAttributeKey, keyof AttributeSelection>;

/** Position in a closed set; a value outside it after every member. */
function closedSetRank(set: readonly string[]): (value: string) => number {
  return (value) => {
    const at = set.indexOf(value);
    return at === -1 ? set.length : at;
  };
}

const viscosityRank = closedSetRank(VISCOSITY_GRADES);
const aceaRank = closedSetRank(ACEA_SEQUENCES.map((sequence) => sequence.token));

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

type GroupSpec<T> = {
  key: FilterAttributeKey;
  facets: FacetValue<T>[];
  selected: T | null;
  label: (value: T) => string;
  param: (value: T) => string;
  compare: (a: T, b: T) => number;
};

function cleared(selection: AttributeSelection, key: FilterAttributeKey): AttributeSelection {
  return { ...selection, [SELECTION_FIELD[key]]: null };
}

function buildGroup<T>(spec: GroupSpec<T>, selection: AttributeSelection): CategoryFilterGroup | null {
  // Drawn on the listed set before selections (D-5, AC 35), or while it holds a selection (A-4).
  if (spec.facets.length < 2 && spec.selected === null) return null;
  const groupCleared = cleared(selection, spec.key);
  const entries = spec.facets.filter((facet) => facet.count > 0 || facet.value === spec.selected);
  if (spec.selected !== null && !entries.some((facet) => facet.value === spec.selected)) {
    entries.push({ value: spec.selected, count: 0 });
  }
  entries.sort((a, b) => spec.compare(a.value, b.value));
  const options = entries.map((facet): CategoryFilterOption => {
    const isSelected = facet.value === spec.selected;
    return {
      value: spec.param(facet.value),
      label: spec.label(facet.value),
      count: facet.count,
      selected: isSelected,
      selection: isSelected
        ? groupCleared
        : { ...selection, [SELECTION_FIELD[spec.key]]: facet.value },
    };
  });
  return {
    key: spec.key,
    options,
    selected: options.find((option) => option.selected) ?? null,
    cleared: groupCleared,
  };
}

/**
 * The filter of the page of a category with the engine-oil filter set (S18.4) from its facets and the parsed
 * selection. A group draws when the listed set holds two or more distinct values
 * of it, or when it holds a selection. Its options are the values counting above
 * zero under the other selections, plus the selected value always (at its count,
 * 0 when no listed product holds it). Viscosity and ACEA follow their closed sets,
 * volume ascends; a selected value outside the closed set goes last.
 */
export function buildFilterGroups(
  facets: AttributeFacets,
  selection: AttributeSelection,
): CategoryAttributeFilter {
  const built: Record<FilterAttributeKey, CategoryFilterGroup | null> = {
    viscosity: buildGroup<string>(
      {
        key: 'viscosity',
        facets: facets.viscosity,
        selected: selection.viscosity,
        label: (value) => value,
        param: viscosityParamValue,
        compare: (a, b) => viscosityRank(a) - viscosityRank(b) || compareText(a, b),
      },
      selection,
    ),
    volume: buildGroup<number>(
      {
        key: 'volume',
        facets: facets.volume,
        selected: selection.volumeMl,
        label: formatVolumeMl,
        param: volumeParamValue,
        compare: (a, b) => a - b,
      },
      selection,
    ),
    acea: buildGroup<string>(
      {
        key: 'acea',
        facets: facets.acea,
        selected: selection.acea,
        label: (value) => value,
        param: aceaParamValue,
        compare: (a, b) => aceaRank(a) - aceaRank(b) || compareText(a, b),
      },
      selection,
    ),
  };
  const groups = FILTER_ATTRIBUTES.map((key) => built[key]).filter(
    (group): group is CategoryFilterGroup => group !== null,
  );
  const activeKeys = FILTER_ATTRIBUTES.filter((key) => selection[SELECTION_FIELD[key]] !== null);
  return {
    groups,
    selection,
    activeKeys,
    leftOutCount: activeKeys.length === 0 ? 0 : facets.leftOutCount,
  };
}
