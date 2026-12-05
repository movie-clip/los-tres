import 'server-only';

import { and, asc, eq, ne, sql, type SQL } from 'drizzle-orm';

import { getDb } from '../../db/client';
import type { FilterSet } from '../../db/filter-sets';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import { hasEngineOilFilters, isViscosityGrade } from '../category-attributes';
import { driverErrorCode } from '../error-code';
import { isWellFormedSlug } from '../slug';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { oilRowColumns } from './category-filters';
import { nonBlank } from './non-blank';
import { toOilRow, type OilRow } from './oil-row';
import { joinTextOffer, textColumns, textOffer } from './product-text';
import { distinctShopCountSql } from './shop-count';

// The product page's similar block (S17.3, 06-design § Similar ranking). A
// supplementary read: it degrades instead of failing the page, so it never
// throws. It takes no car and no fit state (AC 24, 34). Visibility comes only
// from the two builders, as on the category card query (AC 29 to 31); the file
// names no flag. It logs one fixed line with an error code only, never the slug
// (guardrail 5). Two statements at most, whatever the row count (AC 33).

export const SIMILAR_PRODUCTS_LIMIT = 4;

export type SimilarProduct = {
  /** products.slug; the page links to /producto/<slug> through productPath + withCar. */
  slug: string;
  /** Never empty. The text offer's title (S7.7). */
  title: string;
  /** Trimmed; null when null or blank (no brand line). */
  brand: string | null;
  /** Trimmed; null when null or blank (no Ref. line). */
  partNumber: string | null;
  /** min(visible offers.price_cents)::int. Integer > 0, EUR, IVA included: the row's pack price. */
  lowestPriceCents: number;
  /** count(visible offers)::int >= 1. The "Desde" gate only (>= 2), as on category rows. */
  offerCount: number;
  /** distinctShopCountSql() >= 1, <= offerCount. The row chip (D-2, AC 16). */
  shopCount: number;
  /** The viewed product's category slug; every row shares it (AC 22). */
  categorySlug: string;
  /** toOilRow(the category's filter set, lowestPriceCents, held): null exactly off the engine-oil set (AC 20, S18.4). */
  oil: OilRow | null;
};

/** What the viewed product offers to match on. Null keys mean "no such match". */
type Seed = {
  id: number;
  categoryId: number;
  categorySlug: string;
  /** The category's filter set (S18.4): it decides the viscosity tier and every row's oil data. */
  categoryFilterSet: FilterSet;
  /** products.brand_normalised; null never matches (D-32, DL-6). */
  brand: string | null;
  /** Only with the engine-oil filter set and only a valid grade (D-17, D-18, S18.4); null otherwise. */
  viscosity: string | null;
};

/** Statement 1: the viewed product, when public. Null for unknown or not public. */
async function readSeed(slug: string): Promise<Seed | null> {
  const rows = await getDb()
    .select({
      id: products.id,
      categoryId: categories.id,
      categorySlug: categories.slug,
      categoryFilterSet: categories.filterSet,
      brand: products.brandNormalised,
      viscosity: oilRowColumns.viscosity,
    })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(products.slug, slug), visibleProductWhere()))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const viscosity =
    hasEngineOilFilters(row.categoryFilterSet) && row.viscosity !== null && isViscosityGrade(row.viscosity)
      ? row.viscosity
      : null;
  return { ...row, viscosity };
}

/** Statement 2: the candidates in display order (three tiers, then price, then id). */
async function readCandidates(seed: Seed): Promise<SimilarProduct[]> {
  // A null candidate brand makes sameBrand null, so the row falls to tier 2 when
  // its viscosity matches (A-2, D-29) and is left out otherwise.
  const sameBrand: SQL = seed.brand === null ? sql`false` : sql`${products.brandNormalised} = ${seed.brand}`;
  const sameViscosity: SQL =
    seed.viscosity === null ? sql`false` : sql`${oilRowColumns.viscosity} = ${seed.viscosity}`;
  const tier = sql`case when (${sameBrand}) and (${sameViscosity}) then 1 when (${sameViscosity}) then 2 else 3 end`;
  const lowestPrice = sql<number>`min(${offers.priceCents})::int`;

  const rows = await getDb()
    .select({
      slug: products.slug,
      title: textColumns.title,
      brand: products.brand,
      partNumber: products.partNumber,
      lowestPriceCents: lowestPrice,
      offerCount: sql<number>`count(*)::int`,
      shopCount: distinctShopCountSql(),
      ...oilRowColumns,
    })
    .from(offers)
    .innerJoin(products, eq(offers.productId, products.id))
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .innerJoin(textOffer, joinTextOffer())
    .where(
      and(
        visibleProductWhere(),
        visibleOfferWhere(),
        eq(products.categoryId, seed.categoryId),
        ne(products.id, seed.id),
        sql`((${sameBrand}) or (${sameViscosity}))`,
      ),
    )
    .groupBy(products.id, textOffer.id)
    .orderBy(tier, asc(lowestPrice), asc(products.id))
    .limit(SIMILAR_PRODUCTS_LIMIT);

  return rows.map((row) => ({
    slug: row.slug,
    title: row.title,
    brand: nonBlank(row.brand),
    partNumber: nonBlank(row.partNumber),
    lowestPriceCents: row.lowestPriceCents,
    offerCount: row.offerCount,
    shopCount: row.shopCount,
    categorySlug: seed.categorySlug,
    oil: toOilRow(seed.categoryFilterSet, row.lowestPriceCents, row),
  }));
}

/**
 * Up to SIMILAR_PRODUCTS_LIMIT public products similar to the public product `productSlug`,
 * in display order (06-design § Similar ranking). [] for: a malformed slug (no query), an
 * unknown or not-public product, a product with no key to match, nothing similar, and a
 * failed read. Never throws: a failure logs one `similar: failed (<code>)` line
 * (driverErrorCode only, never the slug) and returns [] (A-5, AC 28). Two statements at
 * most, whatever the row count (AC 33).
 */
export async function getSimilarProducts(productSlug: string): Promise<SimilarProduct[]> {
  if (!isWellFormedSlug(productSlug)) return [];
  try {
    const seed = await readSeed(productSlug);
    if (seed === null) return [];
    if (seed.brand === null && seed.viscosity === null) return [];
    return await readCandidates(seed);
  } catch (error) {
    console.error(`similar: failed (${driverErrorCode(error)})`);
    return [];
  }
}
