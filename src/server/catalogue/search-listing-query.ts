// The query parameters of the search page (S17.8): the term, the page, and the brand, the
// shops and the sort it shares with the category page's URL vocabulary. Pure: no server-only, no
// database, no environment. Apart from search-query.ts, which the home panel's client module
// imports. The shape of each value is category-query.ts's; which sorts search offers is decided
// here. The engine-oil keys are not read (D-2).

import { parseBrandParam, parseShopParam, parseSortParam, shopsArg } from './category-query';
import { parsePageParam } from './page-param';
import { parseSearchTerm } from './search-query';

/** The sorts of a search. `price-asc` is the default order: an exact code first, then the lowest price, then the id. */
export type SearchSort = 'price-asc' | 'price-desc' | 'name';

export const DEFAULT_SEARCH_SORT: SearchSort = 'price-asc';

/** Every sort search offers, in the order the page draws them (AC 5). */
export const SEARCH_SORTS: readonly SearchSort[] = ['price-asc', 'price-desc', 'name'];

/** The raw query of a search URL, in the shape Next gives a page (and toSearchParamsShape gives the 404 check). */
export type SearchParams = Partial<Record<'q' | 'pagina' | 'marca' | 'orden' | 'tienda', string | string[]>>;

export type SearchListingQuery = {
  /** parseSearchTerm output; '' for an empty query. */
  term: string;
  /** parsePageParam output; >= 1. */
  page: number;
  /** A well-formed brand slug, or null. Not yet checked against the results of the term. */
  brand: string | null;
  sort: SearchSort;
  /** Well-formed shop slugs: sorted, unique, at most MAX_SHOP_VALUES. Not yet checked against the results. */
  shops: readonly string[];
};

/** Every parameter of a search URL, each by its own parser. Never throws. */
export function parseSearchListingQuery(params: SearchParams): SearchListingQuery {
  const requested = parseSortParam(params.orden);
  return {
    term: parseSearchTerm(params.q),
    page: parsePageParam(params.pagina),
    brand: parseBrandParam(params.marca),
    // A sort search does not offer (per litre, D-6) is an unknown value: the default.
    sort: SEARCH_SORTS.find((sort) => sort === requested) ?? DEFAULT_SEARCH_SORT,
    shops: parseShopParam(params.tienda),
  };
}

/** The loader's positional arguments, in its order. */
export type SearchPageArgs = readonly [
  term: string,
  page: number,
  vehicleId: number | null,
  brand: string | null,
  sort: SearchSort,
  shops: string | null,
];

/**
 * The getPublicSearchPage arguments of a parsed query. Always all six, nulls
 * explicit: React cache() keys on every argument and on their number, so the page,
 * its metadata, the own address and the 404 check all pass this tuple. The shops
 * are one string (shopsArg), never an array, which is a new identity per call.
 */
export function searchPageArgs(query: SearchListingQuery, vehicleId: number | null): SearchPageArgs {
  return [query.term, query.page, vehicleId, query.brand, query.sort, shopsArg(query.shops)];
}
