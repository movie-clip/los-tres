import { describe, expect, it } from 'vitest';

import {
  COMPARE_MAX,
  compareStorageKey,
  offListCount,
  readPicks,
  refreshPicks,
  removePick,
  togglePick,
  writePicks,
  type PickStorage,
} from '@/components/compare-picks';
import type { CompareRecord } from '@/components/compare-view';

// S19.7 test target 8 (04-design § Pick store, AC 12 to 17): the pick store over an injected storage.

function memory(initial: Record<string, string> = {}): PickStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

const throwing: PickStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

function rec(slug: string, o: Partial<CompareRecord> = {}): CompareRecord {
  return {
    slug,
    title: `Producto ${slug}`,
    brand: null,
    illustration: 'filtros-de-aire',
    priceCents: 1299,
    priceText: '12,99 €',
    shopName: 'Uno',
    goHref: '/go/12',
    shopCount: 1,
    shopCountText: '1 tienda',
    oil: null,
    ...o,
  };
}

const stored = (picks: unknown[], v: unknown = 1) => JSON.stringify({ v, picks });

describe('the pick store (S19.7 test target 8)', () => {
  it('keys a list per category and never mixes two', () => {
    expect(compareStorageKey('aceite-de-motor')).toBe('comparar:aceite-de-motor');
    const storage = memory();
    writePicks(storage, 'aceite-de-motor', [rec('a')]);
    writePicks(storage, 'filtros-de-aire', [rec('b'), rec('c')]);
    expect(readPicks(storage, 'aceite-de-motor').map((p) => p.slug)).toEqual(['a']);
    expect(readPicks(storage, 'filtros-de-aire').map((p) => p.slug)).toEqual(['b', 'c']);
    expect(readPicks(storage, 'filtros-de-aceite')).toEqual([]);
  });

  it('round-trips a list, engine-oil facts included, and removes the key when empty', () => {
    const storage = memory();
    const oil = {
      volumeText: '4 L',
      perLitreCents: 649,
      perLitreText: { text: '6,49 €/L', spoken: '6,49 € por litro' },
      viscosity: '5W-30',
      aceaText: 'A3/B4, C3',
      oilTypeText: 'Sintético',
      approvals: ['VW 502.00'],
      approvalsCountText: '1 homologación',
    };
    writePicks(storage, 'x', [rec('a', { oil, brand: 'Castrol' })]);
    expect(readPicks(storage, 'x')).toEqual([rec('a', { oil, brand: 'Castrol' })]);
    writePicks(storage, 'x', []);
    expect(storage.data).toEqual({});
  });

  it('reads a stored list longer than three as its first three', () => {
    const storage = memory({ 'comparar:x': stored([rec('a'), rec('b'), rec('c'), rec('d')]) });
    expect(readPicks(storage, 'x').map((p) => p.slug)).toEqual(['a', 'b', 'c']);
    expect(COMPARE_MAX).toBe(3);
  });

  it.each([
    ['not JSON', '{oops'],
    ['an unknown version', stored([rec('a')], 2)],
    ['no picks array', JSON.stringify({ v: 1 })],
    ['a float price', stored([rec('a', { priceCents: 12.5 })])],
    ['a zero shop count', stored([rec('a', { shopCount: 0 })])],
    ['a /go address of a shop', stored([rec('a', { goHref: 'https://tienda.example/x' })])],
    ['a slug that is no slug', stored([rec('A B')])],
    ['a title that is no string', stored([{ ...rec('a'), title: 3 }])],
    ['a duplicated slug', stored([rec('a'), rec('a')])],
  ])('reads %s as no picks', (_name, value) => {
    expect(readPicks(memory({ 'comparar:x': value }), 'x')).toEqual([]);
  });

  it('reads an unknown drawing key as the generic drawing', () => {
    const storage = memory({ 'comparar:x': stored([{ ...rec('a'), illustration: 'neumaticos' }]) });
    expect(readPicks(storage, 'x')[0].illustration).toBe('generic');
  });

  it('reads and writes nothing through a storage that throws, without throwing', () => {
    expect(readPicks(throwing, 'x')).toEqual([]);
    expect(() => writePicks(throwing, 'x', [rec('a')])).not.toThrow();
    expect(() => writePicks(throwing, 'x', [])).not.toThrow();
  });

  it('toggles: adds in tick order, removes a held pick, and adds nothing when full', () => {
    let picks = togglePick([], rec('a'));
    picks = togglePick(picks, rec('b'));
    expect(picks.map((p) => p.slug)).toEqual(['a', 'b']);
    picks = togglePick(picks, rec('c'));
    expect(togglePick(picks, rec('d')).map((p) => p.slug)).toEqual(['a', 'b', 'c']);
    expect(togglePick(picks, rec('b')).map((p) => p.slug)).toEqual(['a', 'c']);
  });

  it('removes one pick by slug and clears to none', () => {
    const picks = [rec('a'), rec('b')];
    expect(removePick(picks, 'a').map((p) => p.slug)).toEqual(['b']);
    expect(removePick(removePick(picks, 'a'), 'b')).toEqual([]);
  });

  it('refreshes a pick on sight with the page record and keeps an off-list pick as stored', () => {
    const picks = [rec('a', { priceCents: 1500, priceText: '15,00 €' }), rec('gone')];
    const page = [rec('a'), rec('z')];
    const refreshed = refreshPicks(picks, page);
    expect(refreshed).toEqual([rec('a'), rec('gone')]);
    expect(offListCount(refreshed, page)).toBe(1);
    expect(offListCount([], page)).toBe(0);
  });
});
