import { describe, expect, it } from 'vitest';

import { listingShops, lowestPublicOffer, type ListingOfferRow } from '@/server/catalogue/listing-offers';

// S19.12 TT-9 (AC 28, 30, 32 to 34; 05-design D6, D7): a card's lines and figures with a chosen shop set. "Más
// barata" is decided over every public offer before the partition, so a shown line keeps exactly its unfiltered
// flag. Rows come in the reader's order (price, shop name, offer id). Expected values are worked out by hand.

const A = 1;
const B = 2;
const C = 3;
const NAME: Record<number, string> = { [A]: 'Alfa', [B]: 'Beta', [C]: 'Gamma' };
let nextOffer = 100;
const row = (shopId: number, priceCents: number): ListingOfferRow => ({
  offerId: (nextOffer += 1),
  shopId,
  shopName: NAME[shopId],
  priceCents,
});
const shown = (rows: ListingOfferRow[], chosen: number[]) => listingShops(rows, new Set(chosen));
const flagsOf = (result: ReturnType<typeof listingShops>) => result.lines.map((line) => [line.shopName, line.priceCents, line.isBestPrice]);

type Shape = { label: string; rows: ListingOfferRow[] };
const SHAPES: Shape[] = [
  { label: 'three shops, one cheapest', rows: [row(A, 500), row(B, 700), row(C, 900)] },
  { label: 'a tie at the lowest', rows: [row(A, 500), row(B, 500), row(C, 900)] },
  { label: 'all equal', rows: [row(A, 500), row(B, 500)] },
  { label: 'one line', rows: [row(A, 500)] },
  { label: 'a shop with two offers', rows: [row(A, 500), row(A, 600), row(B, 700)] },
  { label: 'one shop, two prices', rows: [row(A, 500), row(A, 600)] },
];

describe('listingShops with a chosen shop set (TT-9)', () => {
  it('shows the cheapest when it is chosen, and the saving over the shown shops', () => {
    const [a, , c] = SHAPES[0].rows;
    const result = shown(SHAPES[0].rows, [A, C]);
    expect(result.lines.map((line) => line.offerId)).toEqual([a.offerId, c.offerId]);
    expect(flagsOf(result)).toEqual([['Alfa', 500, true], ['Gamma', 900, false]]);
    expect(result).toMatchObject({ offerCount: 3, shopCount: 3, savingCents: 400, hiddenShopCount: 1, cheapestHidden: null, samePrice: false });
  });

  it('names the cheapest hidden shop and its price when no shown line is best (AC 32)', () => {
    const result = shown(SHAPES[0].rows, [B, C]);
    expect(flagsOf(result)).toEqual([['Beta', 700, false], ['Gamma', 900, false]]);
    expect(result).toMatchObject({ savingCents: 200, hiddenShopCount: 1, cheapestHidden: { shopName: 'Alfa', priceCents: 500 }, samePrice: false });
  });

  it('keeps the flag on a shown tied shop when the other tied shop is hidden, with no cheapest-hidden', () => {
    const result = shown(SHAPES[1].rows, [B, C]);
    expect(flagsOf(result)).toEqual([['Beta', 500, true], ['Gamma', 900, false]]);
    expect(result).toMatchObject({ savingCents: 400, hiddenShopCount: 1, cheapestHidden: null, samePrice: false });
  });

  it('names the first hidden line at the lowest price when every tied shop is hidden, and no saving for one shown shop', () => {
    const result = shown(SHAPES[1].rows, [C]);
    expect(flagsOf(result)).toEqual([['Gamma', 900, false]]);
    expect(result).toMatchObject({ savingCents: null, hiddenShopCount: 2, cheapestHidden: { shopName: 'Alfa', priceCents: 500 } });
  });

  it('has no best line and no cheapest-hidden when every price is equal, and says so in samePrice', () => {
    const result = shown(SHAPES[2].rows, [B]);
    expect(flagsOf(result)).toEqual([['Beta', 500, false]]);
    expect(result).toMatchObject({ savingCents: null, hiddenShopCount: 1, cheapestHidden: null, samePrice: true });
  });

  it('treats one line as one price, flagged by nothing', () => {
    expect(shown(SHAPES[3].rows, [A])).toMatchObject({ savingCents: null, hiddenShopCount: 0, cheapestHidden: null, samePrice: true });
    expect(listingShops(SHAPES[3].rows)).toMatchObject({ samePrice: true, hiddenShopCount: 0, cheapestHidden: null });
  });

  it('counts a hidden shop with two offers once, and names it at its lowest offer', () => {
    const rows = SHAPES[4].rows;
    const onlyA = shown(rows, [A]);
    expect(flagsOf(onlyA)).toEqual([['Alfa', 500, true], ['Alfa', 600, false]]);
    expect(onlyA).toMatchObject({ savingCents: null, hiddenShopCount: 1, cheapestHidden: null });
    const onlyB = shown(rows, [B]);
    expect(flagsOf(onlyB)).toEqual([['Beta', 700, false]]);
    expect(onlyB).toMatchObject({ hiddenShopCount: 1, cheapestHidden: { shopName: 'Alfa', priceCents: 500 }, samePrice: false });
  });

  it('gives a product sold by one shop no best line and no cheapest-hidden, whatever is chosen (D-4)', () => {
    const rows = SHAPES[5].rows;
    for (const chosen of [null, new Set([A]), new Set([B]), new Set([A, B])]) {
      const result = listingShops(rows, chosen);
      expect(result.lines.some((line) => line.isBestPrice), `${chosen && [...chosen]}`).toBe(false);
      expect(result.cheapestHidden, `${chosen && [...chosen]}`).toBeNull();
    }
    expect(flagsOf(listingShops(rows))).toEqual([['Alfa', 500, false], ['Alfa', 600, false]]);
  });

  it('never changes a shown line\'s flag from its unfiltered one, for every shape and every chosen set (AC 30)', () => {
    const sets = [[A], [B], [C], [A, B], [A, C], [B, C], [A, B, C]];
    for (const { label, rows } of SHAPES) {
      const unfiltered = new Map(listingShops(rows).lines.map((line) => [line.offerId, line.isBestPrice]));
      for (const set of sets) {
        const result = shown(rows, set);
        const kept = rows.filter((entry) => set.includes(entry.shopId)).map((entry) => entry.offerId);
        expect(result.lines.map((line) => line.offerId), `${label}, ${set}`).toEqual(kept);
        for (const line of result.lines) expect(line.isBestPrice, `${label}, ${set}, ${line.offerId}`).toBe(unfiltered.get(line.offerId));
        // offerCount and shopCount stay the product's (the header's "N tiendas", AC 28).
        expect(result.offerCount).toBe(rows.length);
        expect(result.shopCount).toBe(new Set(rows.map((entry) => entry.shopId)).size);
      }
    }
  });

  it('with no chosen set, or every shop chosen, is the card without the filter (AC 34)', () => {
    const rows = SHAPES[0].rows;
    const plain = listingShops(rows);
    expect(plain).toEqual({
      lines: [
        { offerId: rows[0].offerId, shopName: 'Alfa', priceCents: 500, isBestPrice: true },
        { offerId: rows[1].offerId, shopName: 'Beta', priceCents: 700, isBestPrice: false },
        { offerId: rows[2].offerId, shopName: 'Gamma', priceCents: 900, isBestPrice: false },
      ],
      offerCount: 3,
      shopCount: 3,
      savingCents: 400,
      hiddenShopCount: 0,
      cheapestHidden: null,
      samePrice: false,
    });
    expect(listingShops(rows, null)).toEqual(plain);
    expect(shown(rows, [A, B, C])).toEqual(plain);
  });
});

// S19.7 test target 1 (AC 38, 50): the compare record's offer is the product's real lowest public offer, whatever
// the shop filter. Among lines at that price the first shown one wins; with none shown, the first line at it.
describe('lowestPublicOffer (S19.7 test target 1)', () => {
  const pick = (entry: ListingOfferRow) => ({ offerId: entry.offerId, shopName: entry.shopName });

  it('with no filter is the first line', () => {
    const rows = [row(A, 500), row(B, 700), row(C, 900)];
    expect(lowestPublicOffer(rows, null)).toEqual(pick(rows[0]));
  });

  it('with a filter hiding the cheapest is still the cheapest, hidden, line', () => {
    const rows = [row(A, 500), row(B, 700), row(C, 900)];
    expect(lowestPublicOffer(rows, new Set([B, C]))).toEqual({ offerId: rows[0].offerId, shopName: 'Alfa' });
  });

  it('with every price equal under a filter names the first shown line', () => {
    const rows = [row(A, 500), row(B, 500), row(C, 500)];
    expect(lowestPublicOffer(rows, new Set([C, B]))).toEqual({ offerId: rows[1].offerId, shopName: 'Beta' });
  });

  it('with a shown and a hidden line tied at the lowest names the shown one', () => {
    const rows = [row(A, 500), row(B, 500), row(C, 900)];
    expect(lowestPublicOffer(rows, new Set([B]))).toEqual({ offerId: rows[1].offerId, shopName: 'Beta' });
    // A shown line above the lowest price never wins over a hidden one at it.
    expect(lowestPublicOffer(rows, new Set([C]))).toEqual({ offerId: rows[0].offerId, shopName: 'Alfa' });
  });

  it('with one offer is that offer, shown or hidden, and null with none', () => {
    const rows = [row(A, 500)];
    expect(lowestPublicOffer(rows, null)).toEqual(pick(rows[0]));
    expect(lowestPublicOffer(rows, new Set([B]))).toEqual(pick(rows[0]));
    expect(lowestPublicOffer([], null)).toBeNull();
  });
});
