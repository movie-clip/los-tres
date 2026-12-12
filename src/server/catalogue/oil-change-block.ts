import { OIL_CHANGE_PARTS, type OilChangePartKey } from './oil-change-parts';

// The backend/frontend contract of the home's oil-change block (S19.8, 06-design § Contract) and its pure step.
// No server-only and no database: the reader (oil-change.ts) gives it one pick per part. Money is integer cents
// (guardrail 4); no shipping anywhere. No shop id leaves this step.

/** One row of the reader's statement, before the pure step. shopId never leaves the server module. */
export type OilChangePick = {
  slug: string;
  title: string;
  volumeMl: number | null;
  offerId: number;
  priceCents: number;
  /** For the shop count only. */
  shopId: number;
  shopName: string;
};

export type OilChangeOffer = {
  /** offers.id of the chosen product's lowest visible offer (listing order). The /go/<offerId> target. */
  offerId: number;
  /** Integer cents > 0, EUR, IVA included, no shipping. The product's min visible offer price. */
  priceCents: number;
  /** shops.name of that offer. Never empty. */
  shopName: string;
};

export type OilChangeProduct = {
  /** products.slug. Link: withCar(productPath(slug), carSlug). */
  slug: string;
  /** Never empty. The product link's text. */
  title: string;
  /**
   * The held volume in millilitres, only when the part's category has the engine-oil filter set (S18.4);
   * null otherwise. Written by formatVolumeMl only. Integer > 0 or null.
   */
  volumeMl: number | null;
  offer: OilChangeOffer;
};

export type OilChangePart = {
  /** From OIL_CHANGE_PARTS: picks the message name and stands as data-part. */
  key: OilChangePartKey;
  /** From OIL_CHANGE_PARTS, never from a category row: the slot link's target and the drawing's key. */
  categorySlug: string;
  /** The category page answers: a level-2 category with this slug is in the home tree's children. Car-independent. */
  hasPublicPage: boolean;
  /** The cheapest fitting product, or null: the empty slot. */
  product: OilChangeProduct | null;
};

export type OilChangeSum =
  /** All five parts have a product. sumCents = the five prices added as integers; shopCount = distinct shops, 1..5. */
  | { state: 'sum'; sumCents: number; shopCount: number }
  /** One to four parts have no product: no figure of any kind. */
  | { state: 'missing' };

export type OilChangeBlock = {
  /** Always five, in OIL_CHANGE_PARTS order. */
  parts: OilChangePart[];
  sum: OilChangeSum;
};

/**
 * Pure. `picks` holds one pick per part key that has a fitting product; `publicCategorySlugs` the slugs of the
 * tree's level-2 categories. Null exactly when no part has a product (AC 12).
 */
export function toOilChangeBlock(
  picks: ReadonlyMap<OilChangePartKey, OilChangePick>,
  publicCategorySlugs: ReadonlySet<string>,
): OilChangeBlock | null {
  const parts: OilChangePart[] = OIL_CHANGE_PARTS.map(({ key, categorySlug }) => {
    const pick = picks.get(key);
    return {
      key,
      categorySlug,
      hasPublicPage: publicCategorySlugs.has(categorySlug),
      product:
        pick === undefined
          ? null
          : {
              slug: pick.slug,
              title: pick.title,
              volumeMl: pick.volumeMl,
              offer: { offerId: pick.offerId, priceCents: pick.priceCents, shopName: pick.shopName },
            },
    };
  });
  const chosen = OIL_CHANGE_PARTS.flatMap(({ key }) => {
    const pick = picks.get(key);
    return pick === undefined ? [] : [pick];
  });
  if (chosen.length === 0) return null;
  const sum: OilChangeSum =
    chosen.length === OIL_CHANGE_PARTS.length
      ? {
          state: 'sum',
          sumCents: chosen.reduce((total, pick) => total + pick.priceCents, 0),
          shopCount: new Set(chosen.map((pick) => pick.shopId)).size,
        }
      : { state: 'missing' };
  return { parts, sum };
}
