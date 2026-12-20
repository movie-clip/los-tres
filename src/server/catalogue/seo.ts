// The one rule for canonical and robots metadata (S6.2). Pure: no server-only,
// no database, no environment. A page spreads the result into its
// generateMetadata return.

import type { CarContext } from '../car/state';
import { absoluteUrl } from './paths';

export type PageSeo = {
  alternates?: { canonical: string };
  robots?: { index: false; follow?: true };
};

/**
 * - not indexable: `{ robots: { index: false } }`, never a canonical;
 * - indexable, no public origin configured: `{}`;
 * - indexable, origin set: `{ alternates: { canonical: <origin><path> } }`.
 * Links on a noindex page stay followed.
 */
export function pageSeo(origin: string | null, path: string, indexable: boolean): PageSeo {
  if (!indexable) return { robots: { index: false } };
  if (origin === null) return {};
  return { alternates: { canonical: absoluteUrl(origin, path) } };
}

/**
 * A page opened with `coche` in its URL (S5.7) is not indexed, whatever the car
 * state: `{ robots: { index: false } }`, else `{}`. For a page whose own metadata
 * has no canonical (the legal pages); the others fold it into `pageSeo`.
 */
export function noindexWhenCar(car: CarContext): PageSeo {
  return car.state === 'none' ? {} : { robots: { index: false } };
}

/**
 * The category listing's rule (S20.8, D-D), first match wins:
 * 1. opened with a car: `{ robots: { index: false } }`, no canonical;
 * 2. not indexable (demo-only): the same;
 * 3. empty (every state but results) on real data: noindex, follow, and the
 *    canonical when an origin is set;
 * 4. otherwise `pageSeo(origin, path, true)`.
 */
export function categoryListingSeo(
  origin: string | null,
  path: string,
  facts: { indexable: boolean; openedWithCar: boolean; empty: boolean },
): PageSeo {
  if (facts.openedWithCar || !facts.indexable) return { robots: { index: false } };
  if (facts.empty) {
    const robots = { index: false, follow: true } as const;
    return origin === null ? { robots } : { robots, alternates: { canonical: absoluteUrl(origin, path) } };
  }
  return pageSeo(origin, path, true);
}
