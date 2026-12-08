import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';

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
  ]);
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
