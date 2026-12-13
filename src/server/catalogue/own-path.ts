// A public page's own address (#517): its path plus only the parameters it read, with
// the values it accepted, in the builders' order. Every car link's `volver` and remove
// carry this, never the raw request query. Pure: no server-only, no database, no
// environment; the readers are passed in (current-own-path.ts passes the pages' own
// cached loaders, page-loads.ts). The one builder of a page's own address.

import type { PublicCategoryPage } from './category-page';
import {
  categoryPageArgs,
  NO_ATTRIBUTE_SELECTION,
  parseCategoryListingQuery,
  type CategoryPageArgs,
} from './category-query';
import { categoryListingPath, SEARCH_PATH, searchPath } from './paths';
import { parseSearchListingQuery, searchPageArgs, type SearchPageArgs } from './search-listing-query';
import type { PublicSearchPage } from './search-page';

/** The text before the first `?`, or null for null. */
export function pathOnly(path: string | null): string | null {
  if (path === null) return null;
  const queryAt = path.indexOf('?');
  return queryAt === -1 ? path : path.slice(0, queryAt);
}

/**
 * A category page's own address from what its loader returned: the brand it
 * selected, the sort it applied, its page, the attribute selection and the price
 * range it applied (S17.7) and the shops it validated as chosen (S19.12), in the order of
 * categoryListingPath (defaults omitted). A category with no public product has
 * no page (S18.1 R6), so there is no bare-category case.
 */
export function categoryOwnPath(
  c: Pick<PublicCategoryPage, 'slug' | 'page' | 'sort' | 'selectedBrand' | 'attributeFilter' | 'shops' | 'priceRange'>,
): string {
  return categoryListingPath(c.slug, {
    brand: c.selectedBrand?.slug ?? null,
    sort: c.sort,
    page: c.page,
    attributes: c.attributeFilter?.selection ?? NO_ATTRIBUTE_SELECTION,
    price: c.priceRange,
    shops: c.shops.filter((shop) => shop.chosen).map((shop) => shop.slug),
  });
}

/**
 * The search page's own address from what its loader returned: in `results` and
 * `filter-empty` the cleaned term, the brand and the shops it validated, the sort
 * it applied and the page (`results` only). In every other state the term alone:
 * nothing there is narrowed or ordered (S17.8 AC 45).
 */
export function searchOwnPath(r: PublicSearchPage): string {
  if (r.state !== 'results' && r.state !== 'filter-empty') return searchPath({ term: r.term });
  return searchPath({
    term: r.term,
    page: r.state === 'results' ? r.page : 1,
    brand: r.selectedBrand?.slug ?? null,
    shops: r.shops.filter((shop) => shop.chosen).map((shop) => shop.slug),
    sort: r.sort,
  });
}

/** A query in the shape Next gives a page as `searchParams`. */
export type OwnPathQuery = Record<string, string | string[] | undefined>;

/** The two listing readers, called with exactly the arguments their pages pass. */
export type OwnPathReaders = {
  category: (...args: CategoryPageArgs) => Promise<PublicCategoryPage | null>;
  search: (...args: SearchPageArgs) => Promise<PublicSearchPage | null>;
};

const CATEGORY_PATH = /^\/categoria\/([^/]+)$/;

/**
 * The own address of the page at `pathname` with `query`. `/buscar` and
 * `/categoria/<slug>` read their loader with the page's own parse and argument
 * tuple, so a cached loader shares the page's read; a null or a throw from it gives
 * the pathname (the page is a 404 or an error page). Every other page reads no
 * parameter and gives its pathname. Never logs: the loader logs its own failure.
 */
export async function resolveOwnPath(
  pathname: string,
  query: OwnPathQuery,
  vehicleId: number | null,
  readers: OwnPathReaders,
): Promise<string> {
  if (pathname === SEARCH_PATH) {
    try {
      const result = await readers.search(...searchPageArgs(parseSearchListingQuery(query), vehicleId));
      return result === null ? pathname : searchOwnPath(result);
    } catch {
      return pathname;
    }
  }

  const match = CATEGORY_PATH.exec(pathname);
  if (!match) return pathname;
  let slug: string;
  try {
    slug = decodeURIComponent(match[1]);
  } catch {
    return pathname;
  }
  try {
    const result = await readers.category(
      ...categoryPageArgs(slug, parseCategoryListingQuery(query), vehicleId),
    );
    return result === null ? pathname : categoryOwnPath(result);
  } catch {
    return pathname;
  }
}
