// The one list of a category's shops (S19.12, 05-design D8): the strip, the Tienda chips and the bar all read
// it, so their names and counts never come from different reads. Pure: no server-only, no database. Its
// rows come from statement S (category-shops.ts), which keeps the shops' ids inside the reader: a shop here
// is its slug (the public `tienda` value) and its name.

export type CategoryShop = {
  /** shops.slug: the public key, the `tienda` value. Never the id. */
  slug: string;
  /** shops.name, as the card lines show it; not unique. */
  name: string;
  /**
   * Products of the list (before the shop filter; after brand, attributes and car; all pages) with at least
   * one public offer of this shop; with a price range, those whose lowest price at this shop is inside it
   * (S17.7 AC 21). Integer >= 1 for a strip shop; 0 only for a chosen shop absent from the list.
   */
  productCount: number;
  /** Products of the list on whose unfiltered card a line of this shop carries the best flag (D-4 ties); with a price range, those whose lowest price over all shops is inside it (S17.7 AC 22). >= 0. */
  cheapestCount: number;
  /**
   * 'top' iff cheapestCount > 0 and equals the highest cheapestCount among the strip shops; 'other' iff > 0
   * otherwise; null at 0.
   */
  cheapestTag: 'top' | 'other' | null;
  /** A valid value of `tienda` names it (AC 3). */
  chosen: boolean;
};

/** One strip row of statement S: a public shop of the list with its two counts. */
export type ShopStripRow = { slug: string; name: string; productCount: number; cheapestCount: number };

/** One validated chosen shop of statement S (AC 3). */
export type ShopChosenRow = { slug: string; name: string };

/** Locale-neutral name order, as the brand chips: no language in code (D-8 of S11.4). */
function compareNames(a: string, b: string): number {
  return a.localeCompare(b, 'und', { sensitivity: 'base' });
}

function compareSlugs(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The shops in the Tienda group's order: first the strip shops by cheapestCount desc, productCount desc,
 * name, slug; then every chosen shop absent from the strip at 0, by slug. [] when there is neither.
 */
export function categoryShops(strip: readonly ShopStripRow[], chosen: readonly ShopChosenRow[]): CategoryShop[] {
  const chosenSlugs = new Set(chosen.map((shop) => shop.slug));
  const top = strip.reduce((highest, shop) => Math.max(highest, shop.cheapestCount), 0);
  const listed: CategoryShop[] = [...strip]
    .sort(
      (a, b) =>
        b.cheapestCount - a.cheapestCount ||
        b.productCount - a.productCount ||
        compareNames(a.name, b.name) ||
        compareSlugs(a.slug, b.slug),
    )
    .map((shop) => ({
      slug: shop.slug,
      name: shop.name,
      productCount: shop.productCount,
      cheapestCount: shop.cheapestCount,
      cheapestTag: shop.cheapestCount === 0 ? null : shop.cheapestCount === top ? 'top' : 'other',
      chosen: chosenSlugs.has(shop.slug),
    }));
  const inStrip = new Set(strip.map((shop) => shop.slug));
  const absent: CategoryShop[] = chosen
    .filter((shop) => !inStrip.has(shop.slug))
    .sort((a, b) => compareSlugs(a.slug, b.slug))
    .map((shop) => ({ slug: shop.slug, name: shop.name, productCount: 0, cheapestCount: 0, cheapestTag: null, chosen: true }));
  return [...listed, ...absent];
}
