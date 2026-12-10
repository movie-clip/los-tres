import { describe, expect, it } from 'vitest';

import {
  compareLines,
  fillSlots,
  lineWinners,
  REVEAL_CLEARANCE_PX,
  revealScrollDelta,
  type CompareOil,
  type CompareRecord,
} from '@/components/compare-view';

// S19.7 test targets 6 and 7 (04-design § Test targets, § Decisions): the winner rule over integers and the
// table's lines. Expected values are the story's (AC 37, 56, 57), written out here.

const OIL: CompareOil = {
  volumeText: '4 L',
  perLitreCents: 649,
  perLitreText: { text: '6,49 €/L', spoken: '6,49 € por litro' },
  viscosity: '5W-30',
  aceaText: 'A3/B4',
  oilTypeText: 'Sintético',
  approvals: ['VW 502.00', 'MB 229.5'],
  approvalsCountText: '2 homologaciones',
};

function pick(slug: string, o: Partial<CompareRecord> = {}): CompareRecord {
  return {
    slug,
    title: `Producto ${slug}`,
    brand: 'Castrol',
    illustration: 'aceite-de-motor',
    priceCents: 2595,
    priceText: '25,95 €',
    shopName: 'Uno',
    goHref: '/go/1',
    shopCount: 2,
    shopCountText: '2 tiendas',
    oil: OIL,
    ...o,
  };
}

describe('lineWinners (S19.7 test target 6, AC 57)', () => {
  it('marks the lowest when lower wins and the highest when higher wins', () => {
    expect(lineWinners([2990, 3150, 3300], 'lower')).toEqual([true, false, false]);
    expect(lineWinners([4, 2, 3], 'higher')).toEqual([true, false, false]);
    expect(lineWinners([3150, 2990], 'lower')).toEqual([false, true]);
  });

  it('marks every value tied at the best', () => {
    expect(lineWinners([2990, 2990, 3300], 'lower')).toEqual([true, true, false]);
    expect(lineWinners([5, 2, 5], 'higher')).toEqual([true, false, true]);
  });

  it('marks nothing when all values are equal', () => {
    expect(lineWinners([2990, 2990], 'lower')).toEqual([false, false]);
    expect(lineWinners([3, 3, 3], 'higher')).toEqual([false, false, false]);
  });

  it('marks nothing when any value is missing, with two and with three picks', () => {
    expect(lineWinners([649, null], 'lower')).toEqual([false, false]);
    expect(lineWinners([649, 700, null], 'lower')).toEqual([false, false, false]);
    expect(lineWinners([null, 1, 2], 'higher')).toEqual([false, false, false]);
  });

  it('marks nothing with fewer than two values', () => {
    expect(lineWinners([5], 'higher')).toEqual([false]);
    expect(lineWinners([], 'lower')).toEqual([]);
  });

  it('compares integers, never text: 999 is lower than 1000', () => {
    expect(lineWinners([1000, 999], 'lower')).toEqual([false, true]);
    expect(lineWinners([10, 9], 'higher')).toEqual([true, false]);
  });
});

const keys = (lines: ReturnType<typeof compareLines>) => lines.map((line) => line.key);

describe('compareLines (S19.7 test target 7, AC 35 to 37, 41, 57)', () => {
  it('draws the seven lines in order on an engine-oil category', () => {
    expect(keys(compareLines([pick('a'), pick('b')], true))).toEqual([
      'best-price',
      'per-litre',
      'shops',
      'viscosity',
      'acea',
      'type',
      'approvals',
    ]);
  });

  it('draws Mejor precio and Tiendas only on a category without a filter set', () => {
    expect(keys(compareLines([pick('a', { oil: null }), pick('b', { oil: null })], false))).toEqual([
      'best-price',
      'shops',
    ]);
  });

  it('does not draw a line no pick holds, and marks Sin dato cells with no winner where some lack it', () => {
    const lines = compareLines(
      [
        pick('a', { oil: { ...OIL, oilTypeText: null, approvals: null, approvalsCountText: null, perLitreCents: 649 } }),
        pick('b', { oil: { ...OIL, oilTypeText: null, perLitreCents: null, perLitreText: null } }),
      ],
      true,
    );
    expect(keys(lines)).not.toContain('type');
    const perLitre = lines.find((line) => line.key === 'per-litre');
    expect(perLitre?.cells).toEqual([
      { held: true, winner: false },
      { held: false, winner: false },
    ]);
    const approvals = lines.find((line) => line.key === 'approvals');
    expect(approvals?.cells).toEqual([
      { held: false, winner: false },
      { held: true, winner: false },
    ]);
  });

  it('scores price lower, shops higher and approvals by count higher', () => {
    const lines = compareLines(
      [
        pick('a', { priceCents: 1000, shopCount: 2, oil: { ...OIL, approvals: ['x', 'y', 'z'] } }),
        pick('b', { priceCents: 999, shopCount: 4, oil: { ...OIL, approvals: ['zzzzzzzzzzzzzzzzzzzz'] } }),
      ],
      true,
    );
    const winners = (key: string) => lines.find((line) => line.key === key)?.cells.map((cell) => cell.winner);
    expect(winners('best-price')).toEqual([false, true]);
    expect(winners('shops')).toEqual([false, true]);
    expect(winners('approvals')).toEqual([true, false]);
  });

  it('gives no approvals winner to two picks with the same number of approvals, whatever the lists', () => {
    const lines = compareLines(
      [
        pick('a', { oil: { ...OIL, approvals: ['VW 502.00', 'MB 229.5'] } }),
        pick('b', { oil: { ...OIL, approvals: ['BMW LL-04', 'Ford WSS-M2C948-B'] } }),
      ],
      true,
    );
    expect(lines.find((line) => line.key === 'approvals')?.cells).toEqual([
      { held: true, winner: false },
      { held: true, winner: false },
    ]);
  });

  it('scores Precio / litro lower (CR-9)', () => {
    const lines = compareLines(
      [pick('a', { oil: { ...OIL, perLitreCents: 712 } }), pick('b', { oil: { ...OIL, perLitreCents: 649 } })],
      true,
    );
    expect(lines.find((line) => line.key === 'per-litre')?.cells.map((cell) => cell.winner)).toEqual([false, true]);
  });

  it('never marks Viscosidad, ACEA or Tipo, even when they differ', () => {
    const lines = compareLines(
      [pick('a'), pick('b', { oil: { ...OIL, viscosity: '10W-40', aceaText: 'C3', oilTypeText: 'Mineral' } })],
      true,
    );
    for (const key of ['viscosity', 'acea', 'type']) {
      expect(lines.find((line) => line.key === key)?.cells.map((cell) => cell.winner), key).toEqual([false, false]);
    }
  });
});

describe('fillSlots (S19.7 test target 7)', () => {
  it('fills {title}, {shop} and {slug}', () => {
    expect(fillSlots('Ir a {shop}', { shop: 'Uno' })).toBe('Ir a Uno');
    expect(fillSlots('/producto/{slug}?coche=x', { slug: 'castrol' })).toBe('/producto/castrol?coche=x');
  });

  it('fills in one pass: a title holding {shop} is not expanded', () => {
    expect(fillSlots('Quitar {title} en {shop}', { title: 'Raro {shop}', shop: 'Uno' })).toBe('Quitar Raro {shop} en Uno');
  });

  it('leaves a placeholder with no value and any other brace text as it is', () => {
    expect(fillSlots('{title} {count}', {})).toBe('{title} {count}');
  });
});

// #640 S6 (601 run, test target T2-c): a control focused in a product column is scrolled clear of the sticky labels
// on the left and of the region's right edge, by the 8 px clearance (--space-1). Figures are px, worked by hand.
describe('revealScrollDelta (#640 S6, T2-c)', () => {
  const region = { labelRight: 128, regionRight: 300 };

  it('keeps the clearance at 8 px, the size of --space-1', () => {
    expect(REVEAL_CLEARANCE_PX).toBe(8);
  });

  it('scrolls back (negative) when the control is hidden under the labels', () => {
    expect(revealScrollDelta({ ...region, targetLeft: 100, targetRight: 200 })).toBe(-36);
  });

  it('scrolls on (positive) when the control is cut by the right edge', () => {
    expect(revealScrollDelta({ ...region, targetLeft: 250, targetRight: 330 })).toBe(38);
  });

  it('does not scroll when the control is in view, edges included', () => {
    expect(revealScrollDelta({ ...region, targetLeft: 150, targetRight: 250 })).toBe(0);
    expect(revealScrollDelta({ ...region, targetLeft: 128, targetRight: 300 })).toBe(0);
  });

  it('never moves the left edge under the labels when the control is wider than the gap', () => {
    // Right-edge rule alone would be 68 and put the left edge at 82, under the labels; it stops at 136.
    expect(revealScrollDelta({ labelRight: 128, regionRight: 200, targetLeft: 150, targetRight: 260 })).toBe(14);
    // Hidden on both sides: the left edge wins.
    expect(revealScrollDelta({ labelRight: 128, regionRight: 200, targetLeft: 100, targetRight: 260 })).toBe(-36);
  });
});
