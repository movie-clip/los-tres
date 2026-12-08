// The product page's shops block as a view (S19.13, 06-design § Contract). Pure, like best-price.ts and
// oil-row.ts: no `server-only`, no database, no clock, integer cents only (guardrail 4). Every figure comes
// from the public read's rows; the best flag is the server's (isBestPrice) and is never recomputed here.

import type { CategoryProductCard } from './category-page';
import type { PublicOffer, PublicProductPage } from './product-page';

export type ShopLineEmphasis = 'best' | 'lowest' | 'regular';

export type ShopLineData = {
  /** goPath(offerId); the React key is String(offerId). */
  offerId: number;
  shopName: string;
  /** shopInitials(shopName). */
  initials: string;
  /** Integer > 0. */
  priceCents: number;
  /** priceCents - lowestCents; null exactly when that is 0, so never 0 and never negative. */
  differenceCents: number | null;
  /** best iff isBestPrice; lowest iff not best and at the lowest price; else regular. */
  emphasis: ShopLineEmphasis;
};

export type ShopSpreadLine =
  | { kind: 'none' }
  | { kind: 'same' }
  | { kind: 'amount'; cents: number };

export type ShopsView = {
  /** The read's order (price, shop name, offer id); one line per public offer. */
  lines: ShopLineData[];
  lowestCents: number;
  spread: ShopSpreadLine;
  /** The first line with emphasis 'best', or null when no line is best. */
  firstBest: ShopLineData | null;
  /** The first line, only with two or more lines. */
  from: { priceCents: number; shopName: string } | null;
  /** The earliest priceUpdatedAt among the lines. */
  oldestUpdatedAt: Date;
};

/**
 * The spread line (AC 17, D-10, D-13): the read's shop saving when it is above zero; the same-price
 * sentence only when every line has one price; nothing for one shop, and nothing when the shops'
 * cheapest prices are equal but the lines are not.
 */
function spreadOf(savingCents: number | null, lines: readonly ShopLineData[]): ShopSpreadLine {
  if (savingCents === null) return { kind: 'none' };
  if (savingCents > 0) return { kind: 'amount', cents: savingCents };
  const allEqual = lines.every((line) => line.priceCents === lines[0].priceCents);
  return allEqual ? { kind: 'same' } : { kind: 'none' };
}

/** One offer as both views take it: the product page's PublicOffer or a card's ListingOffer. */
type OfferLine = Pick<PublicOffer, 'offerId' | 'shopName' | 'priceCents' | 'isBestPrice'>;

/** The one line mapping of both views: the read's order kept, the emphasis from the server flag. */
function linesOf(offers: readonly OfferLine[]): { lines: ShopLineData[]; lowestCents: number } {
  const lowestCents = Math.min(...offers.map((offer) => offer.priceCents));
  const lines: ShopLineData[] = offers.map((offer) => {
    const difference = offer.priceCents - lowestCents;
    return {
      offerId: offer.offerId,
      shopName: offer.shopName,
      initials: shopInitials(offer.shopName),
      priceCents: offer.priceCents,
      differenceCents: difference === 0 ? null : difference,
      emphasis: offer.isBestPrice ? 'best' : difference === 0 ? 'lowest' : 'regular',
    };
  });
  return { lines, lowestCents };
}

/** A listing card's shops part (S19.6): the product page's lines and spread rule over the card's lines. */
export type CardShopsView = { lines: ShopLineData[]; lowestCents: number; spread: ShopSpreadLine };

export function buildCardShopsView(card: Pick<CategoryProductCard, 'lines' | 'savingCents'>): CardShopsView {
  const { lines, lowestCents } = linesOf(card.lines);
  return { lines, lowestCents, spread: spreadOf(card.savingCents, lines) };
}

export function buildShopsView(product: Pick<PublicProductPage, 'offers' | 'savingCents'>): ShopsView {
  const { offers } = product;
  const { lines, lowestCents } = linesOf(offers);
  const oldest = Math.min(...offers.map((offer) => offer.priceUpdatedAt.getTime()));
  return {
    lines,
    lowestCents,
    spread: spreadOf(product.savingCents, lines),
    firstBest: lines.find((line) => line.emphasis === 'best') ?? null,
    from: lines.length >= 2 ? { priceCents: lines[0].priceCents, shopName: lines[0].shopName } : null,
    oldestUpdatedAt: new Date(oldest),
  };
}

const LETTER = /\p{L}/u;

/**
 * The tile's two characters (AC 21, 06-design § Contract): the first letter of each of the first two words
 * that hold a letter; with one such word, its first two letters; with none, the first character of the
 * name; '' for an empty name. Upper case in es-ES.
 */
export function shopInitials(name: string): string {
  const trimmed = name.normalize('NFC').trim();
  if (trimmed === '') return '';
  const letters = (word: string) => Array.from(word).filter((char) => LETTER.test(char));
  const words = trimmed.split(/\s+/).map(letters).filter((chars) => chars.length > 0);
  const initials =
    words.length >= 2
      ? words[0][0] + words[1][0]
      : words.length === 1
        ? words[0].slice(0, 2).join('')
        : Array.from(trimmed)[0];
  return initials.toLocaleUpperCase('es-ES');
}
