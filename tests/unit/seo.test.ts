import { describe, expect, it } from 'vitest';

import { categoryListingSeo, pageSeo } from '@/server/catalogue/seo';

const ORIGIN = 'https://example.test';

describe('pageSeo', () => {
  it('gives an indexable page with an origin an absolute canonical and no robots', () => {
    const seo = pageSeo(ORIGIN, '/producto/x', true);
    expect(seo.alternates).toEqual({ canonical: 'https://example.test/producto/x' });
    expect(seo.robots).toBeUndefined();
  });

  it('keeps ?pagina in a category canonical', () => {
    expect(pageSeo(ORIGIN, '/categoria/f?pagina=2', true).alternates?.canonical).toBe(
      'https://example.test/categoria/f?pagina=2',
    );
  });

  it('gives an indexable page without an origin no canonical and no robots', () => {
    const seo = pageSeo(null, '/producto/x', true);
    expect(seo.alternates).toBeUndefined();
    expect(seo.robots).toBeUndefined();
  });

  it.each([ORIGIN, null])(
    'marks a non-indexable page noindex and never gives it a canonical (origin %s)',
    (origin) => {
      const seo = pageSeo(origin, '/producto/x', false);
      expect(seo.robots).toEqual({ index: false });
      expect(seo.alternates).toBeUndefined();
    },
  );
});

// S20.8 T3 (AC 23, D-D): the category listing's rule, first match wins: car, demo, empty, indexable.
describe('categoryListingSeo', () => {
  const PATH = '/categoria/f';
  const facts = (o: Partial<{ indexable: boolean; openedWithCar: boolean; empty: boolean }>) => ({
    indexable: true,
    openedWithCar: false,
    empty: false,
    ...o,
  });

  it.each([ORIGIN, null])('opened with a car: noindex, no follow key, no canonical, empty or not (origin %s)', (origin) => {
    for (const empty of [false, true]) {
      for (const indexable of [false, true]) {
        expect(categoryListingSeo(origin, PATH, facts({ openedWithCar: true, empty, indexable }))).toEqual({ robots: { index: false } });
      }
    }
  });

  it.each([ORIGIN, null])('demo-only: noindex, no canonical, empty or not (origin %s)', (origin) => {
    for (const empty of [false, true]) {
      expect(categoryListingSeo(origin, PATH, facts({ indexable: false, empty }))).toEqual({ robots: { index: false } });
    }
  });

  it('empty on real data: noindex, follow, and the canonical kept', () => {
    expect(categoryListingSeo(ORIGIN, '/categoria/f?pagina=2', facts({ empty: true }))).toEqual({
      robots: { index: false, follow: true },
      alternates: { canonical: 'https://example.test/categoria/f?pagina=2' },
    });
  });

  it('empty on real data with no origin: noindex, follow, no canonical', () => {
    expect(categoryListingSeo(null, PATH, facts({ empty: true }))).toEqual({ robots: { index: false, follow: true } });
  });

  it('with results on real data: indexable, the canonical with an origin and nothing without', () => {
    expect(categoryListingSeo(ORIGIN, PATH, facts({}))).toEqual({ alternates: { canonical: 'https://example.test/categoria/f' } });
    expect(categoryListingSeo(null, PATH, facts({}))).toEqual({});
  });
});
