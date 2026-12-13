import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { GET as getSitemapIndex } from '@/app/(public)/sitemap.xml/route';
import { GET as getSitemapFile } from '@/app/(public)/sitemaps/[file]/route';
import robots from '@/app/robots';
import { closeDb, getDb } from '@/db/client';
import { offers, products } from '@/db/schema';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { CATEGORY_PAGE_SIZE, getPublicCategoryPage } from '@/server/catalogue/category-page';
import { NO_ATTRIBUTE_SELECTION, type AttributeSelection, type CategorySearchParams } from '@/server/catalogue/category-query';

import { engineOilTarget, filterTarget, insertOilProduct, type OilSpec } from '../support/attributes';
import {
  insertCollectedFeed,
  insertFeed,
  insertFitment,
  insertShop,
  insertVehicle,
  setOfferRemoved,
  vehicleIdBySlug,
} from '../support/catalogue';
import { fiveTargets, rootCategory } from '../support/categories';
import { resetDatabase } from '../support/db';
import { stubLocalFlag } from '../support/local-flag';
import { nextRequest, startRequest } from '../support/next-request';

// S15.5, the story's test plan at integration (ACs 1, 2, 4 to 6, 10 to 14, 16, 17, 18, 28, 31 to 57). One seeded
// world per describe, built once and read by every case of it, so the file stays inside the integration budget.
// A world is a handful of oil products with their stored attributes written directly (seams scan `src` only).
// What the page does with the numbers (hrefs, bar, column, the note's words) is
// tests/unit/category-filters-components.test.ts; here the real loader feeds the real page where a link or a
// markup claim needs the data.

// A hang guard at over ten times the slowest case of this file (0006 rule 4); the Vitest default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// Hoisted by vitest. The page and its metadata look their copy up through next-intl/server, which needs a request:
// the real es-ES messages, so the note and the empty copy are the ones a visitor reads.
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof createTranslator>[0]),
  };
});
// The selected car (S5.7) comes from the headers the proxy sets; `startRequest` gives the page one.
vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDb();
});

const OIL = 'aceite-de-motor';
type Page = NonNullable<Awaited<ReturnType<typeof getPublicCategoryPage>>>;
type Options = { page?: number; brand?: string | null; sort?: 'price-asc' | 'price-desc' | 'name'; car?: number | null };

const select = (over: Partial<AttributeSelection>): AttributeSelection => ({ ...NO_ATTRIBUTE_SELECTION, ...over });

/** The loader's eight positional arguments, in its order, for a selection. */
const load = (slug: string, selection: AttributeSelection = NO_ATTRIBUTE_SELECTION, o: Options = {}) =>
  getPublicCategoryPage(
    slug,
    o.page ?? 1,
    o.brand ?? null,
    o.sort ?? 'price-asc',
    o.car ?? null,
    selection.viscosity,
    selection.volumeMl,
    selection.acea,
  );

async function must(selection: AttributeSelection = NO_ATTRIBUTE_SELECTION, o: Options = {}, slug = OIL): Promise<Page> {
  const page = await load(slug, selection, o);
  if (page === null) throw new Error(`the loader answered null for ${slug}`);
  return page;
}

const slugsOf = (page: Page): string[] => page.products.map((card) => card.slug);
const filterOf = (page: Page) => {
  if (page.attributeFilter === null) throw new Error('the page has no attribute filter');
  return page.attributeFilter;
};
const groupOf = (page: Page, key: 'viscosity' | 'volume' | 'acea') =>
  filterOf(page).groups.find((group) => group.key === key);
/** [label, count] of a group's options, in display order. */
const optionsOf = (page: Page, key: 'viscosity' | 'volume' | 'acea') =>
  groupOf(page, key)?.options.map((option) => [option.label, option.count] as const);
const selectedOf = (page: Page, key: 'viscosity' | 'volume' | 'acea') => groupOf(page, key)?.selected?.label;
const brandsOf = (page: Page) => page.brands.map((brand) => [brand.slug, brand.productCount] as const);
const groupKeys = (page: Page) => filterOf(page).groups.map((group) => group.key);

async function seedOil(world: OilSpec[], first = 1000): Promise<number> {
  const feedId = await insertFeed((await insertShop()).id);
  for (const [index, spec] of world.entries()) {
    await insertOilProduct({ ...spec, prices: [first + index * 100], feedId });
  }
  return feedId;
}

// ---------------------------------------------------------------------------
// The oil world: eight products, three brands, every group drawn.
// ---------------------------------------------------------------------------

const OIL_WORLD: OilSpec[] = [
  { slug: 'a', brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000, acea: ['C3'] },
  { slug: 'b', brand: 'Castrol', viscosity: '5W-30', volumeMl: 5000, acea: ['A3/B4', 'C3'] },
  { slug: 'c', brand: 'Mobil', viscosity: '10W-40', volumeMl: 4000, acea: ['A3/B4'] },
  { slug: 'd', brand: 'Mobil', viscosity: '5W-30', volumeMl: null, acea: null },
  { slug: 'e', brand: 'Shell', viscosity: '0W-20', volumeMl: 1000, acea: ['C5'] },
  { slug: 'f', brand: 'Shell', viscosity: null, volumeMl: null, acea: null },
  { slug: 'g', brand: 'Shell', viscosity: '10W-40', volumeMl: 5000, acea: ['A3/B4', 'C2'] },
  { slug: 'h', brand: 'Castrol', viscosity: null, volumeMl: 4000, acea: ['C3'] },
];

describe('the oil world: groups, options and counts (AC 1, 2, 8, 31 to 35, 40, 41)', () => {
  beforeAll(async () => {
    await resetDatabase();
    await seedOil(OIL_WORLD);
  });

  it('draws the three groups and no other, with the counts of the listed set and no selection active (AC 1, 8)', async () => {
    const page = await must();
    expect(page.state).toBe('results');
    expect(page.productCount).toBe(8);
    expect(slugsOf(page)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(groupKeys(page)).toEqual(['viscosity', 'volume', 'acea']);
    expect(filterOf(page).activeKeys).toEqual([]);
    expect(filterOf(page).leftOutCount).toBe(0);
    expect(filterOf(page).selection).toEqual(NO_ATTRIBUTE_SELECTION);
    // The closed-set order of viscosity and ACEA, volume ascending, values as written (AC 40, 41).
    expect(optionsOf(page, 'viscosity')).toEqual([['0W-20', 1], ['5W-30', 3], ['10W-40', 2]]);
    expect(optionsOf(page, 'volume')).toEqual([['1\u00a0L', 1], ['4\u00a0L', 3], ['5\u00a0L', 2]]);
    // A product holding two tokens counts once under each: the counts add up to more than the products (AC 33).
    expect(optionsOf(page, 'acea')).toEqual([['A3/B4', 3], ['C2', 1], ['C3', 3], ['C5', 1]]);
    for (const key of ['viscosity', 'volume', 'acea'] as const) {
      expect(selectedOf(page, key)).toBeUndefined();
    }
  });

  it('narrows to the products holding the value, one group at a time (AC 10, 11, 12)', async () => {
    expect(slugsOf(await must(select({ viscosity: '5W-30' })))).toEqual(['a', 'b', 'd']);
    expect(slugsOf(await must(select({ viscosity: '10W-40' })))).toEqual(['c', 'g']);
    expect(slugsOf(await must(select({ volumeMl: 4000 })))).toEqual(['a', 'c', 'h']);
    expect(slugsOf(await must(select({ acea: 'C3' })))).toEqual(['a', 'b', 'h']);
    // A product holding two tokens is found under each of them.
    expect(slugsOf(await must(select({ acea: 'A3/B4' })))).toEqual(['b', 'c', 'g']);
    expect(slugsOf(await must(select({ acea: 'C2' })))).toEqual(['g']);
  });

  it('matches a volume as the written value, never as a range (AC 11, D-9)', async () => {
    for (const volumeMl of [3999, 4001, 4500, 1, 999_999]) {
      const page = await must(select({ volumeMl }));
      expect(page.state, String(volumeMl)).toBe('no-match');
      expect(page.productCount, String(volumeMl)).toBe(0);
    }
    expect((await must(select({ volumeMl: 4000 }))).productCount).toBe(3);
  });

  it('combines the selections of two or three groups by AND (AC 13)', async () => {
    expect(slugsOf(await must(select({ viscosity: '10W-40', volumeMl: 5000 })))).toEqual(['g']);
    expect(slugsOf(await must(select({ viscosity: '5W-30', acea: 'C3' })))).toEqual(['a', 'b']);
    expect(slugsOf(await must(select({ viscosity: '5W-30', volumeMl: 5000, acea: 'A3/B4' })))).toEqual(['b']);
    expect((await must(select({ viscosity: '5W-30', volumeMl: 1000 }))).productCount).toBe(0);
  });

  it('orders the narrowed list as it orders any list, and keeps the brand beside the selection (AC 14)', async () => {
    const five = select({ viscosity: '5W-30' });
    expect(slugsOf(await must(five, { sort: 'price-desc' }))).toEqual(['d', 'b', 'a']);
    expect(slugsOf(await must(five, { sort: 'name' }))).toEqual(['a', 'b', 'd']);
    expect(slugsOf(await must(five, { brand: 'castrol' }))).toEqual(['a', 'b']);
    expect(slugsOf(await must(five, { brand: 'mobil' }))).toEqual(['d']);
  });

  it('counts each option under the other selections and the brand, drops zero options, keeps the selected one (AC 31, 32, 34)', async () => {
    const one = await must(select({ viscosity: '5W-30' }));
    expect(one.productCount).toBe(3);
    // Its own group counts under the other two selections (none): unchanged, and the selected count is the list.
    expect(optionsOf(one, 'viscosity')).toEqual([['0W-20', 1], ['5W-30', 3], ['10W-40', 2]]);
    expect(selectedOf(one, 'viscosity')).toBe('5W-30');
    expect(groupOf(one, 'viscosity')?.selected?.count).toBe(one.productCount);
    // The others count under the viscosity: 1 l and C2, C5 hold nothing there and are not offered.
    expect(optionsOf(one, 'volume')).toEqual([['4\u00a0L', 1], ['5\u00a0L', 1]]);
    expect(optionsOf(one, 'acea')).toEqual([['A3/B4', 1], ['C3', 2]]);

    const two = await must(select({ viscosity: '5W-30', volumeMl: 4000 }));
    expect(two.productCount).toBe(1);
    expect(optionsOf(two, 'viscosity')).toEqual([['5W-30', 1], ['10W-40', 1]]);
    expect(optionsOf(two, 'volume')).toEqual([['4\u00a0L', 1], ['5\u00a0L', 1]]);
    expect(optionsOf(two, 'acea')).toEqual([['C3', 1]]);

    // A selected option no product holds under the others stays, at zero; the unselected zeros do not.
    const none = await must(select({ viscosity: '0W-20', volumeMl: 4000 }));
    expect(none.productCount).toBe(0);
    expect(optionsOf(none, 'viscosity')).toEqual([['0W-20', 0], ['5W-30', 1], ['10W-40', 1]]);
    expect(groupOf(none, 'viscosity')?.selected?.count).toBe(0);
    expect(optionsOf(none, 'volume')).toEqual([['1\u00a0L', 1], ['4\u00a0L', 0]]);
    expect(groupOf(none, 'volume')?.options.find((option) => option.selected)?.label).toBe('4\u00a0L');
  });

  it('keeps a group drawn with no option but its selection chip when the others empty it (AC 35, D-9)', async () => {
    const none = await must(select({ viscosity: '0W-20', volumeMl: 4000 }));
    expect(groupKeys(none)).toEqual(['viscosity', 'volume', 'acea']);
    expect(groupOf(none, 'acea')?.options).toEqual([]);
    expect(groupOf(none, 'acea')?.selected).toBeNull();
  });

  it('never makes a group vanish under a selection, its own or another (AC 35)', async () => {
    const before = groupKeys(await must());
    for (const selection of [
      select({ viscosity: '5W-30' }),
      select({ volumeMl: 5000 }),
      select({ acea: 'C2' }),
      select({ viscosity: '10W-40', volumeMl: 5000, acea: 'C2' }),
      select({ viscosity: '15W-40' }),
    ]) {
      expect(groupKeys(await must(selection)), JSON.stringify(selection)).toEqual(before);
    }
  });

  it('gives every option a link whose selection lists exactly the products its count says (D-5, AC 32)', async () => {
    for (const selection of [
      NO_ATTRIBUTE_SELECTION,
      select({ viscosity: '5W-30' }),
      select({ viscosity: '5W-30', volumeMl: 4000 }),
      select({ acea: 'C3' }),
    ]) {
      const page = await must(selection);
      for (const group of filterOf(page).groups) {
        for (const option of group.options) {
          const target = await must(option.selection);
          const label = `${JSON.stringify(selection)} ${group.key} ${option.label}`;
          if (option.selected) {
            // The selected option's own count is the page's list; its link is the cleared one.
            expect(option.count, label).toBe(page.productCount);
            expect(option.selection, label).toEqual(group.cleared);
          } else {
            expect(target.productCount, label).toBe(option.count);
          }
        }
      }
    }
  });

  it('answers the same as an independent count for every combination of three groups (AC 10 to 13, 31 to 35)', async () => {
    const VISCOSITIES = [null, '5W-30', '10W-40', '0W-20'];
    const VOLUMES = [null, 4000, 5000, 1000];
    const ACEAS = [null, 'C3', 'A3/B4', 'C5'];
    const groupTokens = (key: 'viscosity' | 'volume' | 'acea', spec: OilSpec): string[] => {
      if (key === 'viscosity') return spec.viscosity === null ? [] : [spec.viscosity];
      if (key === 'volume') return spec.volumeMl === null ? [] : [String(spec.volumeMl)];
      return spec.acea ?? [];
    };
    const holds = (spec: OilSpec, sel: AttributeSelection) =>
      (sel.viscosity === null || spec.viscosity === sel.viscosity) &&
      (sel.volumeMl === null || spec.volumeMl === sel.volumeMl) &&
      (sel.acea === null || (spec.acea ?? []).includes(sel.acea));
    const field = { viscosity: 'viscosity', volume: 'volumeMl', acea: 'acea' } as const;

    let calls = 0;
    for (const viscosity of VISCOSITIES) {
      for (const volumeMl of VOLUMES) {
        for (const acea of ACEAS) {
          const sel = select({ viscosity, volumeMl, acea });
          const label = JSON.stringify(sel);
          const page = await must(sel);
          calls += 1;

          const listed = OIL_WORLD.filter((spec) => holds(spec, sel));
          expect(page.productCount, label).toBe(listed.length);
          expect(slugsOf(page).sort(), label).toEqual(listed.map((spec) => spec.slug));
          const leftOut = OIL_WORLD.filter(
            (spec) =>
              (sel.viscosity !== null && spec.viscosity === null) ||
              (sel.volumeMl !== null && spec.volumeMl === null) ||
              (sel.acea !== null && spec.acea === null),
          ).length;
          expect(filterOf(page).leftOutCount, label).toBe(leftOut);

          const expectedGroups: string[] = [];
          for (const key of ['viscosity', 'volume', 'acea'] as const) {
            const selected = sel[field[key]];
            const distinct = new Set(OIL_WORLD.flatMap((spec) => groupTokens(key, spec)));
            if (distinct.size < 2 && selected === null) continue;
            expectedGroups.push(key);
            const counts = new Map<string, number>();
            for (const spec of OIL_WORLD.filter((candidate) => holds(candidate, { ...sel, [field[key]]: null }))) {
              for (const token of groupTokens(key, spec)) counts.set(token, (counts.get(token) ?? 0) + 1);
            }
            if (selected !== null && !counts.has(String(selected))) counts.set(String(selected), 0);
            const expected = [...counts]
              .filter(([token, count]) => count > 0 || token === String(selected))
              .sort(([a], [b]) => a.localeCompare(b));
            const group = groupOf(page, key);
            const actual = (group?.options ?? [])
              .map((option) => [key === 'volume' ? option.value : option.label, option.count] as [string, number])
              .sort(([a], [b]) => a.localeCompare(b));
            expect(actual, `${label} ${key}`).toEqual(expected);
          }
          expect(groupKeys(page), label).toEqual(expectedGroups);
        }
      }
    }
    expect(calls).toBe(64);
  });
});

describe('the left-out count (AC 46 to 52)', () => {
  beforeAll(async () => {
    await resetDatabase();
    await seedOil(OIL_WORLD);
  });

  const leftOut = async (selection: AttributeSelection, o: Options = {}) => filterOf(await must(selection, o)).leftOutCount;

  it('counts a listed product that holds no value for the attribute of an active filter', async () => {
    // f and h hold no viscosity; a different value (10W-40, 0W-20) is not "left out".
    expect(await leftOut(select({ viscosity: '5W-30' }))).toBe(2);
    expect(await leftOut(select({ viscosity: '10W-40' }))).toBe(2);
    expect(await leftOut(select({ volumeMl: 4000 }))).toBe(2);
    expect(await leftOut(select({ acea: 'C3' }))).toBe(2);
  });

  it('counts a product once however many filters it lacks, and one lacking either of two filters once', async () => {
    // viscosity null: f, h; acea null: d, f. f lacks both and counts once.
    expect(await leftOut(select({ viscosity: '5W-30', acea: 'C3' }))).toBe(3);
    // volume null: d, f; acea null: d, f. Both lack both.
    expect(await leftOut(select({ volumeMl: 4000, acea: 'C3' }))).toBe(2);
    // d lacks volume, f and h lack viscosity: three, not four.
    expect(await leftOut(select({ viscosity: '5W-30', volumeMl: 4000 }))).toBe(3);
  });

  it('is zero with no selection, and the list is then every product (AC 47, 51)', async () => {
    const page = await must();
    expect(filterOf(page).leftOutCount).toBe(0);
    expect(page.productCount).toBe(8);
  });

  it('does not offer a left-out product as an option or list it under a "not stated" group (AC 48)', async () => {
    const page = await must(select({ viscosity: '5W-30' }));
    expect(slugsOf(page)).not.toContain('f');
    expect(slugsOf(page)).not.toContain('h');
    for (const group of filterOf(page).groups) {
      for (const option of group.options) {
        expect(option.label).not.toBe('');
        expect(option.count).toBeGreaterThanOrEqual(0);
      }
    }
    // The product stays in the category and is listed again once the selection is gone (AC 48, 51).
    const cleared = await must(groupOf(page, 'viscosity')?.cleared ?? NO_ATTRIBUTE_SELECTION);
    expect(slugsOf(cleared)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  });

  it('counts when the narrowed list is empty (AC 49)', async () => {
    const page = await must(select({ viscosity: '15W-40' }));
    expect(page.productCount).toBe(0);
    expect(filterOf(page).leftOutCount).toBe(2);
  });

  it('counts within the brand: a product of another brand is not left out of this list (A-1)', async () => {
    // Castrol: h has no viscosity. Mobil: none. Shell: f.
    expect(await leftOut(select({ viscosity: '5W-30' }), { brand: 'castrol' })).toBe(1);
    expect(await leftOut(select({ viscosity: '5W-30' }), { brand: 'mobil' })).toBe(0);
    expect(await leftOut(select({ viscosity: '5W-30' }), { brand: 'shell' })).toBe(1);
  });
});

describe('a well-formed value no listed product holds (AC 16, 29, 50)', () => {
  beforeAll(async () => {
    await resetDatabase();
    await seedOil(OIL_WORLD);
  });

  it('answers page 1 with the no-match state, nothing listed and one page', async () => {
    for (const selection of [select({ viscosity: '15W-40' }), select({ volumeMl: 123_456 }), select({ acea: 'C9' })]) {
      const page = await must(selection);
      expect(page.state, JSON.stringify(selection)).toBe('no-match');
      expect(page.productCount).toBe(0);
      expect(page.pageCount).toBe(1);
      expect(page.page).toBe(1);
      expect(page.products).toEqual([]);
      expect(page.categoryProductCount).toBe(8);
    }
  });

  it('keeps the selection removable: its group draws and offers the selected value at zero (AC 26, A-4)', async () => {
    const page = await must(select({ viscosity: '15W-40' }));
    expect(optionsOf(page, 'viscosity')).toEqual([['0W-20', 1], ['5W-30', 3], ['10W-40', 2], ['15W-40', 0]]);
    expect(selectedOf(page, 'viscosity')).toBe('15W-40');
    expect(filterOf(page).activeKeys).toEqual(['viscosity']);
  });

  it('answers a page past the first as missing, though page 1 is never missing (AC 28, 29)', async () => {
    expect(await load(OIL, select({ viscosity: '15W-40' }), { page: 1 })).not.toBeNull();
    expect(await load(OIL, select({ viscosity: '15W-40' }), { page: 2 })).toBeNull();
  });
});

describe('the brand beside the selection and the brand counts (AC 43 to 45, 35, A-1, A-3)', () => {
  beforeAll(async () => {
    await resetDatabase();
    await seedOil(OIL_WORLD);
  });

  it('counts a brand over the whole subtree with no selection, whatever brand is selected (AC 45)', async () => {
    const whole = [['castrol', 3], ['shell', 3], ['mobil', 2]];
    expect(brandsOf(await must())).toEqual(whole);
    expect(brandsOf(await must(NO_ATTRIBUTE_SELECTION, { brand: 'mobil' }))).toEqual(whole);
    expect(brandsOf(await must(NO_ATTRIBUTE_SELECTION, { brand: 'no-existe' }))).toEqual(whole);
  });

  it('draws the groups, options and counts of the whole category for a brand that names no chip, alone and beside a selection (US-17.5, AC 2, 5, 6)', async () => {
    const plain = await must();
    const unknown = await must(NO_ATTRIBUTE_SELECTION, { brand: 'no-existe' });
    expect(unknown.selectedBrand).toBeNull();
    expect(unknown.state).toBe('results');
    expect(slugsOf(unknown)).toEqual(slugsOf(plain));
    expect(groupKeys(unknown)).toEqual(['viscosity', 'volume', 'acea']);
    expect(filterOf(unknown)).toEqual(filterOf(plain));

    const selection = select({ viscosity: '5W-30' });
    const beside = await must(selection, { brand: 'no-existe' });
    const plainBeside = await must(selection);
    expect(slugsOf(beside)).toEqual(slugsOf(plainBeside));
    expect(filterOf(beside)).toEqual(filterOf(plainBeside));
    expect(filterOf(beside).activeKeys).toEqual(['viscosity']);

    // A selection nobody holds is the plain read's no-match, not a brand dead end.
    const nobody = select({ viscosity: '15W-40' });
    const none = await must(nobody, { brand: 'no-existe' });
    expect(none.state).toBe('no-match');
    expect(none.state).toBe((await must(nobody)).state);
    expect(filterOf(none)).toEqual(filterOf(await must(nobody)));
  });

  it('counts a brand as the page would list it with that brand chosen and every selection kept (AC 43)', async () => {
    const page = await must(select({ viscosity: '5W-30' }));
    expect(Object.fromEntries(brandsOf(page))).toEqual({ castrol: 2, mobil: 1, shell: 0 });
    const both = await must(select({ viscosity: '5W-30', acea: 'C3' }));
    expect(Object.fromEntries(brandsOf(both))).toEqual({ castrol: 2, mobil: 0, shell: 0 });
  });

  it('does not let the selected brand narrow the other chips (AC 43)', async () => {
    const withMobil = await must(select({ viscosity: '5W-30' }), { brand: 'mobil' });
    expect(Object.fromEntries(brandsOf(withMobil))).toEqual({ castrol: 2, mobil: 1, shell: 0 });
    expect(slugsOf(withMobil)).toEqual(['d']);
  });

  it('keeps a brand at zero in the read, selected or not, for the page to drop but the selected one (AC 44)', async () => {
    const shell = await must(select({ viscosity: '5W-30' }), { brand: 'shell' });
    expect(shell.state).toBe('no-match');
    expect(shell.selectedBrand).toMatchObject({ slug: 'shell', productCount: 0 });
    expect(brandsOf(shell).map(([slug]) => slug)).toContain('shell');
    // The selection stays removable: its group still draws and offers the value, at zero under this brand.
    expect(optionsOf(shell, 'viscosity')).toEqual([['0W-20', 1], ['5W-30', 0], ['10W-40', 1]]);
  });

  it('decides a group on the listed set including the brand: one value in the brand draws no group (AC 2, A-1)', async () => {
    const castrol = await must(NO_ATTRIBUTE_SELECTION, { brand: 'castrol' });
    expect(groupKeys(castrol)).toEqual(['volume', 'acea']);
    expect(optionsOf(castrol, 'volume')).toEqual([['4\u00a0L', 2], ['5\u00a0L', 1]]);
    expect(optionsOf(castrol, 'acea')).toEqual([['A3/B4', 1], ['C3', 3]]);
  });

  it('draws that group once it holds a selection, with the one value the brand holds (A-4, AC 35)', async () => {
    const castrol = await must(select({ viscosity: '5W-30' }), { brand: 'castrol' });
    expect(groupKeys(castrol)).toEqual(['viscosity', 'volume', 'acea']);
    expect(optionsOf(castrol, 'viscosity')).toEqual([['5W-30', 2]]);
    expect(optionsOf(castrol, 'volume')).toEqual([['4\u00a0L', 1], ['5\u00a0L', 1]]);
    expect(optionsOf(castrol, 'acea')).toEqual([['A3/B4', 1], ['C3', 2]]);
    expect(castrol.productCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Pagination over the narrowed list.
// ---------------------------------------------------------------------------

describe('pages of the narrowed list (AC 14, 28)', () => {
  beforeAll(async () => {
    await resetDatabase();
    // 26 products at 5W-30 (two pages) and 4 at 10W-40 (one page); one brand.
    const world: OilSpec[] = Array.from({ length: 30 }, (_, index) => ({
      slug: `p-${String(index).padStart(2, '0')}`,
      brand: 'Castrol',
      viscosity: index < 26 ? '5W-30' : '10W-40',
      volumeMl: null,
      acea: null,
    }));
    await seedOil(world, 1000);
  });

  it('counts the pages of the narrowed list, not of the category (AC 28)', async () => {
    expect(CATEGORY_PAGE_SIZE).toBe(24);
    const whole = await must();
    expect([whole.productCount, whole.pageCount]).toEqual([30, 2]);
    const five = await must(select({ viscosity: '5W-30' }));
    expect([five.productCount, five.pageCount]).toEqual([26, 2]);
    const ten = await must(select({ viscosity: '10W-40' }));
    expect([ten.productCount, ten.pageCount]).toEqual([4, 1]);
  });

  it('answers a page past the last of the narrowed list as missing, and the last page as itself (AC 28)', async () => {
    const five = select({ viscosity: '5W-30' });
    expect((await must(five, { page: 2 })).products).toHaveLength(2);
    expect(await load(OIL, five, { page: 3 })).toBeNull();
    // Page 2 of the whole list exists; with the 10W-40 selection it does not.
    expect(await load(OIL, NO_ATTRIBUTE_SELECTION, { page: 2 })).not.toBeNull();
    expect(await load(OIL, select({ viscosity: '10W-40' }), { page: 2 })).toBeNull();
  });

  it('continues the narrowed list across pages with no repeat and no gap, in either sort (AC 14)', async () => {
    const five = select({ viscosity: '5W-30' });
    for (const sort of ['price-asc', 'price-desc'] as const) {
      const first = slugsOf(await must(five, { page: 1, sort }));
      const second = slugsOf(await must(five, { page: 2, sort }));
      const all = [...first, ...second];
      expect(new Set(all).size, sort).toBe(26);
      expect(all.every((slug) => Number(slug.slice(2)) < 26), sort).toBe(true);
    }
    const ascending = slugsOf(await must(five, { page: 1, sort: 'price-asc' }));
    expect(ascending[0]).toBe('p-00');
    expect(slugsOf(await must(five, { page: 1, sort: 'price-desc' }))[0]).toBe('p-25');
  });

  it('keeps the counts and the groups the same on every page of the narrowed list (AC 32)', async () => {
    const five = select({ viscosity: '5W-30' });
    const [one, two] = [await must(five, { page: 1 }), await must(five, { page: 2 })];
    expect(filterOf(two)).toEqual(filterOf(one));
    expect(optionsOf(two, 'viscosity')).toEqual(optionsOf(one, 'viscosity'));
  });
});

// ---------------------------------------------------------------------------
// What the public must not see (guardrails 1 and 2, AC 36 to 39, 53).
// ---------------------------------------------------------------------------

describe('values the public must not see are no option, no count and no selection result (AC 36 to 39, 53)', () => {
  const BASE: OilSpec[] = [
    { slug: 'v1', brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000, acea: ['C3'] },
    { slug: 'v2', brand: 'Castrol', viscosity: '10W-40', volumeMl: 5000, acea: ['A3/B4'] },
  ];
  // Each hostile product holds a value no visible product holds, so any trace of it is a leak.
  const HOSTILE = {
    unapprovedFeed: { viscosity: '0W-20', volumeMl: 1000, acea: ['C5'] },
    unapprovedShop: { viscosity: '15W-40', volumeMl: 3000, acea: ['C4'] },
    hiddenProduct: { viscosity: '20W-50', volumeMl: 2000, acea: ['C6'] },
    hiddenOffer: { viscosity: '5W-40', volumeMl: 6000, acea: ['C1'] },
    removedOffer: { viscosity: '0W-30', volumeMl: 7000, acea: ['C7'] },
    collected: { viscosity: '10W-30', volumeMl: 9000, acea: ['A5/B5'] },
    otherCategory: { viscosity: '5W-20', volumeMl: 8000, acea: ['C2'] },
  };

  beforeAll(async () => {
    await resetDatabase();
    const visible = await seedOil(BASE);
    const spec = (slug: string, values: (typeof HOSTILE)[keyof typeof HOSTILE]) => ({
      slug,
      brand: 'Castrol',
      ...values,
    });
    // An unapproved feed.
    const unapproved = await insertFeed((await insertShop()).id, { isApproved: false });
    await insertOilProduct({ ...spec('h-feed', HOSTILE.unapprovedFeed), feedId: unapproved });
    // An unapproved shop with an approved feed.
    const closedShop = await insertShop({ isApproved: false });
    await insertOilProduct({ ...spec('h-shop', HOSTILE.unapprovedShop), feedId: await insertFeed(closedShop.id) });
    // A hidden product.
    await insertOilProduct({ ...spec('h-product', HOSTILE.hiddenProduct), feedId: visible, isHidden: true });
    // A product whose only offer is hidden, and one whose only offer is removed.
    const hiddenOffer = await insertOilProduct({ ...spec('h-offer', HOSTILE.hiddenOffer), feedId: visible });
    await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, hiddenOffer.offerIds[0]));
    const removed = await insertOilProduct({ ...spec('h-removed', HOSTILE.removedOffer), feedId: visible });
    await setOfferRemoved(removed.offerIds[0], true);
    // A collected product: listed only where the local flag is on beside a loopback origin. Marked, as a product a
    // collected row creates is: since S7.7 an unmarked product never takes a collected offer's text (US-7.7 AC 20).
    const collected = await insertCollectedFeed();
    const collectedProduct = await insertOilProduct({ ...spec('h-collected', HOSTILE.collected), feedId: collected.feedId });
    await getDb().update(products).set({ isCollected: true }).where(eq(products.id, collectedProduct.id));
    // A product of another category that holds stored values (D-26: stored whatever the category).
    await insertOilProduct({
      ...spec('h-other', HOSTILE.otherCategory),
      feedId: visible,
      categoryId: (await filterTarget()).id,
    });
  });

  const allLabels = (page: Page) =>
    filterOf(page).groups.flatMap((group) => group.options.map((option) => `${group.key}:${option.label}`));
  const hostileSelections = (only: (keyof typeof HOSTILE)[]): AttributeSelection[] =>
    only.flatMap((key) => [
      select({ viscosity: HOSTILE[key].viscosity }),
      select({ volumeMl: HOSTILE[key].volumeMl }),
      select({ acea: HOSTILE[key].acea[0] }),
    ]);
  const NEVER = ['unapprovedFeed', 'unapprovedShop', 'hiddenProduct', 'hiddenOffer', 'removedOffer', 'otherCategory'] as const;

  it('offers only the values of the visible products, and counts only them (AC 36, 38, 39)', async () => {
    const page = await must();
    expect(page.productCount).toBe(2);
    expect(slugsOf(page)).toEqual(['v1', 'v2']);
    expect(allLabels(page)).toEqual(['viscosity:5W-30', 'viscosity:10W-40', 'volume:4\u00a0L', 'volume:5\u00a0L', 'acea:A3/B4', 'acea:C3']);
    expect(optionsOf(page, 'viscosity')).toEqual([['5W-30', 1], ['10W-40', 1]]);
    expect(filterOf(page).leftOutCount).toBe(0);
  });

  it('lists nothing for a value only an unapproved, hidden, removed, collected or foreign product holds (AC 36, 38, 39)', async () => {
    for (const selection of hostileSelections([...NEVER, 'collected'])) {
      const page = await must(selection);
      const label = JSON.stringify(selection);
      expect(page.state, label).toBe('no-match');
      expect(page.productCount, label).toBe(0);
      expect(page.products, label).toEqual([]);
      // The selection stays removable and counts zero; no other option picked up the hidden product.
      expect(filterOf(page).groups.flatMap((group) => (group.selected === null ? [] : [group.selected.count])), label).toEqual([0]);
      // Both visible products hold every attribute, so nothing is left out of the filter either.
      expect(filterOf(page).leftOutCount, label).toBe(0);
    }
  });

  it('lists under any selection only products the unselected page lists (AC 53)', async () => {
    const whole = new Set(slugsOf(await must()));
    for (const selection of [
      select({ viscosity: '5W-30' }),
      select({ volumeMl: 5000 }),
      select({ acea: 'C3' }),
      select({ viscosity: '10W-40', volumeMl: 5000 }),
    ]) {
      for (const slug of slugsOf(await must(selection))) expect(whole.has(slug), `${slug}`).toBe(true);
    }
  });

  it('shows a collected value only where the local flag is on beside a loopback origin (AC 38, guardrail 2)', async () => {
    stubLocalFlag('on');
    const on = await must();
    expect(slugsOf(on).sort()).toEqual(['h-collected', 'v1', 'v2']);
    expect(optionsOf(on, 'viscosity')).toEqual([['5W-30', 1], ['10W-30', 1], ['10W-40', 1]]);
    expect(slugsOf(await must(select({ viscosity: '10W-30' })))).toEqual(['h-collected']);
    // The flag lifts only the collected wall: the other hostile products stay out.
    for (const selection of hostileSelections([...NEVER])) {
      expect((await must(selection)).productCount, JSON.stringify(selection)).toBe(0);
    }
    vi.unstubAllEnvs();

    for (const mode of ['off', 'on-https', 'on-http', 'on-private', 'on-unparsable', 'on-no-origin'] as const) {
      stubLocalFlag(mode);
      const page = await must();
      expect(slugsOf(page), mode).toEqual(['v1', 'v2']);
      expect(allLabels(page).join(), mode).not.toContain('10W-30');
      expect((await must(select({ viscosity: '10W-30' }))).productCount, mode).toBe(0);
      vi.unstubAllEnvs();
    }
  });
});

// ---------------------------------------------------------------------------
// With a selected car (AC 14, 37, 52, A-1, A-6, D-10).
// ---------------------------------------------------------------------------

describe('with a selected car: the car narrows the listed set, then the selection narrows it (AC 14, 37, 52)', () => {
  let carId = 0;
  let carSlug = '';
  const CAR_WORLD: (OilSpec & { fit: 'fits' | 'unknown' | 'no-fit' })[] = [
    { slug: 'c1', brand: 'Castrol', viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], fit: 'fits' },
    { slug: 'c2', brand: 'Castrol', viscosity: '10W-40', volumeMl: 5000, acea: ['A3/B4'], fit: 'fits' },
    { slug: 'c3', brand: 'Mobil', viscosity: '5W-30', volumeMl: null, acea: ['C3'], fit: 'unknown' },
    { slug: 'c4', brand: 'Mobil', viscosity: null, volumeMl: null, acea: null, fit: 'unknown' },
    { slug: 'c5', brand: 'Shell', viscosity: '0W-20', volumeMl: 1000, acea: ['C5'], fit: 'no-fit' },
    { slug: 'c6', brand: 'Shell', viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], fit: 'no-fit' },
  ];

  beforeAll(async () => {
    await resetDatabase();
    const car = await insertVehicle();
    carId = car.id;
    carSlug = car.slug;
    const otherId = (await insertVehicle()).id;
    const fitFeed = await insertFeed((await insertShop()).id);
    const feedId = await insertFeed((await insertShop()).id);
    for (const [index, { fit, ...spec }] of CAR_WORLD.entries()) {
      const product = await insertOilProduct({ ...spec, prices: [1000 + index * 100], feedId });
      if (fit === 'fits') await insertFitment(product.id, carId, fitFeed);
      if (fit === 'no-fit') await insertFitment(product.id, otherId, fitFeed);
    }
  });

  const carPage = (selection: AttributeSelection = NO_ATTRIBUTE_SELECTION, o: Options = {}) =>
    must(selection, { ...o, car: carId });

  it('lists the fits, then the no-data products, and counts the three with no selection', async () => {
    const page = await carPage();
    expect(slugsOf(page)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(page.products.map((card) => card.fitGroup)).toEqual(['fits', 'fits', 'unknown', 'unknown']);
    expect(page.fit).toEqual({ fitsCount: 2, unknownCount: 2, leftOutCount: 2 });
    expect(page.productCount).toBe(4);
  });

  it('offers no value, and counts no product, that only a left-out product holds (AC 37)', async () => {
    const page = await carPage();
    // c5 (0W-20, 1 l, C5) fits another vehicle only; c6 holds values others hold.
    expect(optionsOf(page, 'viscosity')).toEqual([['5W-30', 2], ['10W-40', 1]]);
    expect(optionsOf(page, 'volume')).toEqual([['4\u00a0L', 1], ['5\u00a0L', 1]]);
    expect(optionsOf(page, 'acea')).toEqual([['A3/B4', 1], ['C3', 2]]);
    // Selecting it lists nothing and counts it nowhere.
    const left = await carPage(select({ viscosity: '0W-20' }));
    expect(left.productCount).toBe(0);
    expect(left.state).toBe('all-left-out');
    expect(optionsOf(left, 'viscosity')).toEqual([['0W-20', 0], ['5W-30', 2], ['10W-40', 1]]);
  });

  it('narrows the groups of fits and no data and the counts line, and leaves the car left-out count to the car (AC 14, A-6)', async () => {
    const page = await carPage(select({ viscosity: '5W-30' }));
    expect(slugsOf(page)).toEqual(['c1', 'c3']);
    expect(page.products.map((card) => card.fitGroup)).toEqual(['fits', 'unknown']);
    // c6 fits another vehicle and holds 5W-30: left out for the car. c5 fails the car and the selection: counted nowhere.
    expect(page.fit).toEqual({ fitsCount: 1, unknownCount: 1, leftOutCount: 1 });
  });

  it('states both counts and each says what it counts, and they can differ (AC 52)', async () => {
    const page = await carPage(select({ volumeMl: 4000 }));
    expect(slugsOf(page)).toEqual(['c1']);
    // The car: only c6 fits another vehicle and holds 4 l. The attribute: c3 and c4 hold no volume.
    expect(page.fit?.leftOutCount).toBe(1);
    expect(filterOf(page).leftOutCount).toBe(2);
  });

  it('keeps the invariant: the three car counts add up to the no-car list of the same selection (D-10)', async () => {
    for (const selection of [
      NO_ATTRIBUTE_SELECTION,
      select({ viscosity: '5W-30' }),
      select({ volumeMl: 4000 }),
      select({ acea: 'C3' }),
      select({ viscosity: '5W-30', acea: 'C3' }),
      select({ viscosity: '0W-20' }),
    ]) {
      const withCar = await carPage(selection);
      const without = await must(selection);
      const fit = withCar.fit;
      expect(fit, JSON.stringify(selection)).not.toBeNull();
      expect((fit?.fitsCount ?? 0) + (fit?.unknownCount ?? 0) + (fit?.leftOutCount ?? 0), JSON.stringify(selection)).toBe(
        without.productCount,
      );
      expect(withCar.productCount, JSON.stringify(selection)).toBe((fit?.fitsCount ?? 0) + (fit?.unknownCount ?? 0));
    }
  });

  it('counts a brand under the car and the selection, the selected brand narrowing nothing (AC 43)', async () => {
    const page = await carPage(select({ viscosity: '5W-30' }));
    expect(Object.fromEntries(brandsOf(page))).toEqual({ castrol: 1, mobil: 1, shell: 0 });
  });

  // S17.1 D-19 (DD-5): a selected brand keeps its option in the panel at count 0 under a car, so it can be removed;
  // Shell fits another vehicle only, so under this car it counts 0 and its listing is all left out.
  it('keeps the selected brand as an option at count 0 under the car, its link and its strip chip removing it (A-1, D-19)', async () => {
    const page = await carPage(NO_ATTRIBUTE_SELECTION, { brand: 'shell' });
    expect(page.selectedBrand).toMatchObject({ slug: 'shell', productCount: 0 });
    const html = await renderOil({ marca: 'shell' }, { 'x-car-slug': carSlug });
    const column = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
    const brand = column.slice(column.indexOf('data-group="brand"'), column.indexOf('data-group="viscosity"'));
    expect([...brand.matchAll(/aria-label="([^"]*)"[^>]*data-testid="filter-option"/g)].map((match) => match[1])).toEqual([
      'Castrol: 2 productos',
      'Mobil: 2 productos',
      'Shell: 0 productos. Seleccionada, pulsa para quitar el filtro',
    ]);
    // Pressing the selected option leaves the brand and keeps the car, once, last.
    expect(brand).toContain(`href="/categoria/aceite-de-motor?coche=${carSlug}"`);
    expect([...html.matchAll(/aria-label="([^"]*)" data-testid="filter-active-remove"/g)].map((match) => match[1])).toEqual([
      'Quitar filtro: marca Shell',
    ]);
  });
});

// ---------------------------------------------------------------------------
// The moved check (D-6, AC 4 to 6, 39): a category without filters draws none.
// ---------------------------------------------------------------------------

describe('a category without attribute filters draws no attribute group and ignores the parameters (AC 3, 4, 5, 6, 39, 45, 51)', () => {
  let others: string[] = [];
  let root = '';
  let carId = 0;

  beforeAll(async () => {
    await resetDatabase();
    const targets = await fiveTargets();
    others = targets.filter((target) => target.slug !== OIL).map((target) => target.slug);
    root = (await rootCategory()).slug;
    // Every one holds stored values that would draw a group on engine oil: two values of each attribute.
    const feedId = await insertFeed((await insertShop()).id);
    const rows: { target: { id: number; slug: string }; held: Omit<OilSpec, 'slug' | 'brand'> }[] = [];
    const held = [
      { viscosity: '5W-30', volumeMl: 4000, acea: ['C3'] },
      { viscosity: '10W-40', volumeMl: 5000, acea: ['A3/B4'] },
    ];
    for (const target of targets.filter((candidate) => candidate.slug !== OIL)) {
      for (const values of held) rows.push({ target, held: values });
    }
    // The root holds products of its own, and its subtree holds the others'.
    const rootTarget = await rootCategory();
    for (const values of held) rows.push({ target: rootTarget, held: values });
    for (const [index, { target, held: values }] of rows.entries()) {
      await insertOilProduct({
        slug: `${target.slug}-${index}`,
        brand: 'Bosch',
        ...values,
        categoryId: target.id,
        // One price per category: the products of a leaf cost the same, and no two categories do.
        prices: [1000 + Math.floor(index / held.length)],
        feedId,
      });
    }
    carId = await vehicleIdBySlug(VEHICLE_CATALOGUE[0].slug);
  });

  const SELECTIONS: [string, AttributeSelection][] = [
    ['one held value', select({ viscosity: '5W-30' })],
    ['three held values', select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' })],
    ['values nobody holds', select({ viscosity: '15W-40', volumeMl: 123_456, acea: 'C9' })],
  ];

  it('covers the four other categories and the root', () => {
    expect(others).toEqual(['filtros-de-aceite', 'filtros-de-aire', 'filtros-de-combustible', 'filtros-de-habitaculo']);
    expect(root).toBe('mantenimiento-del-coche');
  });

  it.each(['filtros-de-aceite', 'filtros-de-aire', 'filtros-de-combustible', 'filtros-de-habitaculo', 'mantenimiento-del-coche'])(
    '%s returns no filter, and a selection changes nothing in the listing, the counts, the brands or the status',
    async (slug) => {
      const plain = await must(NO_ATTRIBUTE_SELECTION, {}, slug);
      expect(plain.attributeFilter).toBeNull();
      expect(plain.productCount).toBeGreaterThan(0);
      for (const [label, selection] of SELECTIONS) {
        expect(await load(slug, selection), `${slug} ${label}`).toEqual(plain);
        // With a brand, another sort and a car the same holds.
        expect(await load(slug, selection, { brand: 'bosch', sort: 'name', car: carId }), `${slug} ${label} car`).toEqual(
          await load(slug, NO_ATTRIBUTE_SELECTION, { brand: 'bosch', sort: 'name', car: carId }),
        );
      }
      // A page past the last is missing with or without the parameters.
      expect(await load(slug, NO_ATTRIBUTE_SELECTION, { page: 9 })).toBeNull();
      expect(await load(slug, SELECTIONS[1][1], { page: 9 })).toBeNull();
    },
  );

  // The products of each of the four share one price; the root's subtree holds them all, at several prices (S17.7).
  const ONE_PRICE_PAGES = ['filtros-de-aceite', 'filtros-de-aire', 'filtros-de-combustible', 'filtros-de-habitaculo'];
  const ROOT_PAGE = 'mantenimiento-del-coche';
  const renderCategory = async (slug: string, query: CategorySearchParams): Promise<string> => {
    startRequest();
    const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
    return renderToStaticMarkup(await CategoryPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) }));
  };
  const parameterNames = (html: string): string[] => [
    ...[...html.matchAll(/href="([^"]*)"/g)].flatMap((match) => [...new URL(match[1].replaceAll('&amp;', '&'), 'http://h.invalid').searchParams.keys()]),
    ...[...html.matchAll(/<input[^>]*name="([^"]*)"/g)].map((match) => match[1]),
  ];
  const groupsIn = (html: string): string[] => [...html.matchAll(/data-testid="filter-group" data-group="([a-z]+)"/g)].map((match) => match[1]);

  // S17.1 AC 45: with a brand selected the panel of these pages holds Marca alone, and the three attribute
  // parameters change nothing and reach no link. Each holds one brand (Bosch), so the selection is what draws it (A-1).
  // S17.7 AC 31 and 32: the root's products have several prices, so there Precio draws before Marca.
  it.each([...ONE_PRICE_PAGES.map((slug) => ({ slug, groups: ['brand'] })), { slug: ROOT_PAGE, groups: ['price', 'brand'] }])('$slug with a brand selected draws $groups and no attribute group, and builds no link or form field from the attribute parameters (AC 5, 6, 28, 45)', async ({ slug, groups }) => {
    const html = await renderCategory(slug, { viscosidad: '5w-30', volumen: '4000', acea: 'c3', marca: 'bosch', orden: 'nombre' });
    expect(html).toContain('data-testid="category-card"');
    const names = parameterNames(html);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(['viscosidad', 'volumen', 'acea'], name).not.toContain(name);
    // The sheet and the column both, each with these groups and no other.
    expect(countOf(html, 'data-testid="filter-sheet"')).toBe(1);
    expect(countOf(html, 'data-testid="filter-column"')).toBe(1);
    expect(groupsIn(html)).toEqual([...groups, ...groups]);
    expect(countOf(html, 'data-testid="filter-note"')).toBe(0);
    // The one selection is the brand: one remove chip named for it, and no strip "Borrar filtros".
    expect(countOf(html, 'data-testid="filter-active-remove"')).toBe(1);
    expect(html).toContain('aria-label="Quitar filtro: marca Bosch"');
    expect(countOf(html, 'data-testid="filter-remove-all"')).toBe(0);
    expect(html).toContain('aria-label="Filtros, 1 seleccionado"');
  });

  // S17.1 AC 3 and 51, D-4, D-18; S17.7 AC 32: one brand, one price and no attribute group is no panel, no strip and no empty box, and a marca
  // that names no brand is no selection, so it does not draw the panel either (the listing is the loader's no-match
  // state, unchanged). The real loader and the real page.
  const PANEL_IDS = ['filter-sheet', 'filter-sheet-button', 'filter-column', 'filter-group', 'filter-option', 'filter-active', 'filter-remove-all', 'filter-clear-all', 'filter-note'];
  it.each(ONE_PRICE_PAGES)('%s holds one brand and one price, so with no brand selected it draws no panel, no strip and a full-width list (AC 3, 51)', async (slug) => {
    for (const query of [{}, { viscosidad: '5w-30', volumen: '4000', acea: 'c3', orden: 'nombre' }]) {
      const html = await renderCategory(slug, query);
      const label = `${slug} ${JSON.stringify(query)}`;
      expect(html, label).toContain('data-testid="category-card"');
      expect(html, label).toContain('data-testid="category-toolbar"');
      for (const testId of PANEL_IDS) expect(html, `${label} ${testId}`).not.toContain(`data-testid="${testId}"`);
      expect(html, label).not.toMatch(/class="_withFilters_/);
      expect(html, label).not.toMatch(/seleccionad/);
      for (const name of parameterNames(html)) expect(['viscosidad', 'volumen', 'acea', 'marca'], `${label} ${name}`).not.toContain(name);
    }
  });

  it.each(ONE_PRICE_PAGES)('%s counts a marca that names no brand as no selection: no panel, no strip, no count (AC 3, 26, D-18)', async (slug) => {
    for (const query of [{ marca: 'no-existe' }, { marca: 'no-existe', viscosidad: '5w-30' }]) {
      const html = await renderCategory(slug, query);
      const label = `${slug} ${JSON.stringify(query)}`;
      expect(html, label).toContain('data-testid="category-toolbar"');
      for (const testId of PANEL_IDS) expect(html, `${label} ${testId}`).not.toContain(`data-testid="${testId}"`);
      expect(html, label).not.toMatch(/seleccionad/);
      expect(html, label).not.toContain('no-existe');
    }
  });

  // S17.7 AC 31, 32 and 48: the root holds one brand too, but several prices, so its panel is Precio alone: no option,
  // no strip and no count, and a marca that names no brand is still no selection.
  const UNDRAWN_IDS = ['filter-option', 'filter-active', 'filter-remove-all', 'filter-clear-all', 'filter-note'];
  it.each<CategorySearchParams>([
    {},
    { viscosidad: '5w-30', volumen: '4000', acea: 'c3', orden: 'nombre' },
    { marca: 'no-existe' },
    { marca: 'no-existe', viscosidad: '5w-30' },
  ])('the root holds one brand and several prices, so with no brand selected its panel is Precio alone, with no strip and no count: %o', async (query) => {
    const html = await renderCategory(ROOT_PAGE, query);
    expect(html).toContain('data-testid="category-card"');
    expect(html).toContain('data-testid="category-toolbar"');
    for (const testId of ['filter-sheet', 'filter-sheet-button', 'filter-column']) expect(countOf(html, `data-testid="${testId}"`), testId).toBe(1);
    expect(groupsIn(html)).toEqual(['price', 'price']);
    for (const testId of UNDRAWN_IDS) expect(html, testId).not.toContain(`data-testid="${testId}"`);
    expect(html).toMatch(/class="_withFilters_/);
    expect(html).not.toMatch(/seleccionad/);
    expect(html).not.toContain('no-existe');
    for (const name of parameterNames(html)) expect(['viscosidad', 'volumen', 'acea', 'marca'], name).not.toContain(name);
  });

  it('shows no engine-oil value of a foreign category on the engine-oil page itself (AC 39)', async () => {
    // The engine-oil category holds nothing here, so it has no page at all (S18.1 R6): no group, no option,
    // no listing from the others' stored values, with or without a selection.
    expect(await load(OIL, NO_ATTRIBUTE_SELECTION)).toBeNull();
    expect(await load(OIL, select({ viscosity: '5W-30' }))).toBeNull();
    expect(await engineOilTarget()).toMatchObject({ slug: OIL });
  });
});

// ---------------------------------------------------------------------------
// The page over the real loader, and what a filtered page tells search engines.
// ---------------------------------------------------------------------------

async function renderOil(query: CategorySearchParams, headers: Record<string, string> = {}): Promise<string> {
  startRequest(headers);
  const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
  return renderToStaticMarkup(
    await CategoryPage({ params: Promise.resolve({ slug: OIL }), searchParams: Promise.resolve(query) }),
  );
}

const countOf = (html: string, needle: string): number => html.split(needle).length - 1;

describe('the page over the real loader (AC 5, 8, 15, 46, 47)', () => {
  beforeAll(async () => {
    await resetDatabase();
    await seedOil(OIL_WORLD);
  });

  it('lists the narrowed products and draws the note with the count of the products left out', async () => {
    const html = await renderOil({ viscosidad: '5w-30' });
    expect(countOf(html, 'data-testid="category-card"')).toBe(3);
    expect(html).toContain('2 productos no aparecen porque no indican la viscosidad SAE.');
    expect(countOf(html, 'data-testid="filter-note"')).toBe(1);
    expect(countOf(html, 'data-testid="filter-sheet"')).toBe(1);
    expect(countOf(html, 'data-testid="filter-column"')).toBe(1);
  });

  it('draws no note and the whole list with no selection (AC 8, 47)', async () => {
    const html = await renderOil({});
    expect(countOf(html, 'data-testid="category-card"')).toBe(8);
    expect(countOf(html, 'data-testid="filter-note"')).toBe(0);
    expect(countOf(html, 'data-testid="filter-active"')).toBe(0);
  });

  it('is the page without the parameter for each malformed value, with no change of status (AC 15)', async () => {
    const plain = await renderOil({});
    for (const query of [
      { viscosidad: '5W-30' },
      { viscosidad: '' },
      { viscosidad: ['5w-30', '10w-40'] },
      { volumen: '4,5' },
      { volumen: '04000' },
      { acea: 'A3/B4' },
      { acea: 'c3-21' },
      { viscosidad: '5W-30', volumen: '4l', acea: 'x' },
    ]) {
      expect(await renderOil(query), JSON.stringify(query)).toBe(plain);
    }
  });

  it('draws the empty state for a well-formed value nobody holds, with the note, and answers 404 only past page 1 (AC 16, 49, 50)', async () => {
    const html = await renderOil({ viscosidad: '15w-40' });
    expect(countOf(html, 'data-testid="category-card"')).toBe(0);
    expect(countOf(html, 'data-testid="category-empty"')).toBe(1);
    expect(html).toContain('Nada coincide con esos filtros');
    expect(html).toContain('2 productos no aparecen porque no indican la viscosidad SAE.');
    await expect(renderOil({ viscosidad: '15w-40', pagina: '2' })).rejects.toBeDefined();
  });

  // S17.1: the panel over the real loader. The numbers and hrefs are the unit tests'; here the real brand list and
  // the real `selectedBrand` feed the real page, so the brand group, the strip and the count agree with the data.
  const groupOrder = (html: string): string[] => [...html.matchAll(/data-testid="filter-group" data-group="([a-z]+)"/g)].map((match) => match[1]);
  const brandLabels = (html: string): string[] => {
    const column = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
    const brand = column.slice(column.indexOf('data-group="brand"'), column.indexOf('data-group="viscosity"'));
    return [...brand.matchAll(/aria-label="([^"]*)"[^>]*data-testid="filter-option"/g)].map((match) => match[1]);
  };
  const removeChips = (html: string): string[] => [...html.matchAll(/aria-label="([^"]*)" data-testid="filter-active-remove"/g)].map((match) => match[1]);

  // S17.7 AC 31: Precio leads the panel, Marca is next.
  it('draws the brand group right after Precio in the sheet and in the column, with every brand and its count and no "all" option (AC 1, 14, 40)', async () => {
    const html = await renderOil({});
    expect(groupOrder(html)).toEqual(['price', 'brand', 'viscosity', 'volume', 'acea', 'price', 'brand', 'viscosity', 'volume', 'acea']);
    expect(brandLabels(html)).toEqual(['Castrol: 3 productos', 'Shell: 3 productos', 'Mobil: 2 productos']);
    expect(html).not.toMatch(/Todas las marcas|Cualquier|filter-option-all/);
    expect(countOf(html, 'data-testid="filter-active"')).toBe(0);
  });

  it('counts the brand with the attribute selections, and strips them brand first with "Borrar filtros" (AC 6, 20, 24, D-3)', async () => {
    const html = await renderOil({ marca: 'castrol', viscosidad: '5w-30' });
    expect(countOf(html, 'data-testid="category-card"')).toBe(2);
    expect(countOf(html, 'aria-label="Filtros, 2 seleccionados"')).toBe(1);
    expect(removeChips(html)).toEqual(['Quitar filtro: marca Castrol', 'Quitar filtro: viscosidad SAE 5W-30']);
    expect(countOf(html, 'data-testid="filter-remove-all"')).toBe(1);
    expect(html).toMatch(/href="\/categoria\/aceite-de-motor"[^>]*data-testid="filter-remove-all"/);
  });

  it('strips one brand with no strip "Borrar filtros", and one attribute alike (AC 25, D-3)', async () => {
    const brand = await renderOil({ marca: 'castrol' });
    expect(removeChips(brand)).toEqual(['Quitar filtro: marca Castrol']);
    expect(countOf(brand, 'data-testid="filter-remove-all"')).toBe(0);
    expect(countOf(brand, 'aria-label="Filtros, 1 seleccionado"')).toBe(1);
    const attribute = await renderOil({ viscosidad: '5w-30' });
    expect(removeChips(attribute)).toEqual(['Quitar filtro: viscosidad SAE 5W-30']);
    expect(countOf(attribute, 'data-testid="filter-remove-all"')).toBe(0);
  });

  it('counts a marca that names no brand as no selection: no chip, no count, no selected option (D-18, AC 26)', async () => {
    const plain = await renderOil({});
    const unknown = await renderOil({ marca: 'no-existe' });
    // The panel is the one of the plain page: the same brands, none selected, no strip.
    expect(brandLabels(unknown)).toEqual(brandLabels(plain));
    // The listing is the plain page's (US-17.5), so every group draws, in the plain order: Precio first, then Marca (S17.7 AC 31).
    expect(groupOrder(unknown)).toEqual(groupOrder(plain));
    expect(groupOrder(unknown).slice(0, 2)).toEqual(['price', 'brand']);
    expect(countOf(unknown, 'data-testid="filter-active"')).toBe(0);
    expect(countOf(unknown, 'seleccionad')).toBe(0);
    // No option of the panel is current: the one current link is the applied sort's (S19.5).
    expect(countOf(unknown, 'aria-current="true"')).toBe(1);
    expect(unknown).toMatch(/data-testid="category-sort-option" data-sort="precio-asc" aria-current="true"/);
    expect(unknown).not.toContain('no-existe');
    // Beside a real selection it adds nothing: one chip, no strip "Borrar filtros".
    const beside = await renderOil({ marca: 'no-existe', viscosidad: '5w-30' });
    expect(removeChips(beside)).toEqual(['Quitar filtro: viscosidad SAE 5W-30']);
    expect(countOf(beside, 'data-testid="filter-remove-all"')).toBe(0);
    expect(beside).not.toContain('no-existe');
  });

  it('keeps the selected brand as an option when the selection leaves it at zero, so it can be removed (A-1, D-19)', async () => {
    // Shell holds no 5W-30: no product, and the brand stays as the selected option with its strip chip.
    const html = await renderOil({ marca: 'shell', viscosidad: '5w-30' });
    expect(countOf(html, 'data-testid="category-card"')).toBe(0);
    expect(brandLabels(html)).toContain('Shell: 0 productos. Seleccionada, pulsa para quitar el filtro');
    expect(removeChips(html)).toEqual(['Quitar filtro: marca Shell', 'Quitar filtro: viscosidad SAE 5W-30']);
    expect(countOf(html, 'data-testid="filter-remove-all"')).toBe(1);
  });
});

describe('canonical, robots and the sitemap name none of the parameters (AC 54 to 57)', () => {
  beforeAll(async () => {
    await resetDatabase();
    await seedOil(OIL_WORLD);
  });

  const NAMES = ['viscosidad', 'volumen', 'acea'];

  it('writes no parameter name in robots.txt', () => {
    const text = JSON.stringify(robots());
    for (const name of NAMES) expect(text).not.toContain(name);
    expect(text).toContain('/buscar');
  });

  it('writes no parameter name in the sitemap index, the page sitemap or the product sitemap, and keeps the bare category', async () => {
    const bodies = [await (await getSitemapIndex()).text()];
    for (const file of ['paginas.xml', 'productos-1.xml']) {
      const response = await getSitemapFile(new Request(`http://127.0.0.1:3000/sitemaps/${file}`), {
        params: Promise.resolve({ file }),
      });
      expect(response.status, file).toBe(200);
      bodies.push(await response.text());
    }
    for (const body of bodies) for (const name of NAMES) expect(body).not.toContain(`${name}=`);
    expect(bodies[1]).toContain(`/categoria/${OIL}</loc>`);
  });
});

// ---------------------------------------------------------------------------
// Privacy (AC 17, 18, guardrail 5).
// ---------------------------------------------------------------------------

describe('a selection is kept nowhere and logged nowhere (AC 17, 18)', () => {
  beforeAll(async () => {
    await resetDatabase();
    await seedOil(OIL_WORLD);
  });

  const VALUES = { viscosidad: '5w-30', volumen: '4000', acea: 'a3-b4' };
  const SECRETS = ['5W-30', '5w-30', '4000', 'A3/B4', 'a3-b4', 'a3%2Fb4'];

  it('writes no cookie when a filtered page, its metadata or its no-match page is built', async () => {
    await renderOil(VALUES);
    expect(nextRequest.cookieWrites).toEqual([]);
    await renderOil({ viscosidad: '15w-40' });
    expect(nextRequest.cookieWrites).toEqual([]);
    const { generateMetadata } = await import('@/app/(public)/categoria/[slug]/page');
    startRequest();
    await generateMetadata({ params: Promise.resolve({ slug: OIL }), searchParams: Promise.resolve(VALUES) });
    expect(nextRequest.cookieWrites).toEqual([]);
  });

  it('logs nothing at all when a filtered listing and its page succeed', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    await must(select({ viscosity: '5W-30', volumeMl: 4000, acea: 'A3/B4' }));
    await renderOil(VALUES);
    await renderOil({ viscosidad: '15w-40' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('logs one fixed-code line with no selected value, and throws the fixed error, when the read fails', async () => {
    // 2^40 is outside the integer range of the vehicle id: Postgres rejects the bound parameter in the facets statement.
    const BAD_VEHICLE_ID = 2 ** 40;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const others = (['log', 'info', 'warn', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    await expect(must(select({ viscosity: '5W-30', volumeMl: 4000, acea: 'A3/B4' }), { car: BAD_VEHICLE_ID })).rejects.toThrow(
      /^category: failed$/,
    );
    expect(errors).toHaveBeenCalledTimes(1);
    const line = errors.mock.calls.map((call) => call.map(String).join(' ')).join('\n');
    expect(line).toMatch(/^category: failed \([A-Za-z0-9_]+\)$/);
    for (const secret of [...SECRETS, String(BAD_VEHICLE_ID), OIL]) expect(line).not.toContain(secret);
    for (const spy of others) expect(spy).not.toHaveBeenCalled();
  });
});
