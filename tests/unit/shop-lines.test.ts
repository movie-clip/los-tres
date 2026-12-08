import { describe, expect, it } from 'vitest';

import type { ListingOffer } from '@/server/catalogue/listing-offers';
import type { PublicOffer } from '@/server/catalogue/product-page';
import { buildCardShopsView, buildShopsView, shopInitials } from '@/server/catalogue/shop-lines';

// S19.13 T19.13.1 (ACs 17, 20 to 22, 25 to 28): the pure view the product page builds from the public read. The
// best flag is the server's (isBestPrice, best-price.ts); the view never recomputes it. Invented data only.

const AT = new Date('2026-12-01T10:00:00Z');

const offer = (offerId: number, priceCents: number, isBestPrice: boolean, o: Partial<PublicOffer> = {}): PublicOffer => ({
  offerId,
  shopName: `Tienda ${offerId}`,
  priceCents,
  priceUpdatedAt: AT,
  isBestPrice,
  ...o,
});

describe('buildShopsView: the three emphases (AC 20, 25 to 27)', () => {
  it('two distinct prices: the flagged line is best, the dearer one regular', () => {
    const view = buildShopsView({ offers: [offer(1, 4450, true), offer(2, 4785, false)], savingCents: 335 });
    expect(view.lines.map((line) => line.emphasis)).toEqual(['best', 'regular']);
    expect(view.lowestCents).toBe(4450);
    expect(view.firstBest?.offerId).toBe(1);
  });

  it('a tie at the lowest: every flagged line is best, the first best is the first of them', () => {
    const view = buildShopsView({
      offers: [offer(3, 1000, true), offer(4, 1000, true), offer(5, 1200, false)],
      savingCents: 200,
    });
    expect(view.lines.map((line) => line.emphasis)).toEqual(['best', 'best', 'regular']);
    expect(view.firstBest?.offerId).toBe(3);
  });

  it('all equal: no best line, every line at the lowest price (the Primary button, D-5)', () => {
    const view = buildShopsView({ offers: [offer(1, 1500, false), offer(2, 1500, false)], savingCents: 0 });
    expect(view.lines.map((line) => line.emphasis)).toEqual(['lowest', 'lowest']);
    expect(view.firstBest).toBeNull();
  });

  it('one line: at the lowest price, not best', () => {
    const view = buildShopsView({ offers: [offer(1, 2949, false)], savingCents: null });
    expect(view.lines.map((line) => line.emphasis)).toEqual(['lowest']);
    expect(view.firstBest).toBeNull();
  });

  it('takes best only from the server flag: a flag on a dearer line stays, a cheaper unflagged line is lowest', () => {
    // A flag the rule would not give: the view must not correct it, so a server change is the only way to move it.
    const view = buildShopsView({ offers: [offer(1, 1000, false), offer(2, 1300, true)], savingCents: 300 });
    expect(view.lines.map((line) => line.emphasis)).toEqual(['lowest', 'best']);
    expect(view.firstBest?.offerId).toBe(2);
  });
});

describe('buildShopsView: difference and spread (AC 17, 22; D-10, D-13)', () => {
  it('a dearer line carries its integer difference, a line at the lowest carries none (never 0, never negative)', () => {
    const view = buildShopsView({
      offers: [offer(1, 4450, true), offer(2, 4785, false), offer(3, 4910, false)],
      savingCents: 460,
    });
    expect(view.lines.map((line) => line.differenceCents)).toEqual([null, 335, 460]);
    for (const line of view.lines) {
      if (line.differenceCents !== null) {
        expect(Number.isInteger(line.differenceCents)).toBe(true);
        expect(line.differenceCents).toBeGreaterThan(0);
      }
    }
  });

  it('the spread is the saving the read gives, for two shops with distinct prices', () => {
    const view = buildShopsView({ offers: [offer(1, 2949, true), offer(2, 3599, false)], savingCents: 650 });
    expect(view.spread).toEqual({ kind: 'amount', cents: 650 });
  });

  it('two or more shops at one price: the same-price sentence', () => {
    const view = buildShopsView({ offers: [offer(1, 1500, false), offer(2, 1500, false), offer(3, 1500, false)], savingCents: 0 });
    expect(view.spread).toEqual({ kind: 'same' });
    expect(view.lines.every((line) => line.differenceCents === null)).toBe(true);
  });

  it('one shop: neither the spread nor the sentence, also with two offers of that shop', () => {
    expect(buildShopsView({ offers: [offer(1, 2000, false)], savingCents: null }).spread).toEqual({ kind: 'none' });
    expect(buildShopsView({ offers: [offer(1, 2000, true), offer(2, 3500, false)], savingCents: null }).spread).toEqual({ kind: 'none' });
  });

  it('shop A at 10 and 20 and shop B at 10: saving 0 but lines differ, so neither shows (D-13)', () => {
    const view = buildShopsView({
      offers: [
        offer(1, 1000, true, { shopName: 'A' }),
        offer(2, 1000, true, { shopName: 'B' }),
        offer(3, 2000, false, { shopName: 'A' }),
      ],
      savingCents: 0,
    });
    expect(view.spread).toEqual({ kind: 'none' });
    expect(view.lines[2].differenceCents).toBe(1000);
  });
});

describe('buildShopsView: lines, Desde and the oldest time (AC 12, 19, 28, 30)', () => {
  it('keeps the read order, one line per offer, with the name, initials and price as given', () => {
    const view = buildShopsView({
      offers: [offer(7, 1000, true, { shopName: 'Autodoc' }), offer(2, 1200, false, { shopName: 'Autodoc' })],
      savingCents: null,
    });
    expect(view.lines).toEqual([
      { offerId: 7, shopName: 'Autodoc', initials: 'AU', priceCents: 1000, differenceCents: null, emphasis: 'best' },
      { offerId: 2, shopName: 'Autodoc', initials: 'AU', priceCents: 1200, differenceCents: 200, emphasis: 'regular' },
    ]);
  });

  it('Desde is the first line with two or more lines, and absent with one', () => {
    const two = buildShopsView({ offers: [offer(1, 4450, true, { shopName: 'Amazon' }), offer(2, 4785, false)], savingCents: 335 });
    expect(two.from).toEqual({ priceCents: 4450, shopName: 'Amazon' });
    expect(buildShopsView({ offers: [offer(1, 4450, false)], savingCents: null }).from).toBeNull();
  });

  it('the oldest time is the earliest update among the lines, wherever it sits', () => {
    const oldest = new Date('2026-11-28T08:00:00Z');
    const view = buildShopsView({
      offers: [
        offer(1, 1000, true, { priceUpdatedAt: new Date('2026-12-01T09:00:00Z') }),
        offer(2, 1100, false, { priceUpdatedAt: oldest }),
        offer(3, 1200, false, { priceUpdatedAt: new Date('2026-12-01T11:00:00Z') }),
      ],
      savingCents: 200,
    });
    expect(view.oldestUpdatedAt.getTime()).toBe(oldest.getTime());
  });
});

// S19.6 T19.6.2 (TT-5; AC 19 to 21, 23, 23a): the card's shops view, from the reader's lines and saving only. The
// emphasis comes from the server flag, the difference from the lowest line, the spread from the read's saving.
const line = (offerId: number, priceCents: number, isBestPrice: boolean, shopName = `Tienda ${offerId}`): ListingOffer => ({
  offerId,
  shopName,
  priceCents,
  isBestPrice,
});

describe('buildCardShopsView: emphasis, difference and spread of a card (TT-5)', () => {
  it('two distinct prices: the flagged line is best, the dearer one regular with its difference; the spread is the saving', () => {
    const view = buildCardShopsView({ lines: [line(1, 4450, true), line(2, 4785, false)], savingCents: 335 });
    expect(view).toEqual({
      lines: [
        { offerId: 1, shopName: 'Tienda 1', initials: 'TI', priceCents: 4450, differenceCents: null, emphasis: 'best' },
        { offerId: 2, shopName: 'Tienda 2', initials: 'TI', priceCents: 4785, differenceCents: 335, emphasis: 'regular' },
      ],
      lowestCents: 4450,
      spread: { kind: 'amount', cents: 335 },
    });
  });

  it('a tie at the lowest: every flagged line is best and carries no difference', () => {
    const view = buildCardShopsView({ lines: [line(3, 1000, true), line(4, 1000, true), line(5, 1200, false)], savingCents: 200 });
    expect(view.lines.map((entry) => entry.emphasis)).toEqual(['best', 'best', 'regular']);
    expect(view.lines.map((entry) => entry.differenceCents)).toEqual([null, null, 200]);
  });

  it('all equal: no best line, every line at the lowest price, the same-price sentence', () => {
    const view = buildCardShopsView({ lines: [line(1, 1500, false), line(2, 1500, false)], savingCents: 0 });
    expect(view.lines.map((entry) => entry.emphasis)).toEqual(['lowest', 'lowest']);
    expect(view.lines.every((entry) => entry.differenceCents === null)).toBe(true);
    expect(view.spread).toEqual({ kind: 'same' });
  });

  it('one line: at the lowest price, not best, no spread', () => {
    const view = buildCardShopsView({ lines: [line(1, 2949, false)], savingCents: null });
    expect(view.lines.map((entry) => entry.emphasis)).toEqual(['lowest']);
    expect(view.spread).toEqual({ kind: 'none' });
  });

  it('a shop whose second offer is the dearest line: the spread is the saving between shops, not the line range', () => {
    // Shop A at 1000 and 1900, shop B at 1200: the saving between shops is 200, the dearest line 900 above.
    const view = buildCardShopsView({
      lines: [line(1, 1000, true, 'A'), line(2, 1200, false, 'B'), line(3, 1900, false, 'A')],
      savingCents: 200,
    });
    expect(view.spread).toEqual({ kind: 'amount', cents: 200 });
    expect(view.lines.map((entry) => entry.differenceCents)).toEqual([null, 200, 900]);
  });

  it('one shop with two offers: no spread, the dearer line still carries its difference', () => {
    const view = buildCardShopsView({ lines: [line(1, 2000, true, 'A'), line(2, 3500, false, 'A')], savingCents: null });
    expect(view.spread).toEqual({ kind: 'none' });
    expect(view.lines.map((entry) => entry.differenceCents)).toEqual([null, 1500]);
  });

  it('takes best only from the server flag, as the product page view does', () => {
    const view = buildCardShopsView({ lines: [line(1, 1000, false), line(2, 1300, true)], savingCents: 300 });
    expect(view.lines.map((entry) => entry.emphasis)).toEqual(['lowest', 'best']);
  });

  it('leaves buildShopsView unchanged: the same lines and spread for the same offers', () => {
    const offers = [offer(1, 4450, true), offer(2, 4785, false)];
    const page = buildShopsView({ offers, savingCents: 335 });
    const card = buildCardShopsView({
      lines: offers.map(({ offerId, shopName, priceCents, isBestPrice }) => ({ offerId, shopName, priceCents, isBestPrice })),
      savingCents: 335,
    });
    expect(card.lines).toEqual(page.lines);
    expect(card.spread).toEqual(page.spread);
    expect(card.lowestCents).toBe(page.lowestCents);
  });
});

describe('shopInitials: one rule (AC 21)', () => {
  it.each([
    ['two words', 'Tienda Demo', 'TD'],
    ['three words take the first two', 'Tienda Demo Tres', 'TD'],
    ['one word', 'Amazon', 'AM'],
    ['accents', 'Ñandú Óleos', 'ÑÓ'],
    ['an accented one-word name', 'éxito', 'ÉX'],
    ['a digit word is skipped', '24 Recambios', 'RE'],
    ['digits inside a word are not letters', 'A1B', 'AB'],
    ['punctuation first', '(Norauto) Madrid', 'NM'],
    ['a one-letter word', 'X', 'X'],
    ['no letters: the first character', '24/7', '2'],
    ['no letters, leading spaces', '  #1  ', '#'],
    ['surrounding spaces', '   Autodoc   Pro  ', 'AP'],
    ['a very long word', 'Supercalifragilisticoespialidoso', 'SU'],
    ['lower case is raised', 'oscaro', 'OS'],
    ['empty', '', ''],
    ['only spaces', '   ', ''],
  ])('%s: %j gives %j', (_case, name, expected) => {
    expect(shopInitials(name)).toBe(expected);
  });

  it('composes a decomposed accent first, so the tile shows one letter', () => {
    expect(shopInitials('éxito')).toBe('ÉX');
  });
});
