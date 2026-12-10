import { describe, expect, it } from 'vitest';

import { comparePage } from '@/components/compare-copy';
import type { PublicCategoryPage } from '@/server/catalogue/category-page';
import { productPath, withCar } from '@/server/catalogue/paths';

// S19.7 test target 9 (04-design § Client and server split, § Pick store A4): the page facts of the compare island.

type Facts = Parameters<typeof comparePage>[0];

const shop = (slug: string, chosen: boolean) => ({ slug, chosen }) as unknown as PublicCategoryPage['shops'][number];

function category(o: Partial<Facts> = {}): Facts {
  return {
    slug: 'aceite-de-motor',
    ancestors: [{ slug: 'mantenimiento-del-coche', name: 'Mantenimiento' }] as PublicCategoryPage['ancestors'],
    attributeFilter: {} as PublicCategoryPage['attributeFilter'],
    shops: [shop('uno', false), shop('dos', false)],
    ...o,
  };
}

const CAR = 'seat-leon-iii-2012-2020-1-6-tdi-115cv';
const href = (car: string | null) => (slug: string) => withCar(productPath(slug), car);

describe('comparePage (S19.7 test target 9)', () => {
  it('is null on a group page: no tick, no tray, no provider (AC 7)', () => {
    expect(comparePage(category({ ancestors: [] }), href(null), true)).toBeNull();
  });

  it('marks attributes exactly on the engine-oil filter set (AC 36)', () => {
    expect(comparePage(category(), href(null), true)?.attributes).toBe(true);
    expect(comparePage(category({ attributeFilter: null }), href(null), true)?.attributes).toBe(false);
  });

  it('turns the shop note on exactly when a shop is chosen (AC 42)', () => {
    expect(comparePage(category(), href(null), true)?.shopFilterOn).toBe(false);
    expect(comparePage(category({ shops: [shop('uno', true), shop('dos', false)] }), href(null), true)?.shopFilterOn).toBe(true);
  });

  it('keys the list by the category slug and passes whether the column is drawn', () => {
    const page = comparePage(category(), href(null), false);
    expect(page?.categorySlug).toBe('aceite-de-motor');
    expect(page?.filterColumn).toBe(false);
  });

  it('makes the name link a template that keeps the current car and only it (AC 34, A4)', () => {
    expect(comparePage(category(), href(CAR), true)?.productHref).toBe(`/producto/{slug}?coche=${CAR}`);
    expect(comparePage(category(), href(null), true)?.productHref).toBe('/producto/{slug}');
  });
});
