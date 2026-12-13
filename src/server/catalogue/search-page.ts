import 'server-only';

import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder, type PgSelect } from 'drizzle-orm/pg-core';

import { getDb } from '../../db/client';
import type { FilterSet } from '../../db/filter-sets';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import { errorCode } from '../error-code';
import { normalizePartNumber } from '../matching';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { oilRowColumns } from './category-filters';
import type { CategoryBrand, CategoryFitCounts, CategoryProductCard } from './category-page';
import { shopsFromArg } from './category-query';
import { fencedFitScope, groupRankSql, listedFitSql, type ListingGroup } from './fit-listing';
import type { FitState } from './fit-state';
import { listingOffersSql, listingShops, type ListingOfferRow } from './listing-offers';
import { toOilRow, type HeldOilAttributes } from './oil-row';
import { joinTextOfferSet, textColumns, textMatchIdsSql, textNameOrder, textOffer } from './product-text';
import {
  resolveSearchChoice,
  SEARCH_PAGE_SIZE,
  searchBrands,
  searchOutcome,
  type SearchChoice,
  type SearchOutcome,
} from './search-choice';
import { readSearchFacets, readSearchList, type SearchFacets } from './search-counts';
import { DEFAULT_SEARCH_SORT, type SearchPageArgs, type SearchSort } from './search-listing-query';
import { eanCandidate } from './search-query';
import { distinctShopCountSql, lowestPriceShopNameSql } from './shop-count';
import { categoryShops, type CategoryShop } from './shop-strip';

// The backend/frontend contract for the search page (S5.4, S5.8, S17.8). The list
// statement decides the choice, the count and the state (search-counts.ts, then
// search-choice.ts); the grouped card query follows it, or runs beside it under a
// shop choice alone, and the chips' counts run beside them, all through the one visibility scope; this file names no visibility
// flag. Integer cents, no
// formatting. No term, URL, query string or vehicle id is ever logged
// (guardrail 5).

export { SEARCH_PAGE_SIZE };

/** The same card the category page lists; fields keep their documented meanings. */
export type SearchResultCard = CategoryProductCard;

/**
 * The four counts of a search under a car, zeros included. fitsCount, unknownCount
 * and leftOutCount keep their meaning on the category page (leftOutCount: no-fit
 * products matched by text only; not listed). `exactNoFitCount` is the no-fit
 * products listed through the exact EAN or part-number rule (D-1); a product is in
 * exactly one of the four, so they sum to the no-car `productCount` of the term.
 */
export type SearchFitCounts = CategoryFitCounts & {
  exactNoFitCount: number;
};

/** The filter data of a term that has results (S17.8): shared by `results` and `filter-empty`. */
export type SearchFilters = {
  /** The sort asked for; one search does not offer was already read as the default. */
  sort: SearchSort;
  /** Results of the term (listed products) before any brand or shop filter. Integer >= 1. */
  termProductCount: number;
  /**
   * The brands of the results of the term, each with its number of results, whatever brand or shop is
   * chosen: count descending, label, slug. [] when every result is brandless.
   */
  brands: CategoryBrand[];
  /** The validated brand, an entry of `brands`; null for none and for a value that is no choice (AC 21). */
  selectedBrand: CategoryBrand | null;
  /**
   * The shops of the results of the term (of the chosen brand), each with the distinct products it
   * sells, whatever shop is chosen, then the chosen ones absent from them at 0. Search has no shop
   * strip, so `cheapestCount` is always 0 and `cheapestTag` null.
   */
  shops: CategoryShop[];
};

/**
 * empty-query: no term, no database read.
 * no-results: the term matched no public product (a hidden-only match counts).
 * all-left-out: with a car, page 1 only: public products match, none is listed
 *   (every one is a no-fit product reached by text only).
 * filter-empty (S17.8): page 1 only: the term has results and the validated brand
 *   and shops together leave none. Answers 200.
 * results: otherwise; `page` is between 1 and `pageCount`.
 */
export type PublicSearchPage =
  | { state: 'empty-query'; term: '' }
  | { state: 'no-results'; term: string }
  | {
      state: 'all-left-out';
      term: string;
      /** >= 1: the public matches, all left out for not fitting the car. */
      leftOutCount: number;
    }
  | ({ state: 'filter-empty'; term: string } & SearchFilters)
  | ({
      state: 'results';
      /** The cleaned term, echoed for the field, the count line and the title. */
      term: string;
      /** >= 1, <= pageCount. */
      page: number;
      /** >= 1. */
      pageCount: number;
      /**
       * >= 1; public matches only, after the brand and the shops. With a car, the listed ones: fits, unknown and
       * the exact-code no-fit (`fit.fitsCount + fit.unknownCount + fit.exactNoFitCount`).
       */
      productCount: number;
      /**
       * 1..SEARCH_PAGE_SIZE. Without a car, in the order of `sort`. With a car, the
       * fits first, then the unknown, then the exact-code no-fit, each in the order
       * of `sort`.
       */
      products: SearchResultCard[];
      /** True when every visible offer behind the cards on this page is from a demo feed. */
      demoOnly: boolean;
      /**
       * The four counts across all pages, all under the chosen brand and shops, left-out included; null
       * exactly when the loader was called with `vehicleId === null`.
       */
      fit: SearchFitCounts | null;
    } & SearchFilters);

/** The group of a listed search card: a no-fit one is listed only by an exact code. */
function searchGroupOf(fit: FitState, exact: boolean): ListingGroup {
  if (fit !== 'no-fit') return fit;
  // The query lists a no-fit product only when it is an exact code match; one
  // reaching here without it is a fault, not a group to invent.
  if (!exact) throw new Error('search-page: no-fit card without an exact code');
  return 'no-fit-exact';
}

type CardFields = Pick<SearchResultCard, 'slug' | 'title' | 'brand' | 'lowestPriceCents' | 'categorySlug'> & {
  partNumber: string | null;
  categoryFilterSet: FilterSet;
  lines: ListingOfferRow[];
} & HeldOilAttributes;

/** `chosen` is the validated shop ids, null for none: it picks the lines shown and moves no best flag (AC 33 to 37). */
function toCard(row: CardFields, fitGroup: ListingGroup | null, chosen: ReadonlySet<number> | null): SearchResultCard {
  return {
    slug: row.slug,
    title: row.title,
    brand: row.brand,
    lowestPriceCents: row.lowestPriceCents,
    // The lines and the figures from the lines only (S19.6): the product page's rules, in listing-offers.ts.
    ...listingShops(row.lines, chosen),
    categorySlug: row.categorySlug,
    partNumber: row.partNumber?.trim() || null,
    fitGroup,
    // No "Mejor €/L" on search (S19.6 AC 11): no best figure is passed.
    oil: toOilRow(row.categoryFilterSet, row.lowestPriceCents, row),
  };
}

/**
 * One page of the public products matching `term`, or `null` (answer 404) for
 * a page past the last, or page 2 and beyond of a term with no public match, or,
 * with a car, of a term whose matches are all left out. `term` is parseSearchTerm
 * output and `page` is parsePageParam output; neither is clamped here. An empty
 * term answers `empty-query` whatever the page.
 *
 * Three routes, OR'd, one row per product: text (every word, in the shown
 * title stemmed or in the brand unstemmed, see textMatchIdsSql), exact EAN, and
 * exact normalised part number. Default order: an EAN or part-number match first,
 * then the lowest visible price, then products.id; `sort` (searchOrder) replaces it.
 *
 * `vehicleId` is `selectedVehicleId(car)`: the id of a selected car, else null.
 * With null the search is exactly the no-car one: `fit` is null and every
 * `fitGroup` is null. With an id the results are the products that fit, then the
 * unknown ones, then the no-fit ones matched by an exact EAN (8 or 13 digits) or
 * an exact normalised part number (D-1); a no-fit product reached by text only is
 * left out and counted. Inside each group the order of `sort` holds. The exception
 * is an OR inside a scope already limited to public products and visible offers.
 *
 * `brand`, `sort` and `shops` (S17.8) are parseSearchListingQuery output, `shops` as
 * one shopsArg string. A brand or a shop is a choice only when a result of the term
 * holds it; any other value, unknown, hidden or of a left-out product only, leaves
 * no trace: the answer equals the one without it (AC 21, 22). A page past the last
 * of the filtered list is null too. `sort` orders the results and changes nothing else;
 * under a shop choice a product's place comes from its lowest price among the chosen shops.
 *
 * Positional primitive arguments on purpose: React cache() memoises by
 * argument identity, so the page and generateMetadata share one read. Callers in
 * src build them with searchPageArgs.
 *
 * A database failure, the fit and the count reads included, logs `search: failed
 * (<code>)` once and throws a fixed error with no cause: Drizzle's own message
 * embeds the bound term and the vehicle id.
 */
export async function getPublicSearchPage(
  term: string,
  page: number,
  vehicleId: number | null = null,
  brand: string | null = null,
  sort: SearchSort = DEFAULT_SEARCH_SORT,
  shops: string | null = null,
): Promise<PublicSearchPage | null> {
  if (term === '') return { state: 'empty-query', term: '' };

  const matched = termMatch(term);
  const requestedShops = shopsFromArg(shops);

  try {
    const list = decideSearch(matched, page, vehicleId, brand, shops);
    // Every started read is inside this one Promise.all: a read started here and awaited later
    // would, on failing in between, be an unhandled rejection, whose printed message holds the
    // term (AC 54). The cards wait for the list, which says what is valid, except with shops requested
    // and no brand: then they run beside it (earlyCards), three reads at once. The counts run beside
    // them all, and wait only for the brand they are narrowed by (D-15).
    const [{ choice, outcome }, cards, facets] = await Promise.all([
      list,
      brand === null && requestedShops.length > 0
        ? earlyCards(list, matched, page, vehicleId, requestedShops, sort)
        : list.then((read) => cardsAfterList(read, matched, page, vehicleId, sort)),
      brand === null
        ? readSearchFacets(matched, vehicleId, null)
        : list.then((read) =>
            read.outcome?.state === 'results' || read.outcome?.state === 'filter-empty'
              ? readSearchFacets(matched, vehicleId, read.choice.brand?.values ?? null)
              : null,
          ),
    ]);

    if (outcome === null) return null;
    if (outcome.state === 'no-results') return { state: 'no-results', term };
    if (outcome.state === 'all-left-out') return { state: 'all-left-out', term, leftOutCount: outcome.leftOutCount };
    if (facets === null) throw new Error('search-page: no counts for a term with results');
    const filters = toFilters(choice, facets, sort);
    if (outcome.state === 'filter-empty') return { state: 'filter-empty', term, ...filters };
    if (cards === null) {
      // Only if the data changed between the two reads.
      if (page !== 1) return null;
      const hasChoice = choice.brand !== null || choice.shops.length > 0;
      return hasChoice ? { state: 'filter-empty', term, ...filters } : { state: 'no-results', term };
    }
    const { listed, ...fit } = choice.filtered;
    return {
      state: 'results',
      term,
      page,
      pageCount: outcome.pageCount,
      productCount: listed,
      products: cards.products,
      demoOnly: cards.demoOnly,
      fit: vehicleId === null ? null : fit,
      ...filters,
    };
  } catch (error) {
    searchFailed(error);
  }
}

/**
 * Whether getPublicSearchPage answers null (404) for the same arguments: the same list statement and
 * the same searchOutcome, with no card and no chip count read (S17.8 AC 42). Fails as the page does.
 */
export async function isSearchPageMissing(
  ...[term, page, vehicleId, brand, , shops]: SearchPageArgs
): Promise<boolean> {
  if (term === '') return false;
  try {
    return (await decideSearch(termMatch(term), page, vehicleId, brand, shops)).outcome === null;
  } catch (error) {
    searchFailed(error);
  }
}

type SearchDecision = { choice: SearchChoice; outcome: SearchOutcome | null };
type SearchCards = { products: SearchResultCard[]; demoOnly: boolean };

/** The list statement, the choice it validates and the state of the page. */
async function decideSearch(
  matched: TermMatch,
  page: number,
  vehicleId: number | null,
  brand: string | null,
  shops: string | null,
): Promise<SearchDecision> {
  const choice = resolveSearchChoice(await readSearchList(matched, vehicleId, brand, shopsFromArg(shops)), brand);
  return { choice, outcome: searchOutcome(choice, page) };
}

/** The panel's data. A chosen value the counts do not hold (data changed between the reads) is added at 0. */
function toFilters(choice: SearchChoice, facets: SearchFacets, sort: SearchSort): SearchFilters {
  const brands = searchBrands(facets.brands);
  let selectedBrand: CategoryBrand | null = null;
  if (choice.brand !== null) {
    const { slug, values } = choice.brand;
    selectedBrand = brands.find((entry) => entry.slug === slug) ?? null;
    if (selectedBrand === null) {
      selectedBrand = { slug, label: values[0], productCount: 0 };
      brands.push(selectedBrand);
    }
  }
  return {
    sort,
    termProductCount: choice.term.listed,
    brands,
    selectedBrand,
    // Slugs and names only: no shop id leaves the loader.
    shops: categoryShops(facets.shops, choice.shops.map(({ slug, name }) => ({ slug, name }))),
  };
}

/** The cards of the validated choice, read once the list has said what is valid; null when the page shows none. */
async function cardsAfterList(
  { choice, outcome }: SearchDecision,
  matched: TermMatch,
  page: number,
  vehicleId: number | null,
  sort: SearchSort,
): Promise<SearchCards | null> {
  if (outcome?.state !== 'results') return null;
  const shopSlugs = choice.shops.map((shop) => shop.slug);
  return toCards(await readCardRows(matched, page, vehicleId, choice.brand?.values ?? null, shopSlugs, sort), choice);
}

/**
 * The same cards when shops are requested and no brand is: started beside the list and narrowed by the
 * requested shops, not the validated ones (07-design § Fallback). Exact when at least one is a choice,
 * since one that is not sells no listed product of the term. When none is, the cards are read again with
 * no shop. The caller holds `list` in its Promise.all; a failure of either read rejects this one too.
 */
async function earlyCards(
  list: Promise<SearchDecision>,
  matched: TermMatch,
  page: number,
  vehicleId: number | null,
  requestedShops: readonly string[],
  sort: SearchSort,
): Promise<SearchCards | null> {
  const rows = await readCardRows(matched, page, vehicleId, null, requestedShops, sort);
  const decision = await list;
  if (decision.choice.shops.length === 0) return cardsAfterList(decision, matched, page, vehicleId, sort);
  return decision.outcome?.state === 'results' ? toCards(rows, decision.choice) : null;
}

/** The cards of the rows, with the lines of the validated shops; null when none is there. */
function toCards(rows: readonly CardRow[], choice: SearchChoice): SearchCards | null {
  const chosen = choice.shops.length === 0 ? null : new Set(choice.shops.map((shop) => shop.id));
  // A row with no line of a validated shop: only if the data changed between the list and an early read.
  const shown = chosen === null ? rows : rows.filter((row) => row.lines.some((line) => chosen.has(line.shopId)));
  if (shown.length === 0) return null;
  return {
    products: shown.map((row) => toCard(row, row.fitGroup, chosen)),
    demoOnly: shown.every((row) => row.allDemo),
  };
}

type CardRow = CardFields & { allDemo: boolean; fitGroup: ListingGroup | null };

/**
 * The card rows of one page of the filtered list. `brandValues` narrows the match; `shopSlugs` keeps the
 * products one of them has a public offer of (AC 38), [] for every product.
 */
async function readCardRows(
  { match: termMatched, tier, exact }: TermMatch,
  page: number,
  vehicleId: number | null,
  brandValues: readonly string[] | null,
  shopSlugs: readonly string[],
  sort: SearchSort,
): Promise<CardRow[]> {
  const db = getDb();
  const match =
    brandValues === null ? termMatched : sql`${termMatched} and ${inArray(products.brandNormalised, [...brandValues])}`;
  // The price that places a product: the lowest among the chosen shops, so a hidden shop's price never
  // does (AC 28). The card's own price stays lowestPriceSql, over every public shop.
  const byShop = shopSlugs.length > 0;
  const shownPrice = byShop
    ? sql<number>`min(${offers.priceCents}) filter (where ${inArray(shops.slug, [...shopSlugs])})`
    : lowestPriceSql();
  const shownHaving = byShop ? sql`${shownPrice} is not null` : undefined;
  const order = searchOrder(sort, tier, shownPrice);
  // Page first, then lines (S19.6 § Statement plan): the card statement is the derived table page_cards,
  // limited and offset as before, with its rank in the same order; the lines run above it, once per card.
  const cardColumns = {
    id: products.id,
    slug: products.slug,
    title: textColumns.title.as('title'),
    brand: products.brand,
    partNumber: products.partNumber,
    lowestPriceCents: lowestPriceSql().as('lowest_price_cents'),
    categorySlug: sql<string>`${categories.slug}`.as('category_slug'),
    // The row's own category decides its oil data (S18.4), from the join it already has.
    categoryFilterSet: categories.filterSet,
    allDemo: sql<boolean>`bool_and(${feeds.isDemo})`.as('all_demo'),
    // The engine-oil row data (S17.2 D-7).
    ...oilRowColumns,
  };
  if (vehicleId === null) {
    const pageCards = noCarCards(
      db.select({ ...cardColumns, rank: rankSql(order) }).from(offers).$dynamic(),
      match,
      order,
      shownHaving,
    )
      .limit(SEARCH_PAGE_SIZE)
      .offset((page - 1) * SEARCH_PAGE_SIZE)
      .as('page_cards');
    const rows = await db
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
        lines: listingOffersSql(pageCards.id),
      })
      .from(pageCards)
      .orderBy(asc(pageCards.rank));
    return rows.map((row) => ({ ...row, fitGroup: null }));
  } else {
    // Fits, then unknown, then the exact-code no-fit; the sort's order inside each.
    // The match is applied once, inside the scope: the inner join on scope.id keeps
    // only matched products. A second copy in the outer WHERE was planned as a
    // semi-join on a one-row estimate, re-filtering the whole text set for every
    // joined offer row (36 s on 5,000 matches, 334 follow-ups order 06). Fenced:
    // `fit` is read in WHERE, GROUP BY, ORDER BY and the select (#521).
    const scope = fencedFitScope(vehicleId, and(visibleProductWhere(), match));
    const carOrder = [asc(groupRankSql(scope.fit, exact)), ...order];
    const pageCards = db
      .select({
        ...cardColumns,
        fit: sql<FitState>`${scope.fit}`.as('fit'),
        exact: sql<boolean>`${exact}`.as('exact'),
        rank: rankSql(carOrder),
      })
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
          or(listedFitSql(scope.fit), exact),
        ),
      )
      .groupBy(products.id, categories.id, scope.fit, textOffer.id)
      .having(shownHaving)
      .orderBy(...carOrder)
      .limit(SEARCH_PAGE_SIZE)
      .offset((page - 1) * SEARCH_PAGE_SIZE)
      .as('page_cards');
    const rows = await db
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
        fit: pageCards.fit,
        exact: pageCards.exact,
        lines: listingOffersSql(pageCards.id),
      })
      .from(pageCards)
      .orderBy(asc(pageCards.rank));
    return rows.map((row) => ({ ...row, fitGroup: searchGroupOf(row.fit, row.exact) }));
  }
}

/** The most products the home panel lists (S19.4 Q-8). */
export const SEARCH_PANEL_PRODUCTS = 5;

/** One product row of the home panel (S19.4 § Contract). Every field non-null by construction. */
export type SearchPanelProduct = {
  /** products.slug. */
  slug: string;
  /** The shown title (the text offer's), as stored. */
  title: string;
  /** categories.slug of the product's own category. */
  categorySlug: string;
  /** count(distinct shops.id) over the product's visible offers. >= 1. */
  shopCount: number;
  /** shops.name of the lowest visible offer; tie: price, shops.name, offers.id. */
  bestShopName: string;
  /** min(offers.price_cents) over the product's visible offers. Integer cents, > 0. */
  lowestPriceCents: number;
};

/**
 * The first SEARCH_PANEL_PRODUCTS products of `/buscar`'s first page for `term`
 * with no car, in its order: the same match and the same card statement as
 * getPublicSearchPage, limit 5, and no count statement (S19.4 § Reader). `term`
 * is parseSearchTerm output; '' answers [] with no read. A failure logs
 * `search: failed (<code>)` and throws a fixed error, as the page does.
 */
export async function getSearchPanelProducts(term: string): Promise<SearchPanelProduct[]> {
  if (term === '') return [];
  const { match, tier } = termMatch(term);
  try {
    const lowestPrice = lowestPriceSql();
    const columns = {
      slug: products.slug,
      title: textColumns.title,
      categorySlug: categories.slug,
      shopCount: distinctShopCountSql(),
      bestShopName: lowestPriceShopNameSql(),
      lowestPriceCents: lowestPrice,
    };
    return await noCarCards(
      getDb().select(columns).from(offers).$dynamic(),
      match,
      searchOrder(DEFAULT_SEARCH_SORT, tier, lowestPrice),
    ).limit(SEARCH_PANEL_PRODUCTS);
  } catch (error) {
    searchFailed(error);
  }
}

export type TermMatch = { ids: SQL; match: SQL; tier: SQL; exact: SQL<boolean> };

/**
 * Three routes, one set of ids: text (see textMatchIdsSql), exact EAN and exact
 * normalised part number. `ids` is that set and `match` the condition on it;
 * `tier` puts an exact-code match first; `exact` is the coalesced code match the
 * with-car listing groups by.
 */
function termMatch(term: string): TermMatch {
  // The shown title and the stored brand (S7.7, R-8): built on read, never the stored vector.
  const ean = eanCandidate(term);
  const partNumber = normalizePartNumber(term);
  const codeMatch: SQL | undefined = or(
    ean === null ? undefined : eq(products.eanNormalised, ean),
    partNumber === null ? undefined : eq(products.partNumberNormalised, partNumber),
  );
  // One set of matching ids, the text ones and the exact-code ones, so the match
  // is a semi-join the planner can estimate (CR-1); an OR of the two would be a
  // filter it prices as half of the visible products.
  const codeIds =
    codeMatch === undefined
      ? sql``
      : sql` union all ${new QueryBuilder().select({ id: products.id }).from(products).where(codeMatch)}`;
  const ids = sql`${textMatchIdsSql(term)}${codeIds}`;
  const match = sql`${products.id} in (${ids})`;
  const tier = codeMatch === undefined ? sql`1` : sql`case when ${codeMatch} then 0 else 1 end`;
  // eanNormalised and partNumberNormalised are nullable: a null code match inside
  // `not exact` would drop rows from a count filter, so every use is coalesced.
  const exact = (
    codeMatch === undefined ? sql`false` : sql`coalesce(${codeMatch}, false)`
  ) as SQL<boolean>;
  return { ids, match, tier, exact };
}

/** The lowest visible price of a card group, the card's price and its order key. */
function lowestPriceSql(): SQL<number> {
  return sql<number>`min(${offers.priceCents})::int`;
}

/**
 * The order of `/buscar` under each sort, and the home panel's (always the default). An exact code comes
 * first under the default alone (AC 24 to 26). Every order ends on products.id, so pages never repeat or
 * skip a product. With a car the fit group goes in front.
 */
function searchOrder(sort: SearchSort, tier: SQL, price: SQL<number>): SQL[] {
  switch (sort) {
    case 'price-desc':
      return [desc(price), asc(products.id)];
    case 'name':
      return [textNameOrder(), asc(products.id)];
    case 'price-asc':
      return [asc(tier), asc(price), asc(products.id)];
  }
}

/** A card's place in its statement's own order (S19.6): the outer select over page_cards orders by it. */
function rankSql(order: SQL[]) {
  return sql<number>`row_number() over (order by ${sql.join(order, sql`, `)})`.as('card_rank');
}

/**
 * The no-car card statement of a search, without its limit: the one FROM, joins,
 * WHERE and GROUP BY of `/buscar` and of the home panel. `order` is searchOrder's;
 * the panel passes the default, so it lists the first products of the unfiltered
 * page in the same order (S19.4 AC 2). `having` is the page's shop choice; the
 * panel has none.
 */
function noCarCards<T extends PgSelect>(
  fromOffers: T,
  match: SQL,
  order: SQL[],
  having?: SQL,
): T {
  // `fromOffers` is a partial select from offers: inner joins add no nullable
  // field to its rows, so the result keeps the caller's own row type.
  return fromOffers
    .innerJoin(products, eq(offers.productId, products.id))
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .innerJoin(textOffer, joinTextOfferSet())
    .where(and(visibleProductWhere(), visibleOfferWhere(), match))
    .groupBy(products.id, categories.id, textOffer.id)
    .having(having)
    .orderBy(...order) as unknown as T;
}

/**
 * The one failure path of both search reads. The Postgres code lives on the
 * cause of Drizzle's wrapper. Never the message: it embeds the term and the
 * vehicle id.
 */
function searchFailed(error: unknown): never {
  console.error(
    `search: failed (${errorCode(error instanceof Error && error.cause !== undefined ? error.cause : error)})`,
  );
  throw new Error('search: failed');
}
