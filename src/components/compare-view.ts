import type { IllustrationKey } from './CategoryIllustration';

/**
 * S19.7: the compare record and the pure rules of the "Cara a cara" view (04-design § Contract, client side).
 * No React, no client directive: the page builds the records on the server (compare-copy.ts), the client reads
 * them. Absent values are null, never "", 0 or [].
 */

export type CompareOil = {
  /** formatVolumeMl(volumeMl), "4 L". */
  volumeText: string | null;
  /** oil.pricePerLitreCents; scored, lower wins. */
  perLitreCents: number | null;
  /** Category.pricePerLitre and its spoken twin. */
  perLitreText: { text: string; spoken: string } | null;
  /** As the card holds it. */
  viscosity: string | null;
  /** Every token, closed-set order, joined ", ". */
  aceaText: string | null;
  /** Product.oilType.<key>. */
  oilTypeText: string | null;
  /** Never empty; scored by length, higher wins. */
  approvals: string[] | null;
  /** Compare.valueApprovalsCount. */
  approvalsCountText: string | null;
};

export type CompareRecord = {
  /** products.slug, the pick's identity. */
  slug: string;
  title: string;
  brand: string | null;
  illustration: IllustrationKey;
  /** lowestPriceCents, integer > 0; scored, lower wins. */
  priceCents: number;
  priceText: string;
  /** The lowest public offer's shop. */
  shopName: string;
  /** goPath of the lowest public offer. */
  goHref: string;
  /** Integer >= 1; scored, higher wins. */
  shopCount: number;
  shopCountText: string;
  /** Null exactly when the card's oil is null. */
  oil: CompareOil | null;
};

export type ComparePage = {
  /** The pick list key. */
  categorySlug: string;
  /** The engine-oil filter set (S18.4). */
  attributes: boolean;
  /** A shop is chosen: the view's note. */
  shopFilterOn: boolean;
  /** The filter column is drawn: the tray centres over the results from 64rem. */
  filterColumn: boolean;
  /** The product-page address with the current car, `{slug}` left to fill. */
  productHref: string;
};

export type CompareLineKey = 'best-price' | 'per-litre' | 'shops' | 'viscosity' | 'acea' | 'type' | 'approvals';

export type CompareCell = { held: boolean; winner: boolean };
export type CompareLine = { key: CompareLineKey; cells: CompareCell[] };

/**
 * The winner rule (AC 57): all false with fewer than two values, any value missing, or all equal; else every
 * value equal to the best. Integers only, never display text.
 */
export function lineWinners(values: readonly (number | null)[], direction: 'lower' | 'higher'): boolean[] {
  const none = values.map(() => false);
  if (values.length < 2 || values.some((value) => value === null)) return none;
  const numbers = values as readonly number[];
  const best = direction === 'lower' ? Math.min(...numbers) : Math.max(...numbers);
  if (numbers.every((value) => value === best)) return none;
  return numbers.map((value) => value === best);
}

type LineRule = {
  key: CompareLineKey;
  attribute: boolean;
  direction: 'lower' | 'higher' | null;
  value: (pick: CompareRecord) => number | string | null;
};

const LINES: readonly LineRule[] = [
  { key: 'best-price', attribute: false, direction: 'lower', value: (pick) => pick.priceCents },
  { key: 'per-litre', attribute: true, direction: 'lower', value: (pick) => pick.oil?.perLitreCents ?? null },
  { key: 'shops', attribute: false, direction: 'higher', value: (pick) => pick.shopCount },
  { key: 'viscosity', attribute: true, direction: null, value: (pick) => pick.oil?.viscosity ?? null },
  { key: 'acea', attribute: true, direction: null, value: (pick) => pick.oil?.aceaText ?? null },
  { key: 'type', attribute: true, direction: null, value: (pick) => pick.oil?.oilTypeText ?? null },
  { key: 'approvals', attribute: true, direction: 'higher', value: (pick) => pick.oil?.approvals?.length ?? null },
];

/**
 * The view's lines in their fixed order (AC 35 to 37): only Mejor precio and Tiendas off the engine-oil set; a
 * line no pick holds is not drawn; a cell not held reads "Sin dato" and its line has no winner.
 */
export function compareLines(picks: readonly CompareRecord[], attributes: boolean): CompareLine[] {
  return LINES.filter((rule) => attributes || !rule.attribute).flatMap((rule) => {
    const values = picks.map(rule.value);
    if (values.every((value) => value === null)) return [];
    const winners =
      rule.direction === null
        ? values.map(() => false)
        : lineWinners(
            values.map((value) => (typeof value === 'number' ? value : null)),
            rule.direction,
          );
    return [{ key: rule.key, cells: values.map((value, index) => ({ held: value !== null, winner: winners[index] })) }];
  });
}

/**
 * #640: the air left between a focused control and the sticky labels or the region's right edge, in px. It equals
 * --space-1 (0.5rem); a named constant, not a token read, because it is a scroll offset and reading the token would
 * cost a getComputedStyle on every focus.
 */
export const REVEAL_CLEARANCE_PX = 8;

export type RevealGeometry = {
  /** The right edge of the sticky label column. */
  labelRight: number;
  /** The region's inner right edge, without its vertical scrollbar. */
  regionRight: number;
  targetLeft: number;
  targetRight: number;
};

/**
 * #640 S6: the scrollLeft change that brings a focused control clear of the labels (negative) or of the right edge
 * (positive), 0 when it is in view. A control wider than the gap keeps its left edge clear of the labels.
 */
export function revealScrollDelta({ labelRight, regionRight, targetLeft, targetRight }: RevealGeometry): number {
  if (targetLeft < labelRight) return targetLeft - labelRight - REVEAL_CLEARANCE_PX;
  if (targetRight > regionRight) {
    const toRight = targetRight - regionRight + REVEAL_CLEARANCE_PX;
    return Math.min(toRight, Math.max(0, targetLeft - labelRight - REVEAL_CLEARANCE_PX));
  }
  return 0;
}

export type SlotValues = Partial<Record<'title' | 'shop' | 'slug', string>>;

/**
 * Fills a finished template's {title}, {shop} and {slug} in one regex pass, so a value that holds a placeholder
 * is never expanded. A placeholder with no value stays as written.
 */
export function fillSlots(template: string, values: SlotValues): string {
  return template.replace(/\{(title|shop|slug)\}/g, (whole, name: 'title' | 'shop' | 'slug') => values[name] ?? whole);
}
