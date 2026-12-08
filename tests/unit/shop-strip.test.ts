import { describe, expect, it } from 'vitest';

import { categoryShops, type ShopChosenRow, type ShopStripRow } from '@/server/catalogue/shop-strip';

// S19.12 TT-4 (AC 16, 17, 22; 05-design D8): the one list of a category's shops, from the strip rows and the
// validated chosen shops of statement S. Ordered by cheapest count, products sold, name, slug; the top tag on
// every shop at the highest count above zero; chosen shops absent from the list appended at zero by slug.

const row = (slug: string, name: string, productCount: number, cheapestCount: number): ShopStripRow => ({
  slug,
  name,
  productCount,
  cheapestCount,
});
const chosen = (slug: string, name = slug): ShopChosenRow => ({ slug, name });

describe('categoryShops (TT-4)', () => {
  it('orders by cheapest count, then products sold, then name, then slug', () => {
    const shops = categoryShops(
      [
        row('c', 'Gamma', 9, 1),
        row('z', 'Alfa', 5, 3),
        row('b', 'Beta', 9, 3),
        row('y', 'alfa', 5, 3),
        row('a', 'Delta', 2, 0),
      ],
      [],
    );
    // b (3, 9) before the two at (3, 5); those two share a name at base strength, so the slug decides (y < z).
    expect(shops.map((shop) => shop.slug)).toEqual(['b', 'y', 'z', 'c', 'a']);
  });

  it('compares names without case or accent, before the slug', () => {
    const shops = categoryShops([row('a', 'Óptima', 1, 0), row('b', 'nube', 1, 0), row('c', 'Ancla', 1, 0)], []);
    expect(shops.map((shop) => shop.name)).toEqual(['Ancla', 'nube', 'Óptima']);
  });

  it('tags top every shop tied at the highest count above zero, other above zero, and none at zero (AC 16)', () => {
    const shops = categoryShops([row('a', 'A', 4, 2), row('b', 'B', 3, 2), row('c', 'C', 9, 1), row('d', 'D', 9, 0)], []);
    expect(shops.map((shop) => [shop.slug, shop.cheapestTag])).toEqual([
      ['a', 'top'],
      ['b', 'top'],
      ['c', 'other'],
      ['d', null],
    ]);
  });

  it('gives no tag at all when no shop is ever cheapest', () => {
    const shops = categoryShops([row('a', 'A', 4, 0), row('b', 'B', 3, 0)], []);
    expect(shops.map((shop) => shop.cheapestTag)).toEqual([null, null]);
  });

  it('marks a chosen strip shop in place and keeps its counts', () => {
    const shops = categoryShops([row('a', 'A', 4, 2), row('b', 'B', 3, 1)], [chosen('b', 'B')]);
    expect(shops).toEqual([
      { slug: 'a', name: 'A', productCount: 4, cheapestCount: 2, cheapestTag: 'top', chosen: false },
      { slug: 'b', name: 'B', productCount: 3, cheapestCount: 1, cheapestTag: 'other', chosen: true },
    ]);
  });

  it('appends every chosen shop absent from the list at zero, by slug, after the strip (AC 22)', () => {
    const shops = categoryShops([row('m', 'M', 2, 1)], [chosen('z', 'Zeta'), chosen('m', 'M'), chosen('b', 'Beta')]);
    expect(shops).toEqual([
      { slug: 'm', name: 'M', productCount: 2, cheapestCount: 1, cheapestTag: 'top', chosen: true },
      { slug: 'b', name: 'Beta', productCount: 0, cheapestCount: 0, cheapestTag: null, chosen: true },
      { slug: 'z', name: 'Zeta', productCount: 0, cheapestCount: 0, cheapestTag: null, chosen: true },
    ]);
  });

  it('is empty for no strip row and no chosen shop, and keeps a chosen shop when the strip is empty', () => {
    expect(categoryShops([], [])).toEqual([]);
    expect(categoryShops([], [chosen('a', 'A')])).toEqual([
      { slug: 'a', name: 'A', productCount: 0, cheapestCount: 0, cheapestTag: null, chosen: true },
    ]);
  });

  it('does not reorder its inputs', () => {
    const strip = [row('b', 'B', 1, 0), row('a', 'A', 2, 0)];
    categoryShops(strip, []);
    expect(strip.map((entry) => entry.slug)).toEqual(['b', 'a']);
  });
});
