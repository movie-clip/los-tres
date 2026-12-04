// Pure rules of the S18.1 category tree forms: the name limit, the address a
// name gives and the reorder direction. No database and no `server-only`, so a
// page, a writer and a test share one copy. A 'use server' file may export only
// async functions, which is why these live here and not in the actions file.

import type { FixedCategorySlug } from '../../db/category-tree';
import { toSlugWords } from '../slug';

/**
 * The address of the category that is never removed (R8): engine oil, whose
 * filters depend on it (#545). The admin area may not import the attribute
 * module (seams, S15.3 AC 41), so the value is held here and a unit test pins
 * it equal to `ENGINE_OIL_CATEGORY`.
 */
export const UNREMOVABLE_CATEGORY_SLUG = 'aceite-de-motor' satisfies FixedCategorySlug;

/** Name length limit, in code points, counted after the trim (R9). */
export const CATEGORY_NAME_MAX = 60;
/** The address cap, the same as `isWellFormedSlug`'s; a 60-code-point name never reaches it. */
export const CATEGORY_SLUG_MAX = 120;

export type CategoryNameError = 'required' | 'too_long' | 'no_address';

/**
 * The address a name gives (R2): accents stripped, lower-cased, every other run
 * of characters one hyphen, the transform product and brand slugs share. '' when
 * nothing addressable is left.
 */
export function categorySlugOf(name: string): string {
  return toSlugWords(name, CATEGORY_SLUG_MAX);
}

/** The trimmed name, its address, and the first error in the order required, too_long, no_address. */
export function checkCategoryName(raw: string): {
  value: string;
  slug: string;
  error: CategoryNameError | null;
} {
  const value = raw.trim();
  const slug = categorySlugOf(value);
  if (value === '') return { value, slug, error: 'required' };
  if ([...value].length > CATEGORY_NAME_MAX) return { value, slug, error: 'too_long' };
  if (slug === '') return { value, slug, error: 'no_address' };
  return { value, slug, error: null };
}

export type ReorderDirection = 'up' | 'down';

/** `up` or `down` as a form sends it, or null for anything else. */
export function parseDirection(raw: unknown): ReorderDirection | null {
  return raw === 'up' || raw === 'down' ? raw : null;
}
