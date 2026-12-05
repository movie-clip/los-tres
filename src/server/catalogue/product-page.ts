import 'server-only';

import { and, asc, eq, sql } from 'drizzle-orm';

import { getDb } from '../../db/client';
import type { FilterSet } from '../../db/filter-sets';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import {
  formatVolumeMl,
  hasEngineOilFilters,
  isAceaSequence,
  isViscosityGrade,
  OIL_TYPES,
  type AceaSequence,
  type OilType,
  type ViscosityGrade,
} from '../category-attributes';
import { pricePerLitreCents } from '../money';
import { isWellFormedSlug } from '../slug';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { bestPriceFlags } from './best-price';
import { readCategoryTrail, type PublicCategoryCrumb } from './category-trail';
import { indexableProductWhere } from './demo';
import { nonBlank } from './non-blank';
import { joinTextOffer, textColumns, textOffer } from './product-text';
import { shopSpread } from './shop-count';

// The backend/frontend contract for the product page (C-11). The page formats;
// this returns integer cents and `Date`, never a formatted amount or date.

export type { PublicCategoryCrumb };

export type PublicOffer = {
  /** offers.id; the page links to it through /go (goPath), never to a shop URL. */
  offerId: number;
  /** shops.name */
  shopName: string;
  /** Integer, > 0, EUR, IVA included. Never a formatted string. */
  priceCents: number;
  /** offers.price_updated_at */
  priceUpdatedAt: Date;
  /** bestPriceFlags (best-price.ts) over the visible offers' priceCents. */
  isBestPrice: boolean;
};

/**
 * The engine-oil attributes as the page shows them (S15.3, 06-ux § Data needs).
 * Null = the product holds none for that attribute; an array is never empty.
 */
export type ProductAttributes = {
  /** Written form, '10W-40'. */
  viscosity: ViscosityGrade | null;
  /** Written form from formatVolumeMl, '1,5 L' (U+00A0 before the L). */
  volume: string | null;
  /** Closed-set order, as held. */
  acea: readonly AceaSequence[] | null;
  /** Family key, never a Spanish word; the page maps it to its message. */
  oilType: OilType | null;
  /** As held, feed order. Plain text: the page must render each as text, never as HTML. */
  approvals: readonly string[] | null;
};

export type PublicProductPage = {
  slug: string;
  /** Never empty. The text offer's title (S7.7), not the product's stored one. */
  title: string;
  /** Trimmed; null when null or blank. */
  brand: string | null;
  /** Trimmed; null when null or blank, for example "OC 1234". */
  partNumber: string | null;
  /** Trimmed; null when null or blank. */
  ean: string | null;
  /**
   * The text offer's description (S7.7: never another offer's or the product's). Trimmed; null when null or
   * blank. Plain text: the page must render it as text, never as HTML.
   */
  description: string | null;
  /** categories.slug of the product's own category; equals categoryTrail.at(-1).slug. */
  categorySlug: string;
  /** Root first, ends with the product's own category. Length >= 1. */
  categoryTrail: PublicCategoryCrumb[];
  /** Length >= 1, visible offers only, already sorted by price, shop, id. */
  offers: PublicOffer[];
  /** True when every listed (visible) offer is from a demo feed. offers.length >= 1, so never vacuous. */
  demoOnly: boolean;
  /**
   * True when the product has an offer, in any state, from a non-demo feed:
   * search engines may index the page (canonical) and the sitemap lists it.
   * False means noindex. Never null. Independent of `demoOnly`, which drives
   * the demo notice only.
   */
  indexable: boolean;
  /**
   * Null when the product's category does not have the engine-oil filter set
   * (S18.4), or when the product
   * holds none of the five. When non-null, at least one field is non-null.
   * Decided here, once; the page draws what it receives (S15.3, D-26).
   */
  attributes: ProductAttributes | null;
  /**
   * pricePerLitreCents(offers[0].priceCents, held volume): the per-litre figure
   * of the lowest visible offer (S17.2 AC 18), integer cents >= 0, a display
   * figure only. Null when the product's category does not have the engine-oil
   * filter set (S18.4) or no volume is held.
   */
  pricePerLitreCents: number | null;
  /**
   * shopSpread(offers).shopCount: distinct shops holding a visible offer (S17.3
   * D-2). Integer >= 1. Counts shops, never offers.
   */
  shopCount: number;
  /**
   * shopSpread(offers).savingCents (S17.3 D-6): the dearest shop's price minus the
   * cheapest shop's, a shop's price being its lowest visible offer. Integer cents
   * >= 0, a display figure only, never stored or summed. Null exactly when
   * shopCount === 1; 0 when all shop prices are equal.
   */
  savingCents: number | null;
};

type HeldAttributes = {
  viscosity: string | null;
  volumeMl: number | null;
  acea: string[] | null;
  oilType: string | null;
  approvals: string[] | null;
};

function isOilType(value: string): value is OilType {
  return (OIL_TYPES as readonly string[]).includes(value);
}

function nonEmpty<T>(values: readonly T[] | null): readonly T[] | null {
  return values && values.length > 0 ? values : null;
}

/**
 * The page's attributes: only in a category with the engine-oil filter set
 * (S18.4), and null when none is held.
 * A stored value outside its closed set (only the importer writes them, from
 * the readers) is treated as absent rather than shown.
 */
function pageAttributes(filterSet: FilterSet, held: HeldAttributes): ProductAttributes | null {
  if (!hasEngineOilFilters(filterSet)) return null;
  const attributes: ProductAttributes = {
    viscosity: held.viscosity !== null && isViscosityGrade(held.viscosity) ? held.viscosity : null,
    volume: held.volumeMl === null ? null : formatVolumeMl(held.volumeMl),
    acea: nonEmpty(held.acea?.filter(isAceaSequence) ?? null),
    oilType: held.oilType !== null && isOilType(held.oilType) ? held.oilType : null,
    approvals: nonEmpty(held.approvals),
  };
  return Object.values(attributes).some((value) => value !== null) ? attributes : null;
}

/**
 * The public page of one product, or `null` for every not-public reason alike:
 * malformed slug (rejected before any query), unknown slug, hidden product, or
 * no visible offer. The caller cannot tell which, by design (TD-31).
 */
export async function getPublicProductBySlug(slug: string): Promise<PublicProductPage | null> {
  if (!isWellFormedSlug(slug)) return null;

  const rows = await getDb()
    .select({
      slug: products.slug,
      // The text offer's title and description, together (S7.7, D-15).
      title: textColumns.title,
      brand: products.brand,
      partNumber: products.partNumber,
      ean: products.ean,
      description: textColumns.description,
      categorySlug: categories.slug,
      categoryFilterSet: categories.filterSet,
      categoryId: products.categoryId,
      offerId: offers.id,
      shopId: shops.id,
      shopName: shops.name,
      priceCents: offers.priceCents,
      priceUpdatedAt: offers.priceUpdatedAt,
      isDemo: feeds.isDemo,
      indexable: sql<boolean>`${indexableProductWhere()}`,
      // Aliased to non-attr keys: only the importer may write an attr key (D13).
      viscosity: products.attrViscosity,
      volumeMl: products.attrVolumeMl,
      acea: products.attrAcea,
      oilType: products.attrOilType,
      approvals: products.attrApprovals,
    })
    .from(offers)
    .innerJoin(products, eq(offers.productId, products.id))
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .innerJoin(textOffer, joinTextOffer())
    .where(and(eq(products.slug, slug), visibleProductWhere(), visibleOfferWhere()))
    .orderBy(asc(offers.priceCents), asc(shops.name), asc(offers.id));

  const first = rows[0];
  if (!first) return null;
  // The inner join and visibleProductWhere() guarantee a category; the guard narrows the type.
  if (first.categoryId === null) return null;
  const categoryTrail = await readCategoryTrail(first.categoryId);
  const flags = bestPriceFlags(rows.map((row) => row.priceCents));
  // The offer list's own rows, so the count and the saving read exactly what it shows (AC 12).
  const spread = shopSpread(rows);
  return {
    slug: first.slug,
    title: first.title,
    brand: nonBlank(first.brand),
    partNumber: nonBlank(first.partNumber),
    ean: nonBlank(first.ean),
    description: nonBlank(first.description),
    categorySlug: first.categorySlug,
    categoryTrail,
    offers: rows.map((row, i) => ({
      offerId: row.offerId,
      shopName: row.shopName,
      priceCents: row.priceCents,
      priceUpdatedAt: row.priceUpdatedAt,
      isBestPrice: flags[i],
    })),
    demoOnly: rows.every((row) => row.isDemo),
    indexable: first.indexable,
    attributes: pageAttributes(first.categoryFilterSet, first),
    pricePerLitreCents:
      hasEngineOilFilters(first.categoryFilterSet) && first.volumeMl !== null
        ? pricePerLitreCents(first.priceCents, first.volumeMl)
        : null,
    shopCount: spread.shopCount,
    savingCents: spread.savingCents,
  };
}
