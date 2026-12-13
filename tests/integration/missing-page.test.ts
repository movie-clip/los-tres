import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { eq } from 'drizzle-orm';

import { closeDb, getDb } from '@/db/client';
import { products } from '@/db/schema';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { categoryPageArgs, parseCategoryListingQuery } from '@/server/catalogue/category-query';
import { isMissingPublicPage, toSearchParamsShape } from '@/server/catalogue/missing-page';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { parseSearchListingQuery, searchPageArgs } from '@/server/catalogue/search-listing-query';
import { getPublicSearchPage } from '@/server/catalogue/search-page';

import {
  insertCategory,
  insertFeed,
  insertFitment,
  insertListedProduct,
  insertOffer,
  insertProduct,
  insertShop,
  insertVehicle,
  vehicleIdBySlug,
} from '../support/catalogue';
import { filterTarget, insertOilProduct } from '../support/attributes';
import { resetDatabase } from '../support/db';
import { captureQueries } from '../support/query-count';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// S11.7: src/proxy.ts rewrites a request to the root 404 when isMissingPublicPage says so. The
// rewrite is only safe if "missing" is exactly what the page's own loader says, so each case here
// asks both and requires them to agree (guardrail 1: the proxy must never call a hidden item present,
// nor a public one missing).

// The vehicle read the proxy shares with the page: a switch makes it fail, to prove an unavailable car
// decides as no car. Everything else is the real read.
const vehicleRead = vi.hoisted(() => ({ fail: false }));
vi.mock('@/server/car/vehicles', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/car/vehicles')>();
  return {
    ...actual,
    readActiveVehicles: () => {
      if (vehicleRead.fail) return Promise.reject(new Error('vehicles: down'));
      return actual.readActiveVehicles();
    },
  };
});

beforeEach(async () => {
  await resetDatabase();
});
afterAll(async () => {
  await closeDb();
});

const at = (pathAndQuery: string) => new URL(`http://127.0.0.1:3010${pathAndQuery}`);
const PAGE_SIZE = 24;

async function brand(slug: string, brandName: string): Promise<void> {
  await getDb()
    .update(products)
    .set({ brand: brandName, brandNormalised: brandName.toUpperCase() })
    .where(eq(products.slug, slug));
}

describe('isMissingPublicPage agrees with the product loader', () => {
  it('is true for an unknown product and false for a public one, as the loader says', async () => {
    await insertListedProduct({ slug: 'presente', prices: [1000] });
    expect(await getPublicProductBySlug('presente')).not.toBeNull();
    expect(await isMissingPublicPage(at('/producto/presente'))).toBe(false);

    expect(await getPublicProductBySlug('no-existe')).toBeNull();
    expect(await isMissingPublicPage(at('/producto/no-existe'))).toBe(true);
  });

  it('is true for a hidden product (guardrail 1)', async () => {
    await insertListedProduct({ slug: 'oculto', prices: [1000], isHidden: true });
    expect(await getPublicProductBySlug('oculto')).toBeNull();
    expect(await isMissingPublicPage(at('/producto/oculto'))).toBe(true);
  });

  it('is true for a product whose only offers are hidden or from an unapproved feed', async () => {
    const approved = await insertFeed((await insertShop()).id);
    const hiddenOnly = await insertProduct({ slug: 'solo-oferta-oculta' });
    await insertOffer({ productId: hiddenOnly.id, feedId: approved, isHidden: true });

    const unapproved = await insertFeed((await insertShop()).id, { isApproved: false });
    const unapprovedOnly = await insertProduct({ slug: 'solo-feed-sin-aprobar' });
    await insertOffer({ productId: unapprovedOnly.id, feedId: unapproved });

    for (const slug of ['solo-oferta-oculta', 'solo-feed-sin-aprobar']) {
      expect(await getPublicProductBySlug(slug), slug).toBeNull();
      expect(await isMissingPublicPage(at(`/producto/${slug}`)), slug).toBe(true);
    }
  });

  it('is true for a product with no category', async () => {
    await insertListedProduct({ slug: 'sin-categoria', prices: [1000], categoryId: null });
    expect(await getPublicProductBySlug('sin-categoria')).toBeNull();
    expect(await isMissingPublicPage(at('/producto/sin-categoria'))).toBe(true);
  });

  it('decodes the slug the way Next decodes params, and leaves an undecodable one to the page', async () => {
    await insertListedProduct({ slug: 'presente', prices: [1000] });
    expect(await isMissingPublicPage(at('/producto/%70resente'))).toBe(false);
    expect(await isMissingPublicPage(at('/producto/%E0%A4%A'))).toBe(false);
  });

  it('treats a malformed slug like an unknown one, as the loader does', async () => {
    for (const slug of ['Bad_Slug', 'UPPER', 'a--b', 'x'.repeat(130)]) {
      expect(await getPublicProductBySlug(slug), slug.slice(0, 12)).toBeNull();
      expect(await isMissingPublicPage(at(`/producto/${slug}`)), slug.slice(0, 12)).toBe(true);
    }
  });
});

describe('isMissingPublicPage agrees with the category loader', () => {
  it('is true for an unknown category and false for one with products', async () => {
    const category = await insertCategory({ slug: 'con-productos' });
    await insertListedProduct({ slug: 'uno', prices: [1000], categoryId: category.id });
    expect(await getPublicCategoryPage('con-productos', 1, null, 'price-asc')).not.toBeNull();
    expect(await isMissingPublicPage(at('/categoria/con-productos'))).toBe(false);

    expect(await getPublicCategoryPage('no-existe', 1, null, 'price-asc')).toBeNull();
    expect(await isMissingPublicPage(at('/categoria/no-existe'))).toBe(true);
  });

  it('is true for an existing category with no public product, as the loader answers it (S18.1 R6)', async () => {
    await insertCategory({ slug: 'vacia' });
    expect(await getPublicCategoryPage('vacia', 1, null, 'price-asc')).toBeNull();
    expect(await isMissingPublicPage(at('/categoria/vacia'))).toBe(true);
  });

  it('is true for a page past the last and false for the last page itself', async () => {
    const category = await insertCategory({ slug: 'dos-paginas' });
    for (let n = 0; n < PAGE_SIZE + 1; n += 1) {
      await insertListedProduct({ slug: `p-${n}`, prices: [100 + n], categoryId: category.id });
    }
    expect(await getPublicCategoryPage('dos-paginas', 2, null, 'price-asc')).not.toBeNull();
    expect(await isMissingPublicPage(at('/categoria/dos-paginas?pagina=2'))).toBe(false);

    expect(await getPublicCategoryPage('dos-paginas', 3, null, 'price-asc')).toBeNull();
    expect(await isMissingPublicPage(at('/categoria/dos-paginas?pagina=3'))).toBe(true);
    expect(await isMissingPublicPage(at(`/categoria/dos-paginas?pagina=${'9'.repeat(400)}`))).toBe(true);
  });

  it('reads an unparseable, zero or repeated pagina as page 1, exactly as the page does', async () => {
    const category = await insertCategory({ slug: 'dos-paginas' });
    for (let n = 0; n < PAGE_SIZE + 1; n += 1) {
      await insertListedProduct({ slug: `p-${n}`, prices: [100 + n], categoryId: category.id });
    }
    for (const query of ['?pagina=abc', '?pagina=0', '?pagina=-1', '?pagina=', '?pagina=2&pagina=3']) {
      expect(await getPublicCategoryPage('dos-paginas', 1, null, 'price-asc'), query).not.toBeNull();
      expect(await isMissingPublicPage(at(`/categoria/dos-paginas${query}`)), query).toBe(false);
    }
  });

  it('is true for a real brand past its last page and false for its first', async () => {
    const category = await insertCategory({ slug: 'con-marca' });
    await insertListedProduct({ slug: 'b1', prices: [1000], categoryId: category.id, brand: 'Bosch' });
    await brand('b1', 'Bosch');
    await insertListedProduct({ slug: 'm1', prices: [1100], categoryId: category.id, brand: 'Mahle' });
    await brand('m1', 'Mahle');

    expect(await getPublicCategoryPage('con-marca', 1, 'bosch', 'price-asc')).not.toBeNull();
    expect(await isMissingPublicPage(at('/categoria/con-marca?marca=bosch'))).toBe(false);

    expect(await getPublicCategoryPage('con-marca', 2, 'bosch', 'price-asc')).toBeNull();
    expect(await isMissingPublicPage(at('/categoria/con-marca?marca=bosch&pagina=2'))).toBe(true);
  });

  it('is false for a brand with no products, which the page answers 200 as it lists with no brand', async () => {
    const category = await insertCategory({ slug: 'con-marca' });
    await insertListedProduct({ slug: 'b1', prices: [1000], categoryId: category.id, brand: 'Bosch' });
    await brand('b1', 'Bosch');

    const read = await getPublicCategoryPage('con-marca', 1, 'no-existe', 'price-asc');
    expect(read?.state).toBe('results');
    expect(await isMissingPublicPage(at('/categoria/con-marca?marca=no-existe'))).toBe(false);
  });

  it('ignores an unknown or repeated orden and marca, as the page parsers do', async () => {
    const category = await insertCategory({ slug: 'con-marca' });
    await insertListedProduct({ slug: 'b1', prices: [1000], categoryId: category.id, brand: 'Bosch' });
    await brand('b1', 'Bosch');
    for (const query of ['?orden=raro', '?orden=nombre&orden=precio-desc', '?marca=bosch&marca=mahle', '?marca=BAD_BRAND']) {
      expect(await getPublicCategoryPage('con-marca', 1, null, 'price-asc'), query).not.toBeNull();
      expect(await isMissingPublicPage(at(`/categoria/con-marca${query}`)), query).toBe(false);
    }
  });

  it('is true for a malformed category slug, as the loader answers it', async () => {
    for (const slug of ['Bad_Slug', 'UPPER', 'a--b', 'x'.repeat(130)]) {
      expect(await getPublicCategoryPage(slug, 1, null, 'price-asc'), slug.slice(0, 12)).toBeNull();
      expect(await isMissingPublicPage(at(`/categoria/${slug}`)), slug.slice(0, 12)).toBe(true);
    }
  });
});

// S17.7 test target 12 (AC 45): the page count is the narrowed list's, for the check as for the page.
describe('isMissingPublicPage under a price range agrees with the category loader (S17.7)', () => {
  it('is true for a page past the last of the range, and never for page 1', async () => {
    const category = await insertCategory({ slug: 'con-precios' });
    const feedId = await insertFeed((await insertShop()).id);
    for (let n = 0; n < PAGE_SIZE * 2 + 2; n += 1) {
      await insertListedProduct({ slug: `p-${n}`, prices: [1000 + n], categoryId: category.id, feedId });
    }
    // 50 products from 10,00 to 10,49 €: three pages; from 10,10 forty, two pages; to 10,23 one full page.
    const expected: [string, boolean][] = [
      ['pagina=3', false],
      ['precio_desde=10,10&pagina=2', false],
      ['precio_desde=10,10&pagina=3', true],
      ['precio_hasta=10.23&pagina=2', true],
      ['precio_desde=90', false],
      ['precio_desde=90&pagina=2', true],
      // A bad or an empty end narrows nothing.
      ['precio_desde=abc&precio_hasta=&pagina=3', false],
    ];
    for (const [query, missing] of expected) {
      const url = at(`/categoria/con-precios?${query}`);
      expect(await isMissingPublicPage(url), query).toBe(missing);
      const args = categoryPageArgs('con-precios', parseCategoryListingQuery(toSearchParamsShape(url.searchParams)), null);
      expect((await getPublicCategoryPage(...args)) === null, query).toBe(missing);
    }
  });
});

describe('isMissingPublicPage leaves every other path to Next', () => {
  it.each(['/', '/no-existe', '/go/1', '/producto', '/producto/', '/producto/a/b', '/categoria/a/b', '/admin/tiendas', '/sitemap.xml'])(
    'answers false for %s',
    async (path) => {
      expect(await isMissingPublicPage(at(path))).toBe(false);
    },
  );
});

// S5.8 (#275): the category half. With a selected car the page count is the combined list's, so the
// check must resolve the car from ?coche exactly as the page does and decide as the loader does.
// An unrecognised, retired, repeated or unavailable car is no car (D-4).

describe('isMissingPublicPage under a car agrees with the category loader (S5.8, AC 18)', () => {
  async function world() {
    const car = await insertVehicle();
    const other = await insertVehicle();
    const feed = await insertFeed((await insertShop()).id);
    const category = await insertCategory({ slug: 'filtros' });
    return { car, other, feed, category };
  }

  type World = Awaited<ReturnType<typeof world>>;

  async function add(w: World, slug: string, fit: 'fits' | 'no-fit' | 'unknown', extra: { brand?: string } = {}) {
    const product = await insertListedProduct({ slug, prices: [1000], categoryId: w.category.id, brand: extra.brand });
    if (extra.brand !== undefined) await brand(slug, extra.brand);
    if (fit === 'fits') await insertFitment(product.id, w.car.id, w.feed);
    if (fit === 'no-fit') await insertFitment(product.id, w.other.id, w.feed);
    return product;
  }

  /** Whether the proxy check calls the URL missing, which must be exactly whether the loader answers null. */
  async function agree(path: string, page: number, vehicleId: number | null, brandSlug: string | null = null) {
    const loader = await getPublicCategoryPage('filtros', page, brandSlug, 'price-asc', vehicleId);
    const missing = await isMissingPublicPage(at(path));
    expect(missing, path).toBe(loader === null);
    return missing;
  }

  it('is true for a page past the end of the combined list and false for the last page, though the no-car list is longer', async () => {
    const w = await world();
    for (let n = 0; n < PAGE_SIZE; n += 1) await add(w, `f-${n}`, 'fits');
    for (let n = 0; n < 6; n += 1) await add(w, `n-${n}`, 'no-fit');

    // Without a car the 30 products fill two pages.
    expect(await agree('/categoria/filtros?pagina=2', 2, null)).toBe(false);
    // With the car only the 24 that fit are listed: one page.
    expect(await agree(`/categoria/filtros?pagina=1&coche=${w.car.slug}`, 1, w.car.id)).toBe(false);
    expect(await agree(`/categoria/filtros?pagina=2&coche=${w.car.slug}`, 2, w.car.id)).toBe(true);
    expect(await agree(`/categoria/filtros?coche=${w.car.slug}&pagina=2`, 2, w.car.id)).toBe(true);
  });

  it('is false for the page after the group boundary while the combined list still has it', async () => {
    const w = await world();
    for (let n = 0; n < 20; n += 1) await add(w, `f-${n}`, 'fits');
    for (let n = 0; n < 10; n += 1) await add(w, `u-${n}`, 'unknown');
    for (let n = 0; n < 40; n += 1) await add(w, `n-${n}`, 'no-fit');
    expect(await agree(`/categoria/filtros?pagina=2&coche=${w.car.slug}`, 2, w.car.id)).toBe(false);
    expect(await agree(`/categoria/filtros?pagina=3&coche=${w.car.slug}`, 3, w.car.id)).toBe(true);
  });

  it('is false for page 1 when every product is left out, and true for page 2 of it', async () => {
    const w = await world();
    await add(w, 'n-1', 'no-fit');
    await add(w, 'n-2', 'no-fit');
    expect((await getPublicCategoryPage('filtros', 1, null, 'price-asc', w.car.id))?.state).toBe('all-left-out');
    expect(await agree(`/categoria/filtros?coche=${w.car.slug}`, 1, w.car.id)).toBe(false);
    expect(await agree(`/categoria/filtros?coche=${w.car.slug}&pagina=2`, 2, w.car.id)).toBe(true);
  });

  it('is false for a brand whose products are all left out (all-left-out, not missing) and true past its page', async () => {
    const w = await world();
    await add(w, 'b-1', 'fits', { brand: 'Bosch' });
    await add(w, 'm-1', 'no-fit', { brand: 'Mahle' });
    expect(await agree(`/categoria/filtros?marca=mahle&coche=${w.car.slug}`, 1, w.car.id, 'mahle')).toBe(false);
    expect(await agree(`/categoria/filtros?marca=mahle&pagina=2&coche=${w.car.slug}`, 2, w.car.id, 'mahle')).toBe(true);
    expect(await agree(`/categoria/filtros?marca=no-existe&coche=${w.car.slug}`, 1, w.car.id, 'no-existe')).toBe(false);
  });

  it('is true for a category with no public product with a car, on page 1 and page 2 (S18.1 R6)', async () => {
    const w = await world();
    await insertCategory({ slug: 'vacia' });
    expect(await getPublicCategoryPage('vacia', 1, null, 'price-asc', w.car.id)).toBeNull();
    expect(await isMissingPublicPage(at(`/categoria/vacia?coche=${w.car.slug}`))).toBe(true);
    expect(await isMissingPublicPage(at(`/categoria/vacia?coche=${w.car.slug}&pagina=2`))).toBe(true);
  });

  it('is true for an unknown category with a car, as without one', async () => {
    const w = await world();
    expect(await isMissingPublicPage(at(`/categoria/no-existe?coche=${w.car.slug}`))).toBe(true);
  });

  describe('decides as without a car when the car is not a selected one', () => {
    async function pastTheCombinedList(w: World) {
      for (let n = 0; n < PAGE_SIZE; n += 1) await add(w, `f-${n}`, 'fits');
      for (let n = 0; n < 6; n += 1) await add(w, `n-${n}`, 'no-fit');
    }

    it('for a retired vehicle, an unknown slug, a malformed value and a repeated coche', async () => {
      const w = await world();
      const retired = await insertVehicle({ isRetired: true });
      await pastTheCombinedList(w);
      // Page 2 exists in the no-car list of 30 products, so a car that does not filter keeps it present.
      expect(await isMissingPublicPage(at('/categoria/filtros?pagina=2'))).toBe(false);
      for (const query of [
        `coche=${retired.slug}`,
        'coche=coche-que-no-existe',
        'coche=Mal_Formado',
        'coche=',
        `coche=${w.car.slug}&coche=${w.car.slug}`,
        `coche=${w.car.slug}&coche=otro`,
      ]) {
        expect(await isMissingPublicPage(at(`/categoria/filtros?pagina=2&${query}`)), query).toBe(false);
      }
      // And the selected car, for contrast, finds page 2 missing.
      expect(await isMissingPublicPage(at(`/categoria/filtros?pagina=2&coche=${w.car.slug}`))).toBe(true);
    });

    it('for a car the vehicle read cannot give (unavailable), without throwing', async () => {
      const w = await world();
      await pastTheCombinedList(w);
      vehicleRead.fail = true;
      try {
        expect(await isMissingPublicPage(at(`/categoria/filtros?pagina=2&coche=${w.car.slug}`))).toBe(false);
        expect(await isMissingPublicPage(at(`/categoria/filtros?pagina=3&coche=${w.car.slug}`))).toBe(true);
      } finally {
        vehicleRead.fail = false;
      }
    });

    it('logging nothing about the car in any of these cases (guardrail 5)', async () => {
      const w = await world();
      await pastTheCombinedList(w);
      const spies = (['log', 'info', 'warn', 'error'] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation(() => undefined),
      );
      vehicleRead.fail = true;
      try {
        await isMissingPublicPage(at(`/categoria/filtros?pagina=2&coche=${w.car.slug}`));
        vehicleRead.fail = false;
        await isMissingPublicPage(at(`/categoria/filtros?pagina=2&coche=${w.car.slug}`));
        await isMissingPublicPage(at('/categoria/filtros?coche=Mal_Formado'));
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      } finally {
        vehicleRead.fail = false;
        for (const spy of spies) spy.mockRestore();
      }
    });
  });

  it('leaves the product check to its own rule, car or not', async () => {
    const w = await world();
    await insertListedProduct({ slug: 'presente', prices: [1000] });
    expect(await isMissingPublicPage(at(`/producto/presente?coche=${w.car.slug}`))).toBe(false);
    expect(await isMissingPublicPage(at(`/producto/no-existe?coche=${w.car.slug}`))).toBe(true);
  });
});

// S5.8 (#277): the search half. With a selected car the page count is the combined list's (fits,
// unknown, exact-code no-fit), so the check resolves ?coche exactly as the page does and decides as
// the loader does. An unrecognised, retired or unavailable car is no car.

describe('isMissingPublicPage under a car agrees with the search loader (S5.8)', () => {
  async function world() {
    const car = await insertVehicle();
    const other = await insertVehicle();
    const feed = await insertFeed((await insertShop()).id);
    return { car, other, feed };
  }

  type World = Awaited<ReturnType<typeof world>>;

  async function add(w: World, slug: string, fit: 'fits' | 'no-fit' | 'unknown') {
    const product = await insertListedProduct({ slug, title: `Filtro ${slug}`, prices: [1000] });
    if (fit === 'fits') await insertFitment(product.id, w.car.id, w.feed);
    if (fit === 'no-fit') await insertFitment(product.id, w.other.id, w.feed);
    return product;
  }

  async function agree(path: string, term: string, page: number, vehicleId: number | null) {
    const loader = await getPublicSearchPage(term, page, vehicleId);
    const missing = await isMissingPublicPage(at(path));
    expect(missing, path).toBe(loader === null);
    return missing;
  }

  it('is true for a page past the end of the combined list and false for the last page, though the no-car list is longer', async () => {
    const w = await world();
    for (let n = 0; n < PAGE_SIZE; n += 1) await add(w, `f-${n}`, 'fits');
    for (let n = 0; n < 6; n += 1) await add(w, `n-${n}`, 'no-fit');

    expect(await agree('/buscar?q=filtro&pagina=2', 'filtro', 2, null)).toBe(false);
    expect(await agree(`/buscar?q=filtro&coche=${w.car.slug}`, 'filtro', 1, w.car.id)).toBe(false);
    expect(await agree(`/buscar?q=filtro&pagina=2&coche=${w.car.slug}`, 'filtro', 2, w.car.id)).toBe(true);
    expect(await agree(`/buscar?coche=${w.car.slug}&pagina=2&q=filtro`, 'filtro', 2, w.car.id)).toBe(true);
  });

  it('is false for page 1 when every match is left out (all-left-out) and true for its page 2', async () => {
    const w = await world();
    await add(w, 'n-1', 'no-fit');
    expect((await getPublicSearchPage('filtro', 1, w.car.id))?.state).toBe('all-left-out');
    expect(await agree(`/buscar?q=filtro&coche=${w.car.slug}`, 'filtro', 1, w.car.id)).toBe(false);
    expect(await agree(`/buscar?q=filtro&pagina=2&coche=${w.car.slug}`, 'filtro', 2, w.car.id)).toBe(true);
  });

  it('counts the exact-code no-fit product in the combined list', async () => {
    const w = await world();
    const product = await add(w, 'exacto', 'no-fit');
    await getDb().update(products).set({ partNumberNormalised: 'EX1' }).where(eq(products.id, product.id));
    expect(await agree(`/buscar?q=EX1&coche=${w.car.slug}`, 'EX1', 1, w.car.id)).toBe(false);
    expect(await agree(`/buscar?q=EX1&pagina=2&coche=${w.car.slug}`, 'EX1', 2, w.car.id)).toBe(true);
  });

  it('is false for page 1 of a term with no match and true for its page 2, with a car', async () => {
    const w = await world();
    expect(await agree(`/buscar?q=zzzz&coche=${w.car.slug}`, 'zzzz', 1, w.car.id)).toBe(false);
    expect(await agree(`/buscar?q=zzzz&pagina=2&coche=${w.car.slug}`, 'zzzz', 2, w.car.id)).toBe(true);
  });

  it('an empty query with a car is not missing', async () => {
    const w = await world();
    expect(await isMissingPublicPage(at(`/buscar?coche=${w.car.slug}`))).toBe(false);
  });

  describe('decides as without a car when the car is not a selected one', () => {
    async function pastTheCombinedList(w: World) {
      for (let n = 0; n < PAGE_SIZE; n += 1) await add(w, `f-${n}`, 'fits');
      for (let n = 0; n < 6; n += 1) await add(w, `n-${n}`, 'no-fit');
    }

    it('for a retired vehicle, an unknown slug, a malformed value and a repeated coche', async () => {
      const w = await world();
      const retired = await insertVehicle({ isRetired: true });
      await pastTheCombinedList(w);
      expect(await isMissingPublicPage(at('/buscar?q=filtro&pagina=2'))).toBe(false);
      for (const query of [
        `coche=${retired.slug}`,
        'coche=coche-que-no-existe',
        'coche=Mal_Formado',
        'coche=',
        `coche=${w.car.slug}&coche=${w.car.slug}`,
      ]) {
        expect(await isMissingPublicPage(at(`/buscar?q=filtro&pagina=2&${query}`)), query).toBe(false);
      }
      expect(await isMissingPublicPage(at(`/buscar?q=filtro&pagina=2&coche=${w.car.slug}`))).toBe(true);
    });

    it('for a car the vehicle read cannot give (unavailable), without throwing', async () => {
      const w = await world();
      await pastTheCombinedList(w);
      vehicleRead.fail = true;
      try {
        expect(await isMissingPublicPage(at(`/buscar?q=filtro&pagina=2&coche=${w.car.slug}`))).toBe(false);
        expect(await isMissingPublicPage(at(`/buscar?q=filtro&pagina=3&coche=${w.car.slug}`))).toBe(true);
      } finally {
        vehicleRead.fail = false;
      }
    });
  });
});

// S15.5 (ACs 5, 7, 28, 29, 30): the engine-oil selection in the check. The check and the page call one loader
// through one parse (`categoryPageArgs(slug, parseCategoryListingQuery(query), vehicleId)`), so each case here
// asks both and requires them to agree, then pins the answers the story names.
// S17.8 (AC 42): with a brand and shops in the address the check decides as the page does, and reads the list alone.
describe('isMissingPublicPage under a brand and shops agrees with the search loader (S17.8)', () => {
  async function world() {
    const car = await insertVehicle();
    const other = await insertVehicle();
    const feedOf = async (slug: string) => insertFeed((await insertShop({ slug, name: slug })).id);
    const [alfa, beta] = [await feedOf('alfa'), await feedOf('beta')];
    const add = async (slug: string, brandName: string, feedId: number, fitsOther = false) => {
      const product = await insertListedProduct({ slug, title: `Filtro ${slug}`, prices: [1000], feedId });
      await brand(slug, brandName);
      if (fitsOther) await insertFitment(product.id, other.id, alfa);
    };
    // 25 Bosch in alfa, two of them left out with the car; one Mahle in beta.
    for (let n = 0; n < PAGE_SIZE + 1; n += 1) await add(`b-${n}`, 'Bosch', alfa, n < 2);
    await add('m-0', 'Mahle', beta);
    return { car };
  }

  it('past the last page of the filtered list, page 2 of a filter-empty state, and an ignored value, with and without a car', async () => {
    const { car } = await world();
    const missing = async (query: string, withCar = false) => {
      const url = at(`/buscar?q=filtro&${query}${withCar ? `&coche=${car.slug}` : ''}`);
      const args = searchPageArgs(parseSearchListingQuery(toSearchParamsShape(url.searchParams)), withCar ? car.id : null);
      const loader = await getPublicSearchPage(...args);
      const checked = await isMissingPublicPage(url);
      expect(checked, url.search).toBe(loader === null);
      return checked;
    };
    expect(await missing('marca=bosch&pagina=2')).toBe(false);
    expect(await missing('marca=bosch&pagina=2', true)).toBe(true);
    expect(await missing('marca=mahle&pagina=2')).toBe(true);
    expect(await missing('tienda=alfa&pagina=2')).toBe(false);
    expect(await missing('tienda=beta&pagina=2')).toBe(true);
    expect(await missing('tienda=beta&tienda=alfa&orden=nombre&pagina=2')).toBe(false);
    expect(await missing('marca=mahle&tienda=alfa')).toBe(false);
    expect(await missing('marca=mahle&tienda=alfa&pagina=2')).toBe(true);
    expect(await missing('marca=no-existe&tienda=tampoco&pagina=2')).toBe(false);
  });

  it('reads one statement, whatever is chosen', async () => {
    await world();
    for (const query of ['', '&marca=bosch', '&tienda=alfa', '&marca=bosch&tienda=alfa&pagina=2']) {
      const { queries } = await captureQueries(() => isMissingPublicPage(at(`/buscar?q=filtro${query}`)));
      expect(queries, query).toHaveLength(1);
    }
  });
});

describe('isMissingPublicPage under an engine-oil selection agrees with the category loader (S15.5)', () => {
  const OIL = 'aceite-de-motor';

  /** Whether the loader answers null for this URL, called the way the page calls it. */
  async function loaderNull(path: string, vehicleId: number | null): Promise<boolean> {
    const url = at(path);
    const query = parseCategoryListingQuery(toSearchParamsShape(url.searchParams));
    return (await getPublicCategoryPage(...categoryPageArgs(url.pathname.split('/')[2], query, vehicleId))) === null;
  }

  /** Whether the check calls the URL missing, which must be exactly whether the loader answers null. */
  async function agree(path: string, vehicleId: number | null = null): Promise<boolean> {
    const missing = await isMissingPublicPage(at(path));
    expect(missing, path).toBe(await loaderNull(path, vehicleId));
    return missing;
  }

  async function oilWorld() {
    const feed = await insertFeed((await insertShop()).id);
    // 26 products at 5W-30 (two pages), 4 at 10W-40 (one page): the whole list is two pages.
    for (let index = 0; index < 30; index += 1) {
      await insertOilProduct({
        slug: `p-${String(index).padStart(2, '0')}`,
        brand: 'Castrol',
        viscosity: index < 26 ? '5W-30' : '10W-40',
        volumeMl: index % 2 === 0 ? 4000 : null,
        acea: null,
        prices: [1000 + index],
        feedId: feed,
      });
    }
  }

  it('decides a page past the last of the narrowed list as the loader does, and never page 1 (AC 28, 29)', async () => {
    await oilWorld();
    const base = `/categoria/${OIL}`;
    // The whole list has two pages; the 10W-40 list has one.
    expect(await agree(`${base}?pagina=2`)).toBe(false);
    expect(await agree(`${base}?pagina=3`)).toBe(true);
    expect(await agree(`${base}?pagina=2&viscosidad=10w-40`)).toBe(true);
    expect(await agree(`${base}?viscosidad=10w-40`)).toBe(false);
    // The 5W-30 list has two pages (26 products), the third is past the last.
    expect(await agree(`${base}?viscosidad=5w-30&pagina=2`)).toBe(false);
    expect(await agree(`${base}?viscosidad=5w-30&pagina=3`)).toBe(true);
    // A volume selection narrows too: 15 products hold 4 l, one page.
    expect(await agree(`${base}?volumen=4000&pagina=1`)).toBe(false);
    expect(await agree(`${base}?volumen=4000&pagina=2`)).toBe(true);
    // Selections combine by AND and keep the brand: Castrol 5W-30 at 4 l is 13 products, one page.
    expect(await agree(`${base}?marca=castrol&viscosidad=5w-30&volumen=4000&pagina=2`)).toBe(true);
    expect(await agree(`${base}?marca=castrol&viscosidad=5w-30&volumen=4000`)).toBe(false);
  });

  it('never calls page 1 missing for a well-formed value that matches nothing, and calls its page 2 missing (AC 16, 29)', async () => {
    await oilWorld();
    for (const query of ['viscosidad=15w-40', 'volumen=123456', 'acea=c9', 'viscosidad=5w-30&acea=c3']) {
      expect(await agree(`/categoria/${OIL}?${query}`), query).toBe(false);
      expect(await agree(`/categoria/${OIL}?${query}&pagina=2`), query).toBe(true);
    }
  });

  it('decides as if a malformed value were absent, whatever the page (AC 30)', async () => {
    await oilWorld();
    const base = `/categoria/${OIL}`;
    const absent = { two: await isMissingPublicPage(at(`${base}?pagina=2`)), three: await isMissingPublicPage(at(`${base}?pagina=3`)) };
    // The control: page 2 of the whole list exists, page 3 does not.
    expect(absent).toEqual({ two: false, three: true });
    for (const malformed of [
      'viscosidad=10W-40',
      'viscosidad=',
      'viscosidad=10w-40&viscosidad=5w-30',
      'viscosidad=10w40',
      'volumen=4,5',
      'volumen=0',
      'volumen=4000&volumen=5000',
      'acea=A3/B4',
      'acea=c3-21',
    ]) {
      expect(await agree(`${base}?${malformed}&pagina=2`), malformed).toBe(absent.two);
      expect(await agree(`${base}?${malformed}&pagina=3`), malformed).toBe(absent.three);
    }
  });

  it('decides with a selected car as the loader does for the narrowed list (AC 28)', async () => {
    await oilWorld();
    const carSlug = VEHICLE_CATALOGUE[0].slug;
    const carId = await vehicleIdBySlug(carSlug);
    const base = `/categoria/${OIL}`;
    // No product has a fitment, so the car lists them all as no-data: the same pages as without it.
    expect(await agree(`${base}?viscosidad=10w-40&pagina=2&coche=${carSlug}`, carId)).toBe(true);
    expect(await agree(`${base}?viscosidad=10w-40&coche=${carSlug}`, carId)).toBe(false);
    expect(await agree(`${base}?viscosidad=5w-30&pagina=2&coche=${carSlug}`, carId)).toBe(false);
    expect(await agree(`${base}?viscosidad=5w-30&pagina=3&coche=${carSlug}`, carId)).toBe(true);
  });

  it('ignores the parameters on another category and on search, as the page does (AC 5, AC 7)', async () => {
    const target = await filterTarget();
    await insertOilProduct({
      slug: 'otro',
      brand: 'Bosch',
      viscosity: '10W-40',
      volumeMl: 4000,
      acea: ['C3'],
      categoryId: target.id,
    });
    const stored = 'viscosidad=5w-30&volumen=4000&acea=c3';
    const free = `/categoria/${target.slug}`;
    // The one product of the category is page 1; page 2 is past it with or without a parameter, however well-formed.
    expect(await agree(free)).toBe(false);
    expect(await agree(`${free}?${stored}`)).toBe(false);
    expect(await agree(`${free}?${stored}&pagina=2`)).toBe(true);
    expect(await agree(`${free}?viscosidad=15w-40&pagina=2`)).toBe(true);

    // Search: the three parameters change no decision, on page 1, a later page or a term with no match.
    for (const path of ['/buscar?q=producto', '/buscar?q=producto&pagina=2', '/buscar?q=nadaqueexista', '/buscar']) {
      const joiner = path.includes('?') ? '&' : '?';
      expect(await isMissingPublicPage(at(`${path}${joiner}${stored}`)), path).toBe(await isMissingPublicPage(at(path)));
    }
    expect(await isMissingPublicPage(at('/buscar?q=producto'))).toBe(false);
    expect(await isMissingPublicPage(at(`/buscar?q=producto&pagina=2&${stored}`))).toBe(true);
  });
});
