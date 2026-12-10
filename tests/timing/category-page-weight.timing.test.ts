import { gzipSync } from 'node:zlib';

import { eq } from 'drizzle-orm';
import { getTranslations } from 'next-intl/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { comparePage, compareRecord, compareStrings, type CompareCopy } from '@/components/compare-copy';
import type { OilRowFormat } from '@/components/oil-row-copy';
import { closeDb, getDb } from '@/db/client';
import { categories } from '@/db/schema';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { productPath } from '@/server/catalogue/paths';
import { formatVolumeMl } from '@/server/category-attributes';
import { goPath } from '@/server/clicks/go-path';
import { formatEuroCents } from '@/server/money';

import { resetDatabase } from '../support/db';
import { startRequest } from '../support/next-request';
import {
  ENGINE_OIL_COST_SLUG,
  FIT_COST_PRODUCTS,
  seedEngineOilCostCategory,
  timingHeader,
  writeTimingReport,
} from '../support/scale-fixtures';

// US-19.6 (#616, 05-design § Timing method item 4, decision D-9 A7): the weight of the category page's HTML,
// in bytes, on the engine-oil fixture at two shops and at six shops per product (page 1, 24 cards, no car),
// so the card that lists a line per shop can be compared with the card before it. Run by
// `npm run test:timing`, never by the gate. Nothing is asserted about the size: the page weight has no
// threshold, the file only writes its figures to timing-results/category-page-weight.md. The two sizes are two
// tests and one report, written after the second.

// The page looks its copy up through next-intl/server and the selected car through the request's headers.
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof createTranslator>[0]),
  };
});
vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

beforeEach(resetDatabase);
afterAll(async () => {
  await closeDb();
});

// US-19.12 (#629, AC 50): each size is also weighed with one shop chosen (`?tienda=<slug>`, the first shop of the
// fixture), so the card that hides the other shops' lines can be compared with the same page without a choice. A
// reader that does not know `tienda` ignores it, so on `main` the chosen row repeats the no-shop row; `chosen`
// counts the shops the reader took as chosen, and the guard at the end of each test (after the table is written)
// fails where it reads 0 for a shop asked, which is how a run on `main` shows it has no such filter.

type Weight = { shops: number; asked: number; chosen: number; bytes: number; cards: number };
const weights: Weight[] = [];

async function weigh(slug: string, shopSlug: string, shopsPerProduct: number, askedShop: boolean): Promise<Weight> {
  // The page renders the same read the cards come from; its own count says how many cards the bytes hold.
  const read = await getPublicCategoryPage(slug, 1, null, 'price-asc', null, null, null, null, askedShop ? shopSlug : null);
  startRequest();
  const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
  const html = renderToStaticMarkup(
    await CategoryPage({
      params: Promise.resolve({ slug }),
      searchParams: Promise.resolve(askedShop ? { tienda: shopSlug } : {}),
    }),
  );
  return {
    shops: shopsPerProduct,
    asked: askedShop ? 1 : 0,
    chosen: (read?.shops ?? []).filter((shop) => shop.chosen).length,
    bytes: Buffer.byteLength(html),
    cards: read?.products.length ?? 0,
  };
}

async function writeReport(): Promise<void> {
  writeTimingReport('category-page-weight', [
    await timingHeader(),
    '',
    `category-page-weight: /categoria/${ENGINE_OIL_COST_SLUG}, page 1, no car, renderToStaticMarkup of the page, ${FIT_COST_PRODUCTS} public products (bytes of the HTML, no threshold)`,
    '',
    'shops per product | shop chosen | chosen read | cards | bytes',
    ...weights.map(
      (w) =>
        `${String(w.shops).padStart(17)} | ${(w.asked === 0 ? 'none' : 'one').padStart(11)} | ${String(w.chosen).padStart(11)} | ${String(w.cards).padStart(5)} | ${String(w.bytes).padStart(5)}`,
    ),
    ...compareReportLines(),
  ]);
}

// US-19.7 (#637, AC 53, 04-design § Measurements, decision A7): the compare data of page 1, the records the page
// hands to the CompareProvider, built by the page's own functions (compareRecord, comparePage, compareStrings) over
// the same read the cards come from. renderToStaticMarkup does not see it: the page sends it in the RSC flight
// payload, whose encoding this file does not produce. The figures are a JSON proxy of that encoding:
// Buffer.byteLength(JSON.stringify(records)) and its zlib.gzipSync size at the default level, per case, with the
// category's filter set engine oil and then set to none for that case in this timing database only. `main` has no
// compare data: its figure is 0 by construction, and this file does not run on it.

type CompareData = {
  shops: number;
  filterSet: 'engine_oil' | 'none';
  cards: number;
  recordsBytes: number;
  recordsGzip: number;
  propsBytes: number;
  propsGzip: number;
};
const compareData: CompareData[] = [];

const OIL_FORMAT: OilRowFormat = { euros: formatEuroCents, volume: formatVolumeMl };

function compareReportLines(): string[] {
  if (compareData.length === 0) return [];
  return [
    '',
    `compare data: /categoria/${ENGINE_OIL_COST_SLUG}, page 1, no car, no shop chosen, JSON proxy of the flight encoding (JSON.stringify, zlib gzip level 6); main: 0 by construction`,
    'records = the compare records of the cards; props = page facts + records + strings, all the CompareProvider receives',
    '',
    'shops per product | filter set | cards | records bytes | records gzip | props bytes | props gzip',
    ...compareData.map(
      (d) =>
        `${String(d.shops).padStart(17)} | ${d.filterSet.padStart(10)} | ${String(d.cards).padStart(5)} | ${String(d.recordsBytes).padStart(13)} | ${String(d.recordsGzip).padStart(12)} | ${String(d.propsBytes).padStart(11)} | ${String(d.propsGzip).padStart(10)}`,
    ),
  ];
}

async function measureCompareData(
  slug: string,
  shopsPerProduct: number,
  filterSet: CompareData['filterSet'],
): Promise<CompareData> {
  await getDb().update(categories).set({ filterSet }).where(eq(categories.slug, slug));
  const read = await getPublicCategoryPage(slug, 1, null, 'price-asc', null, null, null, null, null);
  if (read === null) throw new Error(`compare data: ${slug} read as no category`);
  // The page reads the filter column only with the engine-oil set: the guard that the switch took effect.
  expect(read.attributeFilter !== null).toBe(filterSet === 'engine_oil');
  const tCompare = await getTranslations('Compare');
  const copy: CompareCopy = {
    t: tCompare,
    tCategory: await getTranslations('Category'),
    tProduct: await getTranslations('Product'),
    format: OIL_FORMAT,
    goHref: goPath,
  };
  const records = read.products.map((product) => compareRecord(product, copy));
  const page = comparePage(read, productPath, true);
  const recordsJson = JSON.stringify(records);
  const propsJson = JSON.stringify({ page, records, strings: compareStrings(tCompare) });
  return {
    shops: shopsPerProduct,
    filterSet,
    cards: records.length,
    recordsBytes: Buffer.byteLength(recordsJson),
    recordsGzip: gzipSync(recordsJson).length,
    propsBytes: Buffer.byteLength(propsJson),
    propsGzip: gzipSync(propsJson).length,
  };
}

// One seed per size serves both weighings of it (resetDatabase runs before each test, so they share a test).
async function weighBoth(shopsPerProduct: number): Promise<Weight[]> {
  const { slug, shopSlugs } = await seedEngineOilCostCategory({ shopsPerProduct });
  return [
    await weigh(slug, shopSlugs[0], shopsPerProduct, false),
    await weigh(slug, shopSlugs[0], shopsPerProduct, true),
  ];
}

describe('the category page weight on the engine-oil fixture (US-19.6, US-19.12), written, not asserted', () => {
  it('renders page 1 at two shops per product, with no shop and with one chosen', async () => {
    const pair = await weighBoth(2);
    weights.push(...pair);
    await writeReport();
    // Not a threshold: a page that rendered nothing is no measurement.
    for (const weight of pair) expect(weight.bytes).toBeGreaterThan(0);
    // A slug that matched no shop would weigh the page with no choice: the asked shop must be a chosen one.
    for (const weight of pair) expect(weight.chosen).toBe(weight.asked);
  }, 600000);

  it('renders page 1 at six shops per product, with no shop and with one chosen', async () => {
    const pair = await weighBoth(6);
    weights.push(...pair);
    await writeReport();
    for (const weight of pair) expect(weight.bytes).toBeGreaterThan(0);
    for (const weight of pair) expect(weight.chosen).toBe(weight.asked);
  }, 600000);
});

describe('the compare data of the category page on the engine-oil fixture (US-19.7, AC 53), written, not asserted', () => {
  it.each([2, 6])('measures the page-1 records at %i shops per product, engine-oil filter set and none', async (shops) => {
    const { slug } = await seedEngineOilCostCategory({ shopsPerProduct: shops });
    const pair: CompareData[] = [];
    for (const filterSet of ['engine_oil', 'none'] as const) {
      pair.push(await measureCompareData(slug, shops, filterSet));
    }
    compareData.push(...pair);
    await writeReport();
    // Not a threshold: records that held nothing are no measurement.
    for (const data of pair) {
      expect(data.cards).toBeGreaterThan(0);
      expect(data.recordsBytes).toBeGreaterThan(0);
    }
  }, 600000);
});
