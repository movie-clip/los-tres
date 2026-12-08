import 'server-only';

import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder, type PgSelect } from 'drizzle-orm/pg-core';

import { getDb } from '../../db/client';
import type { FilterSet } from '../../db/filter-sets';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import { errorCode } from '../error-code';
import { normalizePartNumber } from '../matching';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { oilRowColumns } from './category-filters';
import type { CategoryFitCounts, CategoryProductCard } from './category-page';
import { fencedFitScope, fitCountsSql, groupRankSql, listedFitSql, type ListingGroup } from './fit-listing';
import type { FitState } from './fit-state';
import { listingOffersSql, listingShops, type ListingOfferRow } from './listing-offers';
import { toOilRow, type HeldOilAttributes } from './oil-row';
import { joinTextOfferSet, textColumns, textMatchIdsSql, textOffer } from './product-text';
import { eanCandidate } from './search-query';
import { distinctShopCountSql, lowestPriceShopNameSql } from './shop-count';

// The backend/frontend contract for the search page (S5.4, S5.8). Same shape as
// getPublicCategoryPage: a count, then a grouped card query, both through the
// one visibility scope; this file names no visibility flag. Integer cents, no
// formatting. No term, URL, query string or vehicle id is ever logged
// (guardrail 5).

export const SEARCH_PAGE_SIZE = 24;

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

/**
 * empty-query: no term, no database read.
 * no-results: the term matched no public product (a hidden-only match counts).
 * all-left-out: with a car, page 1 only: public products match, none is listed
 *   (every one is a no-fit product reached by text only).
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
  | {
      state: 'results';
      /** The cleaned term, echoed for the field, the count line and the title. */
      term: string;
      /** >= 1, <= pageCount. */
      page: number;
      /** >= 1. */
      pageCount: number;
      /**
       * >= 1; public matches only. With a car, the listed ones: fits, unknown and
       * the exact-code no-fit (`fit.fitsCount + fit.unknownCount + fit.exactNoFitCount`).
       */
      productCount: number;
      /**
       * 1..SEARCH_PAGE_SIZE. Without a car, in relevance order. With a car, the
       * fits first, then the unknown, then the exact-code no-fit, each in
       * relevance order.
       */
      products: SearchResultCard[];
      /** True when every visible offer behind the cards on this page is from a demo feed. */
      demoOnly: boolean;
      /** The four counts across all pages; null exactly when the loader was called with `vehicleId === null`. */
      fit: SearchFitCounts | null;
    };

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

function toCard(row: CardFields, fitGroup: ListingGroup | null): SearchResultCard {
  return {
    slug: row.slug,
    title: row.title,
    brand: row.brand,
    lowestPriceCents: row.lowestPriceCents,
    // The lines and the figures from the lines only (S19.6): the product page's rules, in listing-offers.ts.
    ...listingShops(row.lines),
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
 * exact normalised part number. Order: an EAN or part-number match first, then
 * the lowest visible price, then products.id.
 *
 * `vehicleId` is `selectedVehicleId(car)`: the id of a selected car, else null.
 * With null the search is exactly the no-car one: `fit` is null and every
 * `fitGroup` is null. With an id the results are the products that fit, then the
 * unknown ones, then the no-fit ones matched by an exact EAN (8 or 13 digits) or
 * an exact normalised part number (D-1); a no-fit product reached by text only is
 * left out and counted. Inside each group the no-car order holds. The exception
 * is an OR inside a scope already limited to public products and visible offers.
 *
 * Positional primitive arguments on purpose: React cache() memoises by
 * argument identity, so the page and generateMetadata share one read.
 *
 * A database failure, the fit read included, logs `search: failed (<code>)` and
 * throws a fixed error with no cause: Drizzle's own message embeds the bound
 * term and the vehicle id.
 */
export async function getPublicSearchPage(
  term: string,
  page: number,
  vehicleId: number | null = null,
): Promise<PublicSearchPage | null> {
  if (term === '') return { state: 'empty-query', term: '' };

  const { match, tier, exact } = termMatch(term);

  try {
    const db = getDb();

    let productCount: number;
    let fit: SearchFitCounts | null = null;
    if (vehicleId === null) {
      const [counted] = await db
        .select({ productCount: sql<number>`count(*)::int` })
        .from(products)
        .where(and(visibleProductWhere(), match));
      productCount = counted?.productCount ?? 0;
      if (productCount === 0) return page === 1 ? { state: 'no-results', term } : null;
    } else {
      // Fenced: `fit` is read by four count filters, each a copy of the fit probes if
      // the scope were pulled up (#521).
      const scope = fencedFitScope(vehicleId, and(visibleProductWhere(), match));
      const [counted] = await db
        .select(fitCountsSql(scope.fit, exact))
        .from(products)
        .innerJoin(scope, eq(scope.id, products.id));
      fit = {
        fitsCount: counted?.fitsCount ?? 0,
        unknownCount: counted?.unknownCount ?? 0,
        leftOutCount: counted?.leftOutCount ?? 0,
        exactNoFitCount: counted?.exactNoFitCount ?? 0,
      };
      productCount = fit.fitsCount + fit.unknownCount + fit.exactNoFitCount;
      if (productCount === 0) {
        if (page !== 1) return null;
        return fit.leftOutCount === 0
          ? { state: 'no-results', term }
          : { state: 'all-left-out', term, leftOutCount: fit.leftOutCount };
      }
    }
    const pageCount = Math.max(1, Math.ceil(productCount / SEARCH_PAGE_SIZE));
    if (page > pageCount) return null;

    const lowestPrice = lowestPriceSql();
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
      // The engine-oil row data (S17.2 D-7); the order below is unchanged.
      ...oilRowColumns,
    };
    let cards: SearchResultCard[];
    let demoOnly: boolean;
    if (vehicleId === null) {
      const pageCards = noCarCards(
        db.select({ ...cardColumns, rank: rankSql(noCarOrder(tier, lowestPrice)) }).from(offers).$dynamic(),
        { match, tier },
        lowestPrice,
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
      // Only if the data changed between the two reads.
      if (rows.length === 0) return page === 1 ? { state: 'no-results', term } : null;
      cards = rows.map((row) => toCard(row, null));
      demoOnly = rows.every((row) => row.allDemo);
    } else {
      // Fits, then unknown, then the exact-code no-fit; the no-car order inside each.
      // The match is applied once, inside the scope: the inner join on scope.id keeps
      // only matched products. A second copy in the outer WHERE was planned as a
      // semi-join on a one-row estimate, re-filtering the whole text set for every
      // joined offer row (36 s on 5,000 matches, 334 follow-ups order 06). Fenced:
      // `fit` is read in WHERE, GROUP BY, ORDER BY and the select (#521).
      const scope = fencedFitScope(vehicleId, and(visibleProductWhere(), match));
      const carOrder = [asc(groupRankSql(scope.fit, exact)), asc(tier), asc(lowestPrice), asc(products.id)];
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
      if (rows.length === 0) return page === 1 ? { state: 'no-results', term } : null;
      cards = rows.map((row) => toCard(row, searchGroupOf(row.fit, row.exact)));
      demoOnly = rows.every((row) => row.allDemo);
    }

    return { state: 'results', term, page, pageCount, productCount, products: cards, demoOnly, fit };
  } catch (error) {
    searchFailed(error);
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
      { match, tier },
      lowestPrice,
    ).limit(SEARCH_PANEL_PRODUCTS);
  } catch (error) {
    searchFailed(error);
  }
}

type TermMatch = { match: SQL; tier: SQL; exact: SQL<boolean> };

/**
 * Three routes, one set of ids: text (see textMatchIdsSql), exact EAN and exact
 * normalised part number. `tier` puts an exact-code match first; `exact` is the
 * coalesced code match the with-car listing groups by.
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
  const match = sql`${products.id} in (${textMatchIdsSql(term)}${codeIds})`;
  const tier = codeMatch === undefined ? sql`1` : sql`case when ${codeMatch} then 0 else 1 end`;
  // eanNormalised and partNumberNormalised are nullable: a null code match inside
  // `not exact` would drop rows from a count filter, so every use is coalesced.
  const exact = (
    codeMatch === undefined ? sql`false` : sql`coalesce(${codeMatch}, false)`
  ) as SQL<boolean>;
  return { match, tier, exact };
}

/** The lowest visible price of a card group, the card's price and its order key. */
function lowestPriceSql(): SQL<number> {
  return sql<number>`min(${offers.priceCents})::int`;
}

/** The no-car order of `/buscar` and of the home panel: an exact code first, then the lowest price, then the id. */
function noCarOrder(tier: SQL, lowestPrice: SQL<number>): SQL[] {
  return [asc(tier), asc(lowestPrice), asc(products.id)];
}

/** A card's place in its statement's own order (S19.6): the outer select over page_cards orders by it. */
function rankSql(order: SQL[]) {
  return sql<number>`row_number() over (order by ${sql.join(order, sql`, `)})`.as('card_rank');
}

/**
 * The no-car card statement of a search, without its limit: the one FROM, joins,
 * WHERE, GROUP BY and ORDER BY of `/buscar` and of the home panel, so the two
 * list the same products in the same order (S19.4 AC 2).
 */
function noCarCards<T extends PgSelect>(
  fromOffers: T,
  { match, tier }: Pick<TermMatch, 'match' | 'tier'>,
  lowestPrice: SQL<number>,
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
    // Every order ends on products.id, so pages never repeat or skip a product.
    .orderBy(...noCarOrder(tier, lowestPrice)) as unknown as T;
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
