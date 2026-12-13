// Is a public catalogue URL a missing page? Used only by src/proxy.ts, which
// rewrites such a request to the root not-found so Next serves it as a full
// server-rendered 404 (S11.7). "Missing" is whatever the page's own loader says, or
// for a search the decision its loader takes it from (isSearchPageMissing, S17.8):
// this file adds no query and no visibility rule of its own (guardrail 1).

import { carSlugFromUrl } from '../car/request';
import { readActiveVehicles } from '../car/vehicles';
import { categoryPageArgs, parseCategoryListingQuery } from './category-query';
import { getPublicCategoryPage } from './category-page';
import { SEARCH_PATH } from './paths';
import { getPublicProductBySlug } from './product-page';
import { parseSearchListingQuery, searchPageArgs } from './search-listing-query';
import { isSearchPageMissing } from './search-page';

type SearchParamValue = string | string[] | undefined;

/**
 * URL search params in the shape Next gives a page as `searchParams`: a key
 * absent is `undefined`, present once is a `string`, repeated is a `string[]`.
 * Pure, so a repeated `?pagina` parses here exactly as the page sees it.
 */
export function toSearchParamsShape(params: URLSearchParams): Record<string, SearchParamValue> {
  const shape: Record<string, SearchParamValue> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    shape[key] = values.length === 1 ? values[0] : values;
  }
  return shape;
}

const CATALOGUE_PATH = /^\/(producto|categoria)\/([^/]+)$/;

/**
 * True when `url` is `/producto/<slug>`, `/categoria/<slug>` or `/buscar` and the
 * page loader returns `null` for it (unknown, hidden, malformed, or a page or
 * brand listing past the last; for `/buscar`, a page past the last of the filtered
 * search, decided without reading its cards).
 * Any other path is false, and so is a slug that does not decode: the page
 * decides those. May throw on a database error; the caller falls through to the
 * page. Nothing here logs or keeps the search term.
 */
export async function isMissingPublicPage(url: URL): Promise<boolean> {
  if (url.pathname === SEARCH_PATH) {
    const query = toSearchParamsShape(url.searchParams);
    // The page's own parse and argument tuple (S17.8), so the two cannot decide apart.
    return isSearchPageMissing(...searchPageArgs(parseSearchListingQuery(query), await vehicleIdFor(url)));
  }

  const match = CATALOGUE_PATH.exec(url.pathname);
  if (!match) return false;

  let slug: string;
  try {
    slug = decodeURIComponent(match[2]);
  } catch {
    return false;
  }

  if (match[1] === 'producto') {
    return (await getPublicProductBySlug(slug)) === null;
  }

  // The page's own parse and argument tuple (S15.5), so the two cannot decide apart.
  const query = toSearchParamsShape(url.searchParams);
  const category = await getPublicCategoryPage(
    ...categoryPageArgs(slug, parseCategoryListingQuery(query), await vehicleIdFor(url)),
  );
  return category === null;
}

/**
 * The id of the car the URL selects, by the rule the page uses (S5.8): exactly one
 * well-formed `coche` that names an active vehicle, read from the same
 * `readActiveVehicles()` as getCarContext(). Anything else, and a failed read
 * (the car is unavailable, D-4), is no car, so the check decides as the page lists.
 * Logs nothing here: getCarContext() logs the failed read once, on the page.
 */
async function vehicleIdFor(url: URL): Promise<number | null> {
  const slug = carSlugFromUrl(url);
  if (slug === null) return null;
  try {
    const found = (await readActiveVehicles()).find((vehicle) => vehicle.slug === slug);
    return found?.id ?? null;
  } catch {
    return null;
  }
}
