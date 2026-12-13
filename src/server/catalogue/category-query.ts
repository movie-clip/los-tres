// The query parameters of a category listing (S11.4, S15.5, S19.12, S17.7): sort,
// brand, the engine-oil attribute selection, the shops and the price range (its
// parser is price-range.ts). Pure: no server-only, no database, no environment.
//
// The code vocabulary is English; the public URL vocabulary is Spanish. The
// tables below are the one place that maps them, and only the parsers and the
// link builder read them.

import type { FilterSet } from '../../db/filter-sets';
import { SLUG_MAX, SLUG_PATTERN } from '../admin/source-rules';
import { hasEngineOilFilters } from '../category-attributes';
import { toSlugWords } from '../slug';
import { parsePageParam } from './page-param';
import { parsePriceQuery, type CategoryPriceQuery } from './price-range';

export type CategorySort = 'price-asc' | 'price-per-litre' | 'price-desc' | 'name';

export const DEFAULT_CATEGORY_SORT: CategorySort = 'price-asc';

/** CategorySort to its public `orden` URL value. */
const SORT_URL_VALUES: Record<CategorySort, string> = {
  'price-asc': 'precio-asc',
  'price-per-litre': 'precio-litro',
  'price-desc': 'precio-desc',
  name: 'nombre',
};

const ENGINE_OIL_SORTS: readonly CategorySort[] = ['price-asc', 'price-per-litre', 'price-desc', 'name'];
const DEFAULT_SORTS: readonly CategorySort[] = ['price-asc', 'price-desc', 'name'];

/**
 * The sorts a category offers, in select order (S17.2 DL-6): the per-litre sort
 * second on a category with the engine-oil filter set only (S18.4); every other
 * category, a group included, the three of before. The one home of "which sorts
 * a category offers"; the loader treats a sort outside it as the default.
 */
export function categorySorts(filterSet: FilterSet): readonly CategorySort[] {
  return hasEngineOilFilters(filterSet) ? ENGINE_OIL_SORTS : DEFAULT_SORTS;
}

const BRAND_SLUG_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const BRAND_SLUG_MAX_LENGTH = 64;

/**
 * `?orden` value to a CategorySort. A single string equal to a URL value of
 * the table returns its sort; anything else (absent, repeated, empty, unknown,
 * other case) is the default. Category-blind: whether the category offers the
 * sort is categorySorts', applied by the loader. Never throws.
 */
export function parseSortParam(value: string | string[] | undefined): CategorySort {
  if (typeof value !== 'string') return DEFAULT_CATEGORY_SORT;
  for (const sort of Object.keys(SORT_URL_VALUES) as CategorySort[]) {
    if (SORT_URL_VALUES[sort] === value) return sort;
  }
  return DEFAULT_CATEGORY_SORT;
}

/** The `orden` URL value of a sort, for links and form options. */
export function sortParamValue(sort: CategorySort): string {
  return SORT_URL_VALUES[sort];
}

/**
 * `?marca` value to a brand slug, or null for no filter. A single string of
 * lower-case ASCII words joined by single hyphens, at most 64 characters, is
 * returned as it is; anything else (absent, repeated, empty, upper case, other
 * characters, too long) is null. Malformed is ignored, never an error. Never
 * throws.
 */
export function parseBrandParam(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string') return null;
  if (value.length > BRAND_SLUG_MAX_LENGTH || !BRAND_SLUG_FORMAT.test(value)) return null;
  return value;
}

/**
 * The public slug of a normalised brand (`products.brand_normalised`): the
 * shared slug transform cut to 64 characters, with no fallback. Null when
 * nothing is left, so such a brand has no chip.
 */
export function brandSlug(brandNormalised: string): string | null {
  return toSlugWords(brandNormalised, BRAND_SLUG_MAX_LENGTH) || null;
}

// The engine-oil attribute selection (S15.5). One value per group, carried by
// `viscosidad`, `volumen` and `acea`. Shape only (A-5): a value of the right form
// is returned in its stored form whether or not the closed set holds it, and lists
// nothing when no product does. Absent, repeated, empty or of another form is
// null: malformed is ignored, never an error.

/** The selection of the three filter groups, in stored form. */
export type AttributeSelection = {
  /** Stored form '5W-30', or null. Not checked against the closed set. */
  viscosity: string | null;
  /** Integer millilitres 1..999999, or null. Not range-checked. */
  volumeMl: number | null;
  /** Stored token 'A3/B4' | 'C3', or null. Not checked against the closed set. */
  acea: string | null;
};

export const NO_ATTRIBUTE_SELECTION: AttributeSelection = Object.freeze({
  viscosity: null,
  volumeMl: null,
  acea: null,
});

const VISCOSITY_PARAM_FORMAT = /^(0|[1-9][0-9]?)w-([1-9][0-9]?)$/;
const VOLUME_PARAM_FORMAT = /^[1-9][0-9]{0,5}$/;
const ACEA_PARAM_FORMAT = /^(a[1-9]-b[1-9]|c[1-9])$/;

/** `?viscosidad` (`5w-30`) to its stored form (`5W-30`), or null. Never throws. */
export function parseViscosityParam(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string') return null;
  const match = VISCOSITY_PARAM_FORMAT.exec(value);
  return match ? `${match[1]}W-${match[2]}` : null;
}

/** `?volumen` (millilitres, `4500`) to an integer, or null. Never throws. */
export function parseVolumeParam(value: string | string[] | undefined): number | null {
  if (typeof value !== 'string' || !VOLUME_PARAM_FORMAT.test(value)) return null;
  return Number(value);
}

/** `?acea` (`a3-b4`, `c3`) to its stored token (`A3/B4`, `C3`), or null. Never throws. */
export function parseAceaParam(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string' || !ACEA_PARAM_FORMAT.test(value)) return null;
  return value.toUpperCase().replace('-', '/');
}

/** Stored viscosity grade to its URL value: `5W-30` to `5w-30`. */
export function viscosityParamValue(stored: string): string {
  return stored.toLowerCase();
}

/** Millilitres to their URL value: 4500 to `4500`. */
export function volumeParamValue(ml: number): string {
  return String(ml);
}

/** Stored ACEA token to its URL value: `A3/B4` to `a3-b4`. */
export function aceaParamValue(stored: string): string {
  return stored.toLowerCase().replace('/', '-');
}

// The shop filter (S19.12): `tienda`, the one parameter that takes several values. A value is a shop's
// slug (shops.slug, the admin's public key), never its id or its name. Shape only here: whether a slug
// names a public shop of the category is the reader's statement (AC 3).

/** The most `tienda` values a URL is read for; the rest are ignored (AC 4). */
export const MAX_SHOP_VALUES = 32;

function isShopSlug(value: string): boolean {
  return value.length <= SLUG_MAX && SLUG_PATTERN.test(value);
}

/**
 * `?tienda` (one or repeated) to the chosen slugs: each value must match the shop slug rule
 * (SLUG_PATTERN, at most SLUG_MAX). Malformed values are dropped and duplicates removed. The result is
 * sorted by code unit and cut to MAX_SHOP_VALUES (the alphabetically first); [] when none. Never throws.
 */
export function parseShopParam(value: string | string[] | undefined): readonly string[] {
  const values = value === undefined ? [] : typeof value === 'string' ? [value] : value;
  return [...new Set(values.filter((entry) => typeof entry === 'string' && isShopSlug(entry)))]
    .sort()
    .slice(0, MAX_SHOP_VALUES);
}

/** The loader's one stable argument: slugs joined by "," (a slug never holds one), or null for []. */
export function shopsArg(slugs: readonly string[]): string | null {
  return slugs.length === 0 ? null : slugs.join(',');
}

/** The inverse of shopsArg, for the reader: null or "" gives []. */
export function shopsFromArg(arg: string | null): string[] {
  return arg === null || arg === '' ? [] : arg.split(',');
}

/** The raw query of a category URL, in the shape Next gives a page (and toSearchParamsShape gives the check). */
export type CategorySearchParams = Partial<
  Record<
    'pagina' | 'marca' | 'orden' | 'viscosidad' | 'volumen' | 'acea' | 'tienda' | 'precio_desde' | 'precio_hasta',
    string | string[]
  >
>;

export type CategoryListingQuery = {
  page: number;
  brand: string | null;
  sort: CategorySort;
  attributes: AttributeSelection;
  /** The chosen shop slugs, parsed (parseShopParam); not yet checked against the category. */
  shops: readonly string[];
  /** The price range (S17.7): the range to apply, and what each field shows. */
  price: CategoryPriceQuery;
};

/** Every listing parameter of a category URL, each by its own parser. Never throws. */
export function parseCategoryListingQuery(params: CategorySearchParams): CategoryListingQuery {
  return {
    page: parsePageParam(params.pagina),
    brand: parseBrandParam(params.marca),
    sort: parseSortParam(params.orden),
    attributes: {
      viscosity: parseViscosityParam(params.viscosidad),
      volumeMl: parseVolumeParam(params.volumen),
      acea: parseAceaParam(params.acea),
    },
    shops: parseShopParam(params.tienda),
    price: parsePriceQuery(params.precio_desde, params.precio_hasta),
  };
}

/** The loader's positional arguments, in its order. */
export type CategoryPageArgs = readonly [
  slug: string,
  page: number,
  brand: string | null,
  sort: CategorySort,
  vehicleId: number | null,
  viscosity: string | null,
  volumeMl: number | null,
  acea: string | null,
  shops: string | null,
  priceFromCents: number | null,
  priceToCents: number | null,
];

/**
 * The getPublicCategoryPage arguments of a parsed query. Always all eleven, nulls
 * explicit, so every caller (the page, its metadata, the own path, the 404 check)
 * passes the same primitives and React cache() shares one read. The shops are one
 * string (shopsArg), never an array, and the range its two ends, never an object:
 * an array or an object is a new identity per call.
 */
export function categoryPageArgs(
  slug: string,
  query: CategoryListingQuery,
  vehicleId: number | null,
): CategoryPageArgs {
  return [
    slug,
    query.page,
    query.brand,
    query.sort,
    vehicleId,
    query.attributes.viscosity,
    query.attributes.volumeMl,
    query.attributes.acea,
    shopsArg(query.shops),
    query.price.range?.fromCents ?? null,
    query.price.range?.toCents ?? null,
  ];
}
