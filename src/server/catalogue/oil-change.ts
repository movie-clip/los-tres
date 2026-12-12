import 'server-only';

import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';

import { getDb } from '../../db/client';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import { hasEngineOilFilters } from '../category-attributes';
import { driverErrorCode } from '../error-code';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { oilRowColumns } from './category-filters';
import type { CategoryTreeGroup } from './category-tree';
import { fencedFitScope } from './fit-listing';
import { listingOffersSql } from './listing-offers';
import { toOilChangeBlock, type OilChangeBlock, type OilChangePick } from './oil-change-block';
import { OIL_CHANGE_PARTS, type OilChangePartKey } from './oil-change-parts';
import { joinTextOfferSet, textColumns, textOffer } from './product-text';

// The home's oil-change block (S19.8, 06-design § Reader statement). A supplementary read: it degrades instead
// of failing the page, so it never throws. One statement: the cheapest product that fits the car in each part's
// category (a level-2 category found by the constant's addresses), then the lines of those five products only.
// Visibility comes only from the two builders and the fit state (guardrails 1 and 2); the file names no flag and
// no address. It logs one fixed line with an error code only, never the car (guardrail 5).

/** The slugs of the five parts, from the constant. */
const PART_SLUGS: string[] = OIL_CHANGE_PARTS.map((part) => part.categorySlug);

async function readPicks(vehicleId: number) {
  const db = getDb();
  // A part reads only a category with a parent (D3): a group holding a part's address is not the part.
  const partCategoryIds = db
    .select({ id: categories.id })
    .from(categories)
    .where(and(inArray(categories.slug, PART_SLUGS), isNotNull(categories.parentId)));
  const scope = fencedFitScope(vehicleId, and(visibleProductWhere(), inArray(products.categoryId, partCategoryIds)));
  const lowestPrice = sql<number>`min(${offers.priceCents})::int`;
  const picked = db
    .selectDistinctOn([categories.id], {
      categorySlug: sql<string>`${categories.slug}`.as('category_slug'),
      categoryFilterSet: categories.filterSet,
      id: products.id,
      slug: products.slug,
      title: textColumns.title.as('title'),
      lowestPriceCents: lowestPrice.as('lowest_price_cents'),
      volumeMl: oilRowColumns.volumeMl,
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
        inArray(categories.slug, PART_SLUGS),
        isNotNull(categories.parentId),
        sql`${scope.fit} = 'fits'`,
      ),
    )
    .groupBy(categories.id, products.id, textOffer.id)
    .orderBy(asc(categories.id), asc(lowestPrice), asc(products.id))
    .as('picked');
  return db
    .select({
      categorySlug: picked.categorySlug,
      categoryFilterSet: picked.categoryFilterSet,
      slug: picked.slug,
      title: picked.title,
      volumeMl: picked.volumeMl,
      lines: listingOffersSql(picked.id),
    })
    .from(picked);
}

/**
 * The home's oil-change block for one recognised car (S19.8). One statement, then toOilChangeBlock. `tree` is
 * the home's own getPublicCategoryTree() result; hasPublicPage is read from it with no query. Null when no part
 * has a fitting product, and on any failure: that logs exactly one `oil-change: failed (<code>)` line
 * (driverErrorCode only; no vehicle id, slug or name). Never throws (D-13, D-28).
 */
export async function getOilChange(
  vehicleId: number,
  tree: readonly CategoryTreeGroup[],
): Promise<OilChangeBlock | null> {
  try {
    const rows = await readPicks(vehicleId);
    const picks = new Map<OilChangePartKey, OilChangePick>();
    for (const row of rows) {
      const part = OIL_CHANGE_PARTS.find((candidate) => candidate.categorySlug === row.categorySlug);
      // The lines come in the listing's order (price, shop name, offer id), so the first is the lowest public
      // offer with the listing's tie rule: the offer the category card's compare record names with no shop filter.
      const line = row.lines[0];
      if (part === undefined || line === undefined) continue;
      picks.set(part.key, {
        slug: row.slug,
        title: row.title,
        volumeMl: hasEngineOilFilters(row.categoryFilterSet) ? row.volumeMl : null,
        offerId: line.offerId,
        priceCents: line.priceCents,
        shopId: line.shopId,
        shopName: line.shopName,
      });
    }
    const publicSlugs = new Set(tree.flatMap((group) => group.children.map((child) => child.slug)));
    return toOilChangeBlock(picks, publicSlugs);
  } catch (error) {
    console.error(`oil-change: failed (${driverErrorCode(error)})`);
    return null;
  }
}
