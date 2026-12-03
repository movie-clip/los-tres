import { describe, expect, it } from 'vitest';

import { countPublicShops, shopSpread, type ShopPrice } from '@/server/catalogue/shop-count';
import { formatEuroCents } from '@/server/money';

// S17.3 (US-17.3) ACs 3 to 6, 8, 15 and 52: the product's shop count and saving are pure integer arithmetic
// over the offer rows the page already holds (06-design § Contract, DL-1). Which offers reach `shopSpread` (the
// visible ones only, AC 12 and 13) is the product reader's, proved against the database in
// integration/product-page.test.ts; this file proves the arithmetic. No database.

const offer = (shopId: number, priceCents: number): ShopPrice => ({ shopId, priceCents });

describe('shopSpread: the shop count (AC 3, 8)', () => {
  it('is zero shops and no saving for no offer', () => {
    expect(shopSpread([])).toEqual({ shopCount: 0, savingCents: null });
  });

  it('is one shop and no saving for one offer', () => {
    expect(shopSpread([offer(1, 2949)])).toEqual({ shopCount: 1, savingCents: null });
  });

  it('counts a shop that holds two offers once, and makes no saving of two offers of one shop at two prices (AC 3, 4, 8)', () => {
    expect(shopSpread([offer(7, 2000), offer(7, 3500)])).toEqual({ shopCount: 1, savingCents: null });
  });

  it('counts each distinct shop once whatever the number of its offers', () => {
    const spread = shopSpread([offer(1, 100), offer(1, 200), offer(2, 300), offer(2, 300), offer(3, 400)]);
    expect(spread.shopCount).toBe(3);
  });
});

describe('shopSpread: the saving is the dearest shop price minus the cheapest shop price (AC 4, 6)', () => {
  it('reads 650 for three shops at 29,49, 33,00 and 35,99 euros: 3599 - 2949, the 6,50 euros of AC 4', () => {
    expect(shopSpread([offer(1, 2949), offer(2, 3300), offer(3, 3599)])).toEqual({ shopCount: 3, savingCents: 650 });
  });

  it('does not depend on the order the offers come in', () => {
    const rows = [offer(1, 2949), offer(2, 3300), offer(3, 3599)];
    expect(shopSpread([...rows].reverse())).toEqual(shopSpread(rows));
    expect(shopSpread([rows[1], rows[2], rows[0]])).toEqual(shopSpread(rows));
  });

  it('takes the lowest offer of each shop as that shop\'s price, so a second offer never widens it', () => {
    // Shop 1 sells at 2000 and 9000; shop 2 at 2500. The shops' prices are 2000 and 2500: 500, never 7000.
    expect(shopSpread([offer(1, 2000), offer(1, 9000), offer(2, 2500)])).toEqual({ shopCount: 2, savingCents: 500 });
    // The dear offer of the cheap shop and the cheap offer of the dear shop do not cross either.
    expect(shopSpread([offer(1, 1000), offer(1, 4000), offer(2, 3000), offer(2, 5000)])).toEqual({ shopCount: 2, savingCents: 2000 });
  });

  it('is zero, not null, when every shop price is equal: the "todas al mismo precio" state (AC 6)', () => {
    expect(shopSpread([offer(1, 1500), offer(2, 1500)])).toEqual({ shopCount: 2, savingCents: 0 });
    expect(shopSpread([offer(1, 1500), offer(1, 1800), offer(2, 1500), offer(3, 1500)])).toEqual({ shopCount: 3, savingCents: 0 });
  });

  it('is one cent for shop prices one cent apart', () => {
    expect(shopSpread([offer(1, 1049), offer(2, 1050)])).toEqual({ shopCount: 2, savingCents: 1 });
  });

  it('is exact integer cents for a four-figure gap: 123 450 cents, with no float made (AC 5, 52)', () => {
    const spread = shopSpread([offer(1, 100), offer(2, 123_550)]);
    expect(spread).toEqual({ shopCount: 2, savingCents: 123_450 });
    expect(Number.isInteger(spread.savingCents)).toBe(true);
    // The site's formatter writes it with the grouping dot and the non-breaking space before the euro sign (AC 5).
    expect(formatEuroCents(spread.savingCents as number)).toBe('1.234,50 €');
  });

  it('stays an exact integer at the largest price the store holds (9 999 999,99 euros)', () => {
    const spread = shopSpread([offer(1, 1), offer(2, 999_999_999)]);
    expect(spread.savingCents).toBe(999_999_998);
  });

  it('is null exactly when fewer than two shops, never a number, and never negative', () => {
    for (const rows of [[], [offer(1, 5)], [offer(1, 5), offer(1, 9)]]) {
      expect(shopSpread(rows).savingCents).toBeNull();
    }
    for (const rows of [[offer(1, 5), offer(2, 5)], [offer(1, 9), offer(2, 5)], [offer(2, 9), offer(1, 5), offer(3, 7)]]) {
      expect(shopSpread(rows).savingCents).toBeGreaterThanOrEqual(0);
    }
  });

  it('does not change the rows it is given', () => {
    const rows = [offer(2, 300), offer(1, 100), offer(1, 200)];
    const before = JSON.stringify(rows);
    shopSpread(rows);
    expect(JSON.stringify(rows)).toBe(before);
  });
});

describe('countPublicShops stays what it was (AC 15)', () => {
  it('still takes no argument: no product, no car, the whole catalogue', () => {
    expect(countPublicShops.length).toBe(0);
  });
});
