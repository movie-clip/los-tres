import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicCategoryPage, type CategoryProductCard } from '@/server/catalogue/category-page';
import { getPublicProductBySlug, type PublicProductPage } from '@/server/catalogue/product-page';
import { getPublicSearchPage } from '@/server/catalogue/search-page';

import { insertCategory, insertFeed, insertOffer, insertProduct, insertShop } from '../support/catalogue';
import { resetDatabase } from '../support/db';

vi.setConfig({ testTimeout: 30_000 });

// S19.6 T19.6.2 (TT-2; AC 16, 22, 35): a listing card's lines are the product page's offers, in its order, with
// its best flags, shop count and saving, on the category reader (leaf and group) and the search reader. The world
// holds a price tie ordered by shop name, a shop with two offers, and two offers of one shop at one price (ordered
// by offer id); the offers are inserted out of that order, so the order is the reader's and not the insert's.

const TERM = 'lineasparidad';
const GROUP = 'grupo-lineas';
const LEAF = 'hoja-lineas';
const MANY = 'filtro-lineas-varias';
const ONE = 'filtro-lineas-una';

let expected: number[] = [];

beforeAll(async () => {
  await resetDatabase();
  const group = await insertCategory({ slug: GROUP, name: 'Grupo líneas' });
  const leaf = await insertCategory({ slug: LEAF, name: 'Hoja líneas', parentId: group.id });
  const feedOf = async (name: string) => insertFeed((await insertShop({ name })).id);
  const zeta = await feedOf('Zeta Recambios');
  const alfa = await feedOf('Alfa Recambios');
  const beta = await feedOf('Beta Recambios');

  const many = await insertProduct({ slug: MANY, title: `Filtro ${TERM} varias`, categoryId: leaf.id });
  const zeta1000 = await insertOffer({ productId: many.id, feedId: zeta, priceCents: 1000, externalId: 'z-1000' });
  const alfa1500 = await insertOffer({ productId: many.id, feedId: alfa, priceCents: 1500, externalId: 'a-1500' });
  const beta1200b = await insertOffer({ productId: many.id, feedId: beta, priceCents: 1200, externalId: 'b-1200-1' });
  const alfa1000 = await insertOffer({ productId: many.id, feedId: alfa, priceCents: 1000, externalId: 'a-1000' });
  const beta1200a = await insertOffer({ productId: many.id, feedId: beta, priceCents: 1200, externalId: 'b-1200-2' });
  // Price, then shop name (Alfa before Zeta at 1000), then offer id (Beta's two at 1200).
  expected = [alfa1000, zeta1000, beta1200b, beta1200a, alfa1500];

  const one = await insertProduct({ slug: ONE, title: `Filtro ${TERM} una`, categoryId: leaf.id });
  await insertOffer({ productId: one.id, feedId: zeta, priceCents: 900, externalId: 'z-900' });
});
afterAll(async () => {
  await closeDb();
});

async function productPage(slug: string): Promise<PublicProductPage> {
  const page = await getPublicProductBySlug(slug);
  if (page === null) throw new Error(`${slug} has no page`);
  return page;
}

async function readerCards(reader: 'leaf' | 'group' | 'search'): Promise<CategoryProductCard[]> {
  if (reader === 'search') {
    const page = await getPublicSearchPage(TERM, 1);
    if (page?.state !== 'results') throw new Error('no search results');
    return page.products;
  }
  const page = await getPublicCategoryPage(reader === 'leaf' ? LEAF : GROUP, 1, null, 'price-asc');
  if (page === null) throw new Error(`${reader} has no page`);
  return page.products;
}

describe('a card\'s lines equal the product page\'s offers (TT-2, AC 16, 22, 35)', () => {
  it('pins the world: the product page itself lists the five offers in price, shop name, offer id order', async () => {
    const page = await productPage(MANY);
    expect(page.offers.map((offer) => offer.offerId)).toEqual(expected);
    expect(page.offers.map((offer) => offer.isBestPrice)).toEqual([true, true, false, false, false]);
    expect(page.shopCount).toBe(3);
    expect(page.savingCents).toBe(200);
  });

  it.each(['leaf', 'group', 'search'] as const)('%s: lines, order, flags, shop count and saving are the product page\'s', async (reader) => {
    const list = await readerCards(reader);
    for (const slug of [MANY, ONE]) {
      const card = list.find((entry) => entry.slug === slug);
      if (card === undefined) throw new Error(`${slug} is not listed on ${reader}`);
      const page = await productPage(slug);
      expect(card.lines, slug).toEqual(
        page.offers.map(({ offerId, shopName, priceCents, isBestPrice }) => ({ offerId, shopName, priceCents, isBestPrice })),
      );
      expect(card.shopCount, slug).toBe(page.shopCount);
      expect(card.savingCents, slug).toBe(page.savingCents);
      expect(card.offerCount, slug).toBe(card.lines.length);
      expect(card.lowestPriceCents, slug).toBe(card.lines[0].priceCents);
    }
    const many = list.find((entry) => entry.slug === MANY)!;
    // A shop with two offers: two lines, one shop in the count.
    expect(many.lines.filter((line) => line.shopName === 'Beta Recambios')).toHaveLength(2);
    expect(many.shopCount).toBe(3);
    expect(many.offerCount).toBe(5);
    const one = list.find((entry) => entry.slug === ONE)!;
    expect(one.savingCents).toBeNull();
    expect(one.shopCount).toBe(1);
  });
});
