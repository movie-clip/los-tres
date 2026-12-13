// What a search's brand and shop choice means (S17.8, 07-design § Homes of the rules): which
// values are choices, how many products the filtered list holds, which state the page shows and
// whether it is a missing page, and the brand chips. Pure: no server-only, no database. The rows
// come from search-counts.ts; nothing here throws or returns text a visitor typed.

import type { CategoryBrand } from './category-page';
import { brandSlug } from './category-query';
import type { SearchFitCounts } from './search-page';

export const SEARCH_PAGE_SIZE = 24;

/**
 * Products of one set, each once. `listed` is what the page lists: every match
 * without a car; with one fits + unknown + exact-code no-fit. The four fit counts
 * are the car's and all 0 without one.
 */
export type SearchTally = SearchFitCounts & { listed: number };

/** The matches of one stored brand value: all of them, and the ones sold by a chosen shop (all, with none chosen). */
export type SearchListRow = {
  /** products.brand_normalised; null for the products with no brand. */
  brandNormalised: string | null;
  whole: SearchTally;
  picked: SearchTally;
};

/** A validated chosen shop. `id` stays inside the loader; the page knows a shop by its slug. */
export type SearchChosenShop = { id: number; slug: string; name: string };

/** What the list statement returns. `shops`: the requested ones that sell a listed product of the term (AC 21). */
export type SearchListRead = { rows: readonly SearchListRow[]; shops: readonly SearchChosenShop[] };

export type SearchChoice = {
  /** The validated brand and every stored value behind its slug; null for none. */
  brand: { slug: string; values: readonly string[] } | null;
  shops: readonly SearchChosenShop[];
  /** The results of the term before any filter. */
  term: SearchTally;
  /** The filtered list, its left-out products counted under the same brand and shops. */
  filtered: SearchTally;
};

function sumTallies(tallies: readonly SearchTally[]): SearchTally {
  const total: SearchTally = { listed: 0, fitsCount: 0, unknownCount: 0, leftOutCount: 0, exactNoFitCount: 0 };
  for (const tally of tallies) {
    total.listed += tally.listed;
    total.fitsCount += tally.fitsCount;
    total.unknownCount += tally.unknownCount;
    total.leftOutCount += tally.leftOutCount;
    total.exactNoFitCount += tally.exactNoFitCount;
  }
  return total;
}

/**
 * The choice a search really has. `brand` is the requested slug: it is a choice
 * only when the stored values behind it hold a listed product, so an unknown, a
 * hidden and a left-out-only brand all read as none (AC 21, D-30).
 */
export function resolveSearchChoice(list: SearchListRead, brand: string | null): SearchChoice {
  const ofBrand =
    brand === null
      ? []
      : list.rows.filter((row) => row.brandNormalised !== null && brandSlug(row.brandNormalised) === brand);
  const isChoice = brand !== null && ofBrand.some((row) => row.whole.listed > 0);
  const rows = isChoice ? ofBrand : list.rows;
  return {
    brand: isChoice ? { slug: brand, values: ofBrand.flatMap((row) => row.brandNormalised ?? []) } : null,
    shops: list.shops,
    term: sumTallies(list.rows.map((row) => row.whole)),
    filtered: sumTallies(rows.map((row) => (list.shops.length > 0 ? row.picked : row.whole))),
  };
}

export type SearchOutcome =
  | { state: 'no-results' }
  | { state: 'all-left-out'; leftOutCount: number }
  | { state: 'filter-empty' }
  | { state: 'results'; pageCount: number };

/**
 * The state of page `page`, or null for a missing page (404). The one decision:
 * the loader and the 404 check both call it, so they cannot disagree on the same
 * data (AC 42). The term decides first, whatever is chosen (AC 45).
 */
export function searchOutcome(choice: SearchChoice, page: number): SearchOutcome | null {
  if (choice.term.listed === 0) {
    if (page !== 1) return null;
    const { leftOutCount } = choice.term;
    return leftOutCount === 0 ? { state: 'no-results' } : { state: 'all-left-out', leftOutCount };
  }
  if (choice.filtered.listed === 0) return page === 1 ? { state: 'filter-empty' } : null;
  const pageCount = Math.ceil(choice.filtered.listed / SEARCH_PAGE_SIZE);
  return page > pageCount ? null : { state: 'results', pageCount };
}

/** One stored brand value of the results of the term. `label` is its most common display text, null when none. */
export type SearchBrandRow = { normalised: string; label: string | null; productCount: number };

/** Locale-neutral label order: no language in code (D-8 of S11.4). */
function compareLabels(a: string, b: string): number {
  return a.localeCompare(b, 'und', { sensitivity: 'base' });
}

/**
 * The brand chips: values that share a slug are one chip with their counts summed
 * and the label of the larger, a tie going to the smaller label; a value with no
 * slug has no chip. Order: count descending, label, slug. The category page's own
 * rule, repeated because that file is not this story's to change (D-3).
 */
export function searchBrands(rows: readonly SearchBrandRow[]): CategoryBrand[] {
  const merged = new Map<string, CategoryBrand & { labelCount: number }>();
  for (const row of rows) {
    const slug = brandSlug(row.normalised);
    if (slug === null) continue;
    const label = row.label?.trim() || row.normalised;
    const held = merged.get(slug);
    if (held === undefined) {
      merged.set(slug, { slug, label, productCount: row.productCount, labelCount: row.productCount });
      continue;
    }
    held.productCount += row.productCount;
    if (row.productCount > held.labelCount || (row.productCount === held.labelCount && compareLabels(label, held.label) < 0)) {
      held.label = label;
      held.labelCount = row.productCount;
    }
  }
  return [...merged.values()]
    .map(({ slug, label, productCount }) => ({ slug, label, productCount }))
    .sort(
      (a, b) =>
        b.productCount - a.productCount ||
        compareLabels(a.label, b.label) ||
        (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    );
}
