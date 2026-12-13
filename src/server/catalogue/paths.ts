// Public catalogue paths and absolute URLs (S6.2). Pure: no server-only, no
// database, no environment.

import { amountParamValue } from '../money';
import {
  aceaParamValue,
  DEFAULT_CATEGORY_SORT,
  sortParamValue,
  viscosityParamValue,
  volumeParamValue,
  type AttributeSelection,
  type CategorySort,
} from './category-query';
import type { PriceRange } from './price-range';
import type { SearchSort } from './search-listing-query';

/** `/producto/<slug>`. The slug is assumed well-formed (isWellFormedSlug). */
export function productPath(slug: string): string {
  return `/producto/${slug}`;
}

/**
 * `/categoria/<slug>` for page 1, `/categoria/<slug>?pagina=<n>` for n > 1.
 * A page below 2 is the bare path, so `?pagina=1` has one canonical form.
 */
export function categoryPath(slug: string, page = 1): string {
  const base = `/categoria/${slug}`;
  return page > 1 ? `${base}?pagina=${page}` : base;
}

/** The state a category listing link carries (S11.4, S15.5). */
export type CategoryListingState = {
  brand?: string | null;
  sort?: CategorySort;
  page?: number;
  attributes?: AttributeSelection;
  /** The applied range (S17.7): the loader's `priceRange`, never a typed text, so a bad end reaches no link (AC 37). */
  price?: PriceRange | null;
  /** The chosen shop slugs (S19.12); written as repeated `tienda`, sorted here. */
  shops?: readonly string[];
};

/**
 * The listing state as name/value pairs in URL order: `marca`, `viscosidad`,
 * `volumen`, `acea`, `precio_desde`, `precio_hasta` (S17.7), `tienda` (one per
 * shop, sorted by code unit, S19.12), `orden`, `pagina`. A null brand, attribute or
 * price end, the default sort and a page below 2 are omitted. Also the sort form's hidden fields (without `orden` and
 * `pagina`), so the form and the links cannot disagree.
 */
export function categoryListingParams(state: CategoryListingState): [string, string][] {
  const params: [string, string][] = [];
  if (state.brand) params.push(['marca', state.brand]);
  const attributes = state.attributes;
  if (attributes !== undefined) {
    if (attributes.viscosity !== null) {
      params.push(['viscosidad', viscosityParamValue(attributes.viscosity)]);
    }
    if (attributes.volumeMl !== null) params.push(['volumen', volumeParamValue(attributes.volumeMl)]);
    if (attributes.acea !== null) params.push(['acea', aceaParamValue(attributes.acea)]);
  }
  const price = state.price ?? null;
  if (price !== null) {
    if (price.fromCents !== null) params.push(['precio_desde', amountParamValue(price.fromCents)]);
    if (price.toCents !== null) params.push(['precio_hasta', amountParamValue(price.toCents)]);
  }
  // The builder sorts, so a caller cannot write another order (AC 4).
  for (const shop of [...(state.shops ?? [])].sort()) params.push(['tienda', shop]);
  if (state.sort !== undefined && state.sort !== DEFAULT_CATEGORY_SORT) {
    params.push(['orden', sortParamValue(state.sort)]);
  }
  if (state.page !== undefined && state.page > 1) params.push(['pagina', String(state.page)]);
  return params;
}

/**
 * The hidden fields of the Precio form (S17.7 AC 34): the listing state without the
 * range (its two fields replace it) and without the page, then `coche` with a car.
 */
export function categoryFormFields(state: CategoryListingState, carSlug: string | null): [string, string][] {
  const fields = categoryListingParams({ ...state, price: null, page: undefined });
  if (carSlug !== null) fields.push(['coche', carSlug]);
  return fields;
}

/**
 * A category listing link carrying its state, in the order of
 * categoryListingParams. No state is the bare `/categoria/<slug>`. Not for
 * canonical: that is categoryPath, which never carries a brand, a sort, an
 * attribute, a shop or a price.
 */
export function categoryListingPath(slug: string, state: CategoryListingState): string {
  const query = new URLSearchParams(categoryListingParams(state)).toString();
  const base = `/categoria/${slug}`;
  return query === '' ? base : `${base}?${query}`;
}

/** The search results page; also the `action` of every search form. */
export const SEARCH_PATH = '/buscar';

/** The JSON route that answers the home search panel (S19.4); `?q=<term>` and nothing else. */
export const SEARCH_PANEL_PATH = '/api/buscar';

/** The state a search link carries (S5.4, S17.8). */
export type SearchLinkState = {
  term: string;
  page?: number;
  brand?: string | null;
  /** The chosen shop slugs, in any order; written as repeated `tienda`, sorted. */
  shops?: readonly string[];
  sort?: SearchSort;
};

/**
 * `/buscar` with its state: `q`, `marca`, `tienda` (one per shop, sorted), `orden`
 * (omitted for the default) and `pagina` (omitted below 2), in that order; the
 * part after `q` is categoryListingParams', so the two listings write one
 * vocabulary. An empty term carries no brand, shop or sort. Values are encoded by
 * URLSearchParams. The one builder of a search URL: no page writes one by hand.
 */
export function searchPath(state: SearchLinkState): string {
  const { term, page, brand, shops, sort } = state;
  const params: [string, string][] =
    term === ''
      ? categoryListingParams({ page })
      : [['q', term], ...categoryListingParams({ brand, shops, sort, page })];
  const query = new URLSearchParams(params).toString();
  return query === '' ? SEARCH_PATH : `${SEARCH_PATH}?${query}`;
}

/** `origin + path`. `origin` has no trailing slash (`URL.origin`); `path` starts with `/`. */
export function absoluteUrl(origin: string, path: string): string {
  return `${origin}${path}`;
}

/**
 * `href` with the selected car (S5.7, C6). Every `coche` is removed first, then a
 * slug is appended as the last parameter, once; null leaves none. Other
 * parameters keep their order and their spelling; the fragment is kept. The one
 * way an internal link gets `coche`. Never applied to a `/go/<offer>` link.
 */
export function withCar(href: string, slug: string | null): string {
  const hashAt = href.indexOf('#');
  const fragment = hashAt === -1 ? '' : href.slice(hashAt);
  const beforeFragment = hashAt === -1 ? href : href.slice(0, hashAt);
  const queryAt = beforeFragment.indexOf('?');
  const path = queryAt === -1 ? beforeFragment : beforeFragment.slice(0, queryAt);
  const query = queryAt === -1 ? '' : beforeFragment.slice(queryAt + 1);

  const kept = query
    .split('&')
    .filter((part) => part !== '' && new URLSearchParams(part).keys().next().value !== 'coche');
  if (slug !== null) kept.push(`coche=${encodeURIComponent(slug)}`);
  return `${path}${kept.length === 0 ? '' : `?${kept.join('&')}`}${fragment}`;
}
