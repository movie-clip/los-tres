import 'server-only';

import { and, asc, desc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';

import { getDb } from '../../db/client';
import type { FilterSet } from '../../db/filter-sets';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import { hasEngineOilFilters } from '../category-attributes';
import { errorCode } from '../error-code';
import { isWellFormedSlug } from '../slug';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import {
  attributeSelectionWhere,
  compareOilColumns,
  oilRowColumns,
  perLitreOrder,
  perLitreRangeSql,
  readAttributeFacets,
} from './category-filters';
import { inPriceRange, pricedProductWhere } from './category-price';
import {
  brandSlug,
  categorySorts,
  DEFAULT_CATEGORY_SORT,
  NO_ATTRIBUTE_SELECTION,
  shopsFromArg,
  type AttributeSelection,
  type CategorySort,
} from './category-query';
import { readCategoryShops } from './category-shops';
import { readCategoryTrail, type PublicCategoryCrumb } from './category-trail';
import { indexableProductWhere } from './demo';
import {
  fitCountsSql,
  fitScope,
  groupRankSql,
  listedFitSql,
  listingGroupOf,
  type ListingGroup,
} from './fit-listing';
import { buildFilterGroups, type CategoryAttributeFilter } from './filter-groups';
import type { FitState } from './fit-state';
import {
  listingOffersSql,
  listingShops,
  lowestPublicOffer,
  type ListingOffer,
  type ListingOfferRow,
} from './listing-offers';
import { decideListing } from './listing-state';
import {
  bestPerLitreCents,
  perLitreRangeFigures,
  toOilDetail,
  toOilRow,
  type OilDetail,
  type OilRow,
} from './oil-row';
import { priceRangeOf, type PriceRange } from './price-range';
import { joinTextOfferSet, textColumns, textNameOrder, textOffer } from './product-text';
import { categoryShops, type CategoryShop } from './shop-strip';

export type { ListingGroup } from './fit-listing';
export type {
  CategoryAttributeFilter,
  CategoryFilterGroup,
  CategoryFilterOption,
} from './filter-groups';
export type { OilDetail, OilRow } from './oil-row';
export type { ListingOffer } from './listing-offers';
export type { CategoryShop } from './shop-strip';

// The backend/frontend contract for the category page (C-3, S11.4, S5.8, S15.5).
// The page formats; this returns integer cents, never a formatted amount. Every
// product it lists, and every brand it counts, is public by the one visibility
// scope, the same one the product page uses. With a selected car (S5.8) the
// fit of each product is computed inside the listing's own queries. On a
// category with the engine-oil filter set only (S18.4), the attribute selection
// (S15.5) narrows the listed set inside the same scope; elsewhere it is ignored.
// A row whose own category has that set carries its held attributes and
// per-litre figure (S17.2) as `oil`, and only there does the per-litre sort apply.
// The price range (S17.7) picks products by the lowest price their card shows; it
// never hides a line, moves "Más barata" or changes a per-litre figure.

export const CATEGORY_PAGE_SIZE = 24;

export type CategoryProductCard = {
  /** products.slug; link target /producto/<slug>. */
  slug: string;
  /** Never empty. */
  title: string;
  /** As received; null means render no brand line. */
  brand: string | null;
  /**
   * min(visible offers.price_cents). Integer > 0, EUR, IVA included. Equals
   * getPublicProductBySlug(slug).offers[0].priceCents for the same data.
   */
  lowestPriceCents: number;
  /**
   * lines.length: the visible offers. Integer >= 1. The same number the product
   * page shows as offers.length.
   */
  offerCount: number;
  /**
   * shopSpread(lines).shopCount: distinct shops over the same visible offers
   * (listingShops, listing-offers.ts). Integer >= 1 and <= offerCount. The same
   * number the product page shows as shopCount (S17.6, S19.6 AC 15, 35).
   */
  shopCount: number;
  /**
   * The shown lines (S19.12): every visible offer of the product with no shop
   * chosen (S19.6 AC 16), else the chosen shops' visible offers only; the product
   * page's order (price, shop name, offer id). isBestPrice is bestPriceFlags over
   * every visible offer (price and shop; D-4: never for one shop), decided before the partition, so a filter never moves it
   * (AC 30). With no shop chosen, length offerCount and lines[0].priceCents ===
   * lowestPriceCents.
   */
  lines: ListingOffer[];
  /**
   * shopSpread(shown lines).savingCents: the dearest shown shop's lowest price
   * minus the cheapest shown shop's (S19.6 AC 23, S19.12 AC 33). Integer cents
   * >= 0, a display figure only. Null exactly when fewer than two shops are
   * shown; 0 when their lowest prices are equal. With nothing hidden, today's.
   */
  savingCents: number | null;
  /** Distinct shops among the hidden lines (S19.12 AC 28); 0 when nothing is hidden. */
  hiddenShopCount: number;
  /**
   * Non-null iff some line is best and no shown line is (AC 32): the first hidden
   * line, in the lines' order, priced at lowestPriceCents. Null with no shop chosen.
   */
  cheapestHidden: { shopName: string; priceCents: number } | null;
  /** Every visible offer of the product has one price; true for one offer (AC 33). */
  samePrice: boolean;
  /** categories.slug of the product's own category; never null for a public product. */
  categorySlug: string;
  /** products.part_number as received, trimmed; null when null or blank. */
  partNumber: string | null;
  /**
   * Null exactly when the loader was called with `vehicleId === null`. With a
   * car: `fits` or `unknown` on the category page (never `no-fit-exact`; that
   * value is for search, S5.8).
   */
  fitGroup: ListingGroup | null;
  /**
   * The engine-oil data of the row (S17.2): the held viscosity, volume and ACEA
   * and the per-litre figure of `lowestPriceCents`. Null exactly when
   * the product's own category does not have the engine-oil filter set (A-4,
   * S18.4), whatever is stored.
   */
  oil: OilRow | null;
};

export type CategoryBrand = {
  /** brandSlug(...); matches /^[a-z0-9]+(-[a-z0-9]+)*$/, 1..64 chars, unique in the list. */
  slug: string;
  /**
   * Display text, never empty. Chosen by the public count of each merged group,
   * so a car never renames a chip.
   */
  label: string;
  /**
   * Without a car and with no attribute selection: public products of this brand
   * in the subtree, integer >= 1. With a car or (on a category with the engine-oil
   * filter set) an attribute selection: the ones of the whole subtree listed under the car and the
   * selection, whatever the selected brand and the sort, integer >= 0. With a price
   * range, the ones inside it, at the chosen shops' lowest price when a shop is
   * chosen (S17.7 AC 18). A chip at
   * 0 stays in the list so a URL brand whose products are all left out still
   * resolves.
   */
  productCount: number;
};

/**
 * The subtree always holds a public product: one that holds none is not found
 * (the loader returns null, S18.1 R6).
 * all-left-out: with a car, the listed set is empty and at least one public
 *   product of the subtree was left out for not fitting the car.
 * no-match: the listed set (after the brand filter and, on a category with the
 *   engine-oil filter set, the attribute selection) is empty.
 * shop-no-match (S19.12): the listed set is not empty, a valid shop is chosen
 *   and none of the listed products has a public offer of a chosen shop (with a
 *   price range, one whose lowest price among them is inside it).
 * price-no-match (S17.7 AC 49): the price range alone narrows the list and
 *   nothing is inside it.
 * results: otherwise. decideListing (listing-state.ts) is the one rule.
 */
export type CategoryListingState = 'results' | 'no-match' | 'all-left-out' | 'shop-no-match' | 'price-no-match';

export type CategoryFitCounts = {
  /** Listed set (after the brand filter and the attribute selection), each product once, across all pages. Integers >= 0. */
  fitsCount: number;
  unknownCount: number;
  /** Public products of the listed scope whose fit is no-fit; not listed. */
  leftOutCount: number;
};

/** S19.7: what the compare record needs beyond the card. Category page reader only. */
export type CardCompareFacts = {
  /**
   * The product's lowest public offer whatever the shop filter (AC 38, 50): the first SHOWN line priced at
   * lowestPriceCents when one exists, else the first line (all public offers, the lines' order: price, shop
   * name, offer id) at that price, which is then hidden by the filter. With no shop chosen: lines[0].
   * Never null for a listed product (the reader throws 'category: card without an offer' otherwise).
   */
  lowestOffer: { offerId: number; shopName: string };
  /** Tipo and Homologaciones (AC 41, 49). Null exactly when `oil` is null (S18.4). */
  oilDetail: OilDetail | null;
};
export type CategoryPageCard = CategoryProductCard & { compare: CardCompareFacts };

export type PublicCategoryPage = {
  /** categories.slug */
  slug: string;
  /** categories.name */
  name: string;
  /**
   * The category's ancestors, root first, the category itself excluded.
   * [] for a root category. Each links with categoryPath(slug) (page 1, no filter).
   */
  ancestors: PublicCategoryCrumb[];
  /** 1-based, the page returned. */
  page: number;
  /** >= 1; ceil(productCount / CATEGORY_PAGE_SIZE), exactly 1 when productCount is 0. */
  pageCount: number;
  /**
   * Public products in the listed set: the category and every descendant,
   * narrowed to the selected brand when there is one and, on a category with the
   * engine-oil filter set, to the attribute selection. With a car, only the ones that fit or are unknown
   * (`fit.fitsCount + fit.unknownCount`). With a chosen shop or a price range,
   * only the ones they list.
   */
  productCount: number;
  /** Public products in the whole subtree, whatever the brand and the car. */
  categoryProductCount: number;
  state: CategoryListingState;
  /**
   * The three counts of the listed scope with a car, zeros included; null
   * exactly when the loader was called with `vehicleId === null`. Invariant:
   * their sum equals the no-car `productCount` for the same slug, brand,
   * attribute selection and price range (D-10).
   */
  fit: CategoryFitCounts | null;
  /**
   * Length 0..CATEGORY_PAGE_SIZE; 0 only when state is not 'results'. With a
   * car, the cards that fit first, then the unknown ones, each in the chosen sort.
   */
  products: CategoryPageCard[];
  /**
   * The brands of the whole subtree, independent of the selected brand and the
   * sort: productCount desc, then label, then slug. Empty for an empty category.
   */
  brands: CategoryBrand[];
  /** The entry of `brands` whose slug is the brand argument; null if none or unknown. */
  selectedBrand: CategoryBrand | null;
  /**
   * The sort applied: the requested one when `sorts` offers it, else the
   * default, so never 'price-per-litre' off the engine-oil filter set (S17.2
   * AC 28, S18.4).
   */
  sort: CategorySort;
  /**
   * categorySorts(the category's filter set): the sorts the category offers, in
   * the select's order; always includes `sort` (S18.4). The page lists these.
   */
  sorts: readonly CategorySort[];
  /**
   * True when products.length >= 1 and every visible offer behind the listed
   * cards is from a demo feed. False when nothing is listed.
   */
  demoOnly: boolean;
  /**
   * True when the category subtree holds at least one public product with an
   * offer from a non-demo feed, whatever the brand. The same for every page
   * and every brand of the category. False means noindex.
   */
  indexable: boolean;
  /**
   * Null exactly when the category does not have the engine-oil filter set
   * (S18.4). With it never null, even with no group drawn (S15.5).
   */
  attributeFilter: CategoryAttributeFilter | null;
  /**
   * With the engine-oil filter set, the products of the listed set (after the brand and the
   * attribute selection; with a car, fits + unknown) that hold no volume, across
   * all pages, integer >= 0. With a price range, the ones inside it, as the chips
   * count them (S17.7 AC 24). Null exactly when the category does not have the
   * engine-oil filter set (S17.2 DL-9, D-31; S18.4). The per-litre sort note's yes or no;
   * the same whatever the sort.
   */
  withoutVolumeCount: number | null;
  /**
   * The public shops of the list (before the shop filter; after brand, attributes and car; all pages), in
   * the Tienda group's order (categoryShops, shop-strip.ts), then every chosen shop absent from the list at
   * 0. [] when the list has no public shop and nothing is chosen. The same on every page (S19.12). With a
   * price range, productCount tests each shop's own lowest price and cheapestCount the product's (S17.7 AC 21, 22).
   */
  shops: CategoryShop[];
  /** The applied price range (S17.7), from the loader's arguments: the one source for links and the chip. Null with none. */
  priceRange: PriceRange | null;
  /**
   * The lowest and the highest of the products' lowest public prices over the whole subtree, whatever the brand,
   * attributes, car, shops or range (S17.7 AC 27). Integer cents, minCents < maxCents: null when they are equal.
   */
  priceBounds: { minCents: number; maxCents: number } | null;
};

/**
 * `products.category_id` is in the category's subtree: the category and every
 * descendant at any depth. `UNION` (not `UNION ALL`) so a malformed parent
 * cycle terminates. The category id is a bound parameter.
 */
function inSubtree(categoryId: number): SQL {
  const subtree = sql`(
    with recursive subtree(id) as (
      select ${categoryId}::int
      union
      select child.id from ${categories} as child
      join subtree on child.parent_id = subtree.id
    )
    select id from subtree
  )`;
  return inArray(products.categoryId, subtree);
}

/** Locale-neutral label order: no language in code (D-8). */
function compareLabels(a: string, b: string): number {
  return a.localeCompare(b, 'und', { sensitivity: 'base' });
}

/**
 * `productCount` is the public count of the group; `listedCount` the one shown
 * on the chip (the same number without a car, fits + unknown with one).
 */
type BrandGroup = {
  normalised: string;
  label: string | null;
  productCount: number;
  listedCount: number;
};

/**
 * The brand list of the whole subtree from its per-brand_normalised groups.
 * Groups that share a slug merge into one chip with the counts summed; the
 * label is the one of the group with the larger public count, a tie going to
 * the smaller label, so a car never renames a chip. The chip order is by the
 * listed count. `values` maps a chip slug to the brand_normalised values behind it.
 */
function mergeBrands(groups: BrandGroup[]): {
  brands: CategoryBrand[];
  values: Map<string, string[]>;
} {
  type Merged = CategoryBrand & { labelGroupCount: number };
  const merged = new Map<string, Merged>();
  const values = new Map<string, string[]>();
  for (const group of groups) {
    const slug = brandSlug(group.normalised);
    if (slug === null) continue;
    const label = group.label?.trim() || group.normalised;
    const existing = merged.get(slug);
    if (existing === undefined) {
      merged.set(slug, {
        slug,
        label,
        productCount: group.listedCount,
        labelGroupCount: group.productCount,
      });
      values.set(slug, [group.normalised]);
      continue;
    }
    existing.productCount += group.listedCount;
    values.get(slug)?.push(group.normalised);
    if (
      group.productCount > existing.labelGroupCount ||
      (group.productCount === existing.labelGroupCount && compareLabels(label, existing.label) < 0)
    ) {
      existing.label = label;
      existing.labelGroupCount = group.productCount;
    }
  }
  const brands = [...merged.values()]
    .map(({ slug, label, productCount }) => ({ slug, label, productCount }))
    .sort(
      (a, b) =>
        b.productCount - a.productCount ||
        compareLabels(a.label, b.label) ||
        (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    );
  return { brands, values };
}

/** S19.7: a listed product always has a public offer; one without is a reader fault, not a card. */
function cardLowestOffer(lines: readonly ListingOfferRow[], chosen: ReadonlySet<number> | null) {
  const found = lowestPublicOffer(lines, chosen);
  if (found === null) throw new Error('category: card without an offer');
  return found;
}

type CardRow = {
  slug: string;
  title: string;
  brand: string | null;
  partNumber: string | null;
  lowestPriceCents: number;
  /** The visible offers, as listingOffersSql returns them; listingShops makes the card's lines and figures. */
  lines: ListingOfferRow[];
  categorySlug: string;
  categoryFilterSet: FilterSet;
  allDemo: boolean;
  fitGroup: ListingGroup | null;
  viscosity: string | null;
  volumeMl: number | null;
  acea: string[] | null;
  oilType: string | null;
  approvals: string[] | null;
};

/**
 * The brand groups of the whole subtree. With a car each group also carries the
 * count of its listed products (fits + unknown), and with an attribute selection
 * (a category with the engine-oil filter set, S15.5 D-4, S18.4) the count of those that also hold it; with neither
 * the two are equal. `pricedWhere` is the price range's condition, undefined with no
 * range: it narrows the listed count alone (S17.7).
 */
async function readBrandGroups(
  categoryId: number,
  vehicleId: number | null,
  attributeWhere: SQL | undefined,
  pricedWhere: SQL | undefined,
): Promise<BrandGroup[]> {
  const db = getDb();
  const narrowedWhere = and(attributeWhere, pricedWhere);
  const where = and(
    visibleProductWhere(),
    inSubtree(categoryId),
    isNotNull(products.brandNormalised),
  );
  const normalised = sql<string>`${products.brandNormalised}`;
  const label = sql<string | null>`mode() within group (order by ${products.brand})`;
  const publicCount = sql<number>`count(*)::int`;

  if (vehicleId === null && narrowedWhere === undefined) {
    const groups = await db
      .select({ normalised, label, productCount: publicCount })
      .from(products)
      .where(where)
      .groupBy(products.brandNormalised);
    return groups.map((group) => ({ ...group, listedCount: group.productCount }));
  }

  if (vehicleId === null) {
    return db
      .select({
        normalised,
        label,
        productCount: publicCount,
        listedCount: sql<number>`count(*) filter (where ${narrowedWhere})::int`,
      })
      .from(products)
      .where(where)
      .groupBy(products.brandNormalised);
  }

  const scope = fitScope(vehicleId, where);
  return db
    .select({
      normalised,
      label,
      productCount: publicCount,
      listedCount: sql<number>`count(*) filter (where ${and(listedFitSql(scope.fit), narrowedWhere)})::int`,
    })
    .from(products)
    .innerJoin(scope, eq(scope.id, products.id))
    .groupBy(products.brandNormalised);
}

/**
 * `fitScope` as a derived table PostgreSQL neither pulls up into the statement
 * that joins it nor pushes a `fit` condition into: DISTINCT ON (id) is never
 * flattened, and a condition on a column outside its key stays outside (ids are
 * unique, so it removes no row). Flattened, the fit state's CASE and its EXISTS
 * subplans were copied into every reference to `fit` (the count filters, WHERE,
 * GROUP BY, ORDER BY) and priced per joined offer row: the with-car card
 * statement cost 510,503 and the fit counts 169,542 on the 5,000 fixture, above
 * jit_above_cost, so each call was JIT-compiled (2.2 s). Fenced, the state is
 * computed once per product, as fit-listing.ts intends (order 07).
 */
function fencedFitScope(vehicleId: number, where: SQL | undefined) {
  const scope = fitScope(vehicleId, where);
  return getDb()
    .selectDistinctOn([scope.id], { id: scope.id, fit: scope.fit })
    .from(scope)
    .as('listed_scope');
}

/** The fits, unknown and left-out counts of the listed scope (after the brand filter). */
async function readFitCounts(
  categoryId: number,
  vehicleId: number,
  brandWhere: SQL | undefined,
): Promise<CategoryFitCounts> {
  const scope = fencedFitScope(
    vehicleId,
    and(visibleProductWhere(), inSubtree(categoryId), brandWhere),
  );
  const [row] = await getDb().select(fitCountsSql(scope.fit)).from(scope);
  return {
    fitsCount: row?.fitsCount ?? 0,
    unknownCount: row?.unknownCount ?? 0,
    leftOutCount: row?.leftOutCount ?? 0,
  };
}

async function readCategoryPage(
  slug: string,
  page: number,
  brand: string | null,
  requestedSort: CategorySort,
  vehicleId: number | null,
  requested: AttributeSelection,
  chosenSlugs: readonly string[],
  range: PriceRange | null,
): Promise<PublicCategoryPage | null> {
  const db = getDb();

  const [category] = await db
    .select({ id: categories.id, slug: categories.slug, name: categories.name, filterSet: categories.filterSet })
    .from(categories)
    .where(eq(categories.slug, slug))
    .limit(1);
  if (!category) return null;

  // A sort the category does not offer is an unknown value: the default (S17.2 AC 28).
  const sorts = categorySorts(category.filterSet);
  const sort = sorts.includes(requestedSort)
    ? requestedSort
    : DEFAULT_CATEGORY_SORT;

  // The attribute filter is a category's with the engine-oil filter set alone
  // (D-3, S18.4): anywhere else the selection is ignored, so the reads are
  // exactly those without it.
  const filtersAttributes = hasEngineOilFilters(category.filterSet);
  const selection = filtersAttributes ? requested : NO_ATTRIBUTE_SELECTION;
  const attributeWhere = filtersAttributes ? attributeSelectionWhere(selection) : undefined;
  // The range as the chips test it (S17.7 D-35). It validates the chosen slugs itself, so no read waits for the shops'.
  const pricedWhere = range === null ? undefined : pricedProductWhere(inSubtree(category.id), range, chosenSlugs);

  // The shop read (S19.12, statement S): the strip over the list, the chosen shops it validates and the
  // shown counts. It needs the brand's condition, so with a brand argument it waits for the brand groups;
  // without one it starts with the first batch, so it adds no serial step (05-design § Order of execution).
  const readShops = (brandWhere: SQL | undefined) =>
    readCategoryShops(inSubtree(category.id), and(brandWhere, attributeWhere), vehicleId, chosenSlugs, range);
  const earlyShops = brand === null ? readShops(undefined) : null;

  const [[counted], brandGroups, trail, earlyShopsRead] = await Promise.all([
    db
      .select({
        productCount: sql<number>`count(*)::int`,
        // "Mejor €/L" over the whole listing for the car, before brand and selection (S19.6 D-4): one InitPlan.
        perLitreRange: perLitreRangeSql(inSubtree(category.id), vehicleId),
        // A public product with a non-demo offer in the subtree, whatever the brand (S19.12: an uncorrelated
        // InitPlan here rather than a statement of its own; a count filter cost 28,587 to 87,852 instead).
        indexable: sql<boolean>`exists (${db
          .select({ one: sql`1` })
          .from(products)
          .where(and(visibleProductWhere(), indexableProductWhere(), inSubtree(category.id)))})`,
      })
      .from(products)
      .where(and(visibleProductWhere(), inSubtree(category.id))),
    readBrandGroups(category.id, vehicleId, attributeWhere, pricedWhere),
    readCategoryTrail(category.id),
    earlyShops,
  ]);
  const categoryProductCount = counted?.productCount ?? 0;
  // S18.1 R6: a category or group whose subtree holds no public product is not
  // found, whatever the page, brand, sort, selection or car. The proxy's
  // missing-page read calls this same loader, so both answer from here.
  if (categoryProductCount === 0) return null;
  const indexable = counted?.indexable === true;
  const bestPerLitre = bestPerLitreCents(perLitreRangeFigures(counted?.perLitreRange ?? null));
  const { brands, values } = mergeBrands(brandGroups);
  const selectedBrand =
    brand === null ? null : (brands.find((entry) => entry.slug === brand) ?? null);

  // The one point where a brand argument is resolved (US-17.5): a chip narrows
  // the set to the brand_normalised values behind it, and a brand argument that
  // names no chip is no brand, so every read below is the one without it.
  const brandWhere: SQL | undefined =
    selectedBrand === null
      ? undefined
      : inArray(products.brandNormalised, values.get(selectedBrand.slug) ?? []);

  type ListRead = {
    productCount: number;
    fit: CategoryFitCounts | null;
    attributeFilter: CategoryAttributeFilter | null;
    withoutVolumeCount: number | null;
  };
  const readList = async (): Promise<ListRead> => {
    if (filtersAttributes) {
      // One facets statement: the groups, the narrowed count and, with a car, the
      // fit counts (05-design D-6).
      const read = await readAttributeFacets(
        inSubtree(category.id),
        brandWhere,
        selection,
        vehicleId,
        pricedWhere,
      );
      return {
        productCount: read.productCount,
        fit: read.fit,
        withoutVolumeCount: read.withoutVolumeCount,
        attributeFilter: buildFilterGroups(read.facets, selection),
      };
    }
    // With a range the shop read has counted the list already (`ranged`), so no statement here.
    if (range !== null) return { productCount: 0, fit: null, attributeFilter: null, withoutVolumeCount: null };
    if (vehicleId === null) {
      if (brandWhere === undefined) {
        return { productCount: categoryProductCount, fit: null, attributeFilter: null, withoutVolumeCount: null };
      }
      const [filtered] = await db
        .select({ productCount: sql<number>`count(*)::int` })
        .from(products)
        .where(and(visibleProductWhere(), inSubtree(category.id), brandWhere));
      return { productCount: filtered?.productCount ?? 0, fit: null, attributeFilter: null, withoutVolumeCount: null };
    }
    // The listed set under a car: what fits and what is unknown. The left-out
    // ones are counted, never listed.
    const counts = await readFitCounts(category.id, vehicleId, brandWhere);
    return {
      productCount: counts.fitsCount + counts.unknownCount,
      fit: counts,
      attributeFilter: null,
      withoutVolumeCount: null,
    };
  };
  const [listRead, shopsRead] = await Promise.all([readList(), earlyShopsRead ?? readShops(brandWhere)]);
  const { attributeFilter, withoutVolumeCount } = listRead;

  // The counts and the pages describe the list as the shops and the range narrow it (D-4, S17.7 AC 17).
  const listCounts = { productCount: listRead.productCount, fit: listRead.fit };
  const { state, productCount, fit } = decideListing({
    ranged: range !== null,
    base: shopsRead.ranged?.base ?? listCounts,
    unshopped: shopsRead.ranged?.unshopped ?? listCounts,
    shown: shopsRead.shown,
    narrowed: selectedBrand !== null || attributeWhere !== undefined || vehicleId !== null,
  });
  const pageCount = Math.max(1, Math.ceil(productCount / CATEGORY_PAGE_SIZE));
  if (page > pageCount) return null;

  // The shop filter of the cards (S19.12 order B): the validated chosen ids, only when a valid shop is
  // chosen. Inside the reader only; the page never sees an id.
  const chosenIds = shopsRead.shown === null ? null : shopsRead.chosenIds;
  const lowestPrice = sql<number>`min(${offers.priceCents})::int`;
  // The price sorts' figure (D5, D-10): the lowest offer among the chosen shops, so a hidden shop's price
  // never places a product. lowestPrice stays the card's figure, the per-litre figure and the per-litre order.
  const shownPrice =
    chosenIds === null
      ? lowestPrice
      : sql<number>`min(${offers.priceCents}) filter (where ${inArray(shops.id, chosenIds)})`;
  // Every order ends on products.id, so pages never repeat or skip a product.
  // Name order is the shown title (S7.7) in the ICU root collation: no
  // language, accents and case ignored at the primary level (D-8, D-11). Per
  // litre: rows with a volume by the exact ratio, then the rest by price
  // (S17.2 § Sort).
  const order =
    sort === 'price-desc'
      ? [desc(shownPrice), asc(products.id)]
      : sort === 'name'
        ? [textNameOrder(), asc(products.id)]
        : sort === 'price-per-litre'
          ? [...perLitreOrder(lowestPrice), asc(products.id)]
          : [asc(shownPrice), asc(products.id)];
  // A product with no public offer of a chosen shop is not listed (AC 27). The range tests the figure the price
  // sorts order by (S17.7 AC 11, 12, 16), and a null one is never inside it.
  const shownHaving =
    range !== null ? inPriceRange(shownPrice, range) : chosenIds === null ? undefined : sql`${shownPrice} is not null`;
  // Page first, then lines (S19.6 § Statement plan): the grouped card statement is the derived table
  // page_cards, limited and offset as before, with its rank in the same order; the lines subquery runs in
  // the select above it, so once per card of the page and never for a skipped row.
  const cardColumns = {
    id: products.id,
    slug: products.slug,
    title: textColumns.title.as('title'),
    brand: products.brand,
    partNumber: products.partNumber,
    lowestPriceCents: sql<number>`min(${offers.priceCents})::int`.as('lowest_price_cents'),
    categorySlug: sql<string>`${categories.slug}`.as('category_slug'),
    // The row's own category decides its oil data (S18.4), read from the join it already has.
    categoryFilterSet: categories.filterSet,
    allDemo: sql<boolean>`bool_and(${feeds.isDemo})`.as('all_demo'),
    ...oilRowColumns,
    // S19.7: Tipo and Homologaciones for the compare record, on the same statement.
    ...compareOilColumns,
  };
  const rankOf = (terms: SQL[]) => sql<number>`row_number() over (order by ${sql.join(terms, sql`, `)})`.as('card_rank');
  const listedWhere = and(brandWhere, attributeWhere);
  let rows: CardRow[] = [];
  if (productCount > 0) {
    let pageCards;
    if (vehicleId === null) {
      pageCards = db
        .select({ ...cardColumns, fit: sql<FitState | null>`null::text`.as('fit'), rank: rankOf(order) })
        .from(offers)
        .innerJoin(products, eq(offers.productId, products.id))
        .innerJoin(feeds, eq(offers.feedId, feeds.id))
        .innerJoin(shops, eq(feeds.shopId, shops.id))
        .innerJoin(categories, eq(products.categoryId, categories.id))
        .innerJoin(textOffer, joinTextOfferSet())
        .where(and(visibleProductWhere(), visibleOfferWhere(), inSubtree(category.id), listedWhere))
        .groupBy(products.id, categories.id, textOffer.id)
        .having(shownHaving)
        .orderBy(...order)
        .limit(CATEGORY_PAGE_SIZE)
        .offset((page - 1) * CATEGORY_PAGE_SIZE)
        .as('page_cards');
    } else {
      // Fits first, then unknown, each in the chosen sort; no-fit is not listed.
      const scope = fencedFitScope(
        vehicleId,
        and(visibleProductWhere(), inSubtree(category.id), listedWhere),
      );
      const carOrder = [groupRankSql(scope.fit), ...order];
      pageCards = db
        .select({ ...cardColumns, fit: sql<FitState | null>`${scope.fit}`.as('fit'), rank: rankOf(carOrder) })
        .from(offers)
        .innerJoin(products, eq(offers.productId, products.id))
        .innerJoin(feeds, eq(offers.feedId, feeds.id))
        .innerJoin(shops, eq(feeds.shopId, shops.id))
        .innerJoin(categories, eq(products.categoryId, categories.id))
        .innerJoin(scope, eq(scope.id, products.id))
        .innerJoin(textOffer, joinTextOfferSet())
        .where(
          and(
            visibleProductWhere(),
            visibleOfferWhere(),
            inSubtree(category.id),
            listedWhere,
            listedFitSql(scope.fit),
          ),
        )
        .groupBy(products.id, categories.id, scope.fit, textOffer.id)
        .having(shownHaving)
        .orderBy(...carOrder)
        .limit(CATEGORY_PAGE_SIZE)
        .offset((page - 1) * CATEGORY_PAGE_SIZE)
        .as('page_cards');
    }
    const read = await db
      .select({
        slug: pageCards.slug,
        title: pageCards.title,
        brand: pageCards.brand,
        partNumber: pageCards.partNumber,
        lowestPriceCents: pageCards.lowestPriceCents,
        categorySlug: pageCards.categorySlug,
        categoryFilterSet: pageCards.categoryFilterSet,
        allDemo: pageCards.allDemo,
        viscosity: pageCards.viscosity,
        volumeMl: pageCards.volumeMl,
        acea: pageCards.acea,
        oilType: pageCards.oilType,
        approvals: pageCards.approvals,
        fit: pageCards.fit,
        lines: listingOffersSql(pageCards.id),
      })
      .from(pageCards)
      .orderBy(asc(pageCards.rank));
    rows = read.map(({ fit: state, ...row }) => ({
      ...row,
      fitGroup: vehicleId === null || state === null ? null : listingGroupOf(state),
    }));
  }

  const chosenSet = chosenIds === null ? null : new Set(chosenIds);
  const { bounds } = shopsRead;
  return {
    slug: category.slug,
    name: category.name,
    ancestors: trail.slice(0, -1),
    page,
    pageCount,
    productCount,
    categoryProductCount,
    state,
    fit,
    products: rows.map((row) => ({
      slug: row.slug,
      title: row.title,
      brand: row.brand,
      lowestPriceCents: row.lowestPriceCents,
      ...listingShops(row.lines, chosenSet),
      categorySlug: row.categorySlug,
      partNumber: row.partNumber?.trim() || null,
      fitGroup: row.fitGroup,
      oil: toOilRow(row.categoryFilterSet, row.lowestPriceCents, row, bestPerLitre),
      compare: {
        lowestOffer: cardLowestOffer(row.lines, chosenSet),
        oilDetail: toOilDetail(row.categoryFilterSet, row),
      },
    })),
    brands,
    selectedBrand,
    sort,
    sorts,
    demoOnly: rows.length > 0 && rows.every((row) => row.allDemo),
    indexable,
    attributeFilter,
    withoutVolumeCount,
    shops: categoryShops(shopsRead.strip, shopsRead.chosen),
    priceRange: range,
    priceBounds: bounds !== null && bounds.minCents < bounds.maxCents ? bounds : null,
  };
}

/**
 * One page of the public products of a category, or `null` for: a malformed
 * slug (rejected before any query), an unknown slug, or a page past the last
 * (of the listed set, so after the brand filter and, with a car, after the
 * left-out products). `page` is an integer >= 1 (see parsePageParam); it is not
 * clamped here. `brand` is a brand slug or null (see parseBrandParam); one that
 * names no brand of the category is no brand: the listing is the one without
 * it (US-17.5).
 *
 * `viscosity`, `volumeMl` and `acea` are the attribute selection (S15.5; see
 * parseCategoryListingQuery and categoryPageArgs, the one way callers build
 * them). They narrow the listed set, and so the page count and the past-the-last
 * decision, on a category with the engine-oil filter set only (S18.4); on any
 * other category they are ignored and
 * `attributeFilter` is null.
 *
 * `shops` is the shop filter (S19.12): shopsArg(parseShopParam(tienda)), the
 * chosen slugs sorted and joined by ",", or null. Only the slugs that name a
 * public shop of the subtree count (AC 3); the others are ignored as if absent.
 * With a valid one, productCount, pageCount and fit describe the list narrowed to
 * the chosen shops, and the past-the-last decision follows it. `shops` (the strip)
 * never follows it.
 *
 * `priceFromCents` and `priceToCents` are the two ends of the price range (S17.7),
 * integer cents, inclusive, the lowest first, null for no limit; both null is no
 * range. A product is listed when the lowest price its card shows is inside it
 * (over all public shops, or the chosen ones), so productCount, pageCount, fit, the
 * chips' and the strip's counts and the past-the-last decision follow it.
 *
 * `vehicleId` is `selectedVehicleId(car)`: the id of a selected car, else null.
 * With null the listing, the counts and the cards are exactly the no-car ones,
 * `fit` is null and every `fitGroup` is null. With an id the listing holds the
 * products that fit the car, then the unknown ones, and drops the products
 * known not to fit (see CategoryFitCounts).
 *
 * Positional primitive arguments on purpose: React cache() memoises by
 * argument identity, so the page and generateMetadata share one read.
 *
 * A database failure logs `category: failed (<code>)` and throws a fixed error
 * with no cause: Drizzle's own message embeds the bound parameters, the vehicle
 * id among them (guardrail 5).
 */
export async function getPublicCategoryPage(
  slug: string,
  page: number,
  brand: string | null,
  sort: CategorySort,
  vehicleId: number | null = null,
  viscosity: string | null = null,
  volumeMl: number | null = null,
  acea: string | null = null,
  shops: string | null = null,
  priceFromCents: number | null = null,
  priceToCents: number | null = null,
): Promise<PublicCategoryPage | null> {
  if (!isWellFormedSlug(slug)) return null;
  try {
    return await readCategoryPage(
      slug,
      page,
      brand,
      sort,
      vehicleId,
      { viscosity, volumeMl, acea },
      shopsFromArg(shops),
      priceRangeOf(priceFromCents, priceToCents),
    );
  } catch (error) {
    // The Postgres code lives on the cause of Drizzle's wrapper. Never the message.
    console.error(
      `category: failed (${errorCode(error instanceof Error && error.cause !== undefined ? error.cause : error)})`,
    );
    throw new Error('category: failed');
  }
}
