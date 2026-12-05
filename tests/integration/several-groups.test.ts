import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { products } from '@/db/schema';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicCategoryTree, getPublicSubcategories } from '@/server/catalogue/category-tree';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { getPublicSearchPage } from '@/server/catalogue/search-page';
import { parseSearchTerm } from '@/server/catalogue/search-query';
import { getSitemapCategorySlugs, getSitemapProductSlugs } from '@/server/catalogue/sitemap';

import { insertOilProduct } from '../support/attributes';
import {
  insertCategory,
  insertFeed,
  insertListedProduct,
  insertOffer,
  insertProduct,
  insertShop,
} from '../support/catalogue';
import { ROOT_SLUG, fiveTargets } from '../support/categories';
import { resetDatabase } from '../support/db';

// S18.3 (T18.3.4): the public readers over a catalogue with a second group and a new category, both
// inserted straight into the database with invented names (AC 42, D-16). The fixed tree is present
// and empty throughout, so it is never a group of these worlds. Not tested here: the not-found answer
// at an empty category's address (#542, AC 39), and the home blocks and figure (home-catalogue.test.ts).

beforeEach(resetDatabase);
afterAll(closeDb);

const slugs = (nodes: { slug: string }[]) => nodes.map((node) => node.slug);

/** One public product in `categoryId`, its title carrying the shared search word `zafiro`. */
const listIn = (slug: string, categoryId: number | null, prices: number[] = [1000]) =>
  insertListedProduct({ slug, prices, categoryId, title: `Zafiro ${slug}` });

type World = {
  grupo: { id: number; slug: string; name: string };
  nueva: { id: number; slug: string; name: string };
  nuevaDos: { id: number; slug: string; name: string };
  vacia: { id: number; slug: string; name: string };
  otro: { id: number; slug: string; name: string };
  delOtro: { id: number; slug: string; name: string };
};

/**
 * Two groups beside the empty fixed tree. The first has a product of its own, two populated new
 * categories and an empty one (position 0, so a leak of empty categories would show first); the
 * second has one populated category. Five public products in all.
 */
async function twoGroups(): Promise<World> {
  const grupo = await insertCategory({ slug: 'grupo-de-prueba', name: 'Grupo de prueba', position: 10 });
  const vacia = await insertCategory({
    slug: 'categoria-vacia',
    name: 'Categoría vacía',
    parentId: grupo.id,
    position: 0,
  });
  const nueva = await insertCategory({
    slug: 'categoria-nueva',
    name: 'Categoría nueva',
    parentId: grupo.id,
    position: 1,
  });
  const nuevaDos = await insertCategory({
    slug: 'categoria-nueva-dos',
    name: 'Categoría nueva dos',
    parentId: grupo.id,
    position: 2,
  });
  const otro = await insertCategory({ slug: 'otro-grupo', name: 'Otro grupo', position: 20 });
  const delOtro = await insertCategory({
    slug: 'categoria-del-otro',
    name: 'Categoría del otro',
    parentId: otro.id,
    position: 1,
  });
  await listIn('tornillo-propio', grupo.id);
  await listIn('tornillo-nuevo-uno', nueva.id, [1500]);
  await listIn('tornillo-nuevo-dos', nueva.id, [900]);
  await listIn('tornillo-dos', nuevaDos.id);
  await listIn('tuerca-del-otro', delOtro.id);
  return { grupo, nueva, nuevaDos, vacia, otro, delOtro };
}

const WORLD_PRODUCTS = [
  'tornillo-propio',
  'tornillo-nuevo-uno',
  'tornillo-nuevo-dos',
  'tornillo-dos',
  'tuerca-del-otro',
];

/** The category page as the route reads it with no car, brand or attribute selection. */
const pageOf = (slug: string, sort: Parameters<typeof getPublicCategoryPage>[3] = 'price-asc') =>
  getPublicCategoryPage(slug, 1, null, sort);

const searchSlugs = async (raw: string): Promise<string[]> => {
  const result = await getPublicSearchPage(parseSearchTerm(raw), 1);
  return result?.state === 'results' ? result.products.map((card) => card.slug).sort() : [];
};

const sitemapProducts = async () => (await getSitemapProductSlugs(1)) ?? [];

describe('TT-7 the tree with several groups', () => {
  it('draws both groups in the admin order with their own counts and populated categories only', async () => {
    await twoGroups();

    const tree = await getPublicCategoryTree();

    expect(
      tree.map((group) => ({
        slug: group.slug,
        productCount: group.productCount,
        children: group.children.map((child) => [child.slug, child.productCount]),
      })),
    ).toEqual([
      {
        slug: 'grupo-de-prueba',
        productCount: 4,
        children: [
          ['categoria-nueva', 2],
          ['categoria-nueva-dos', 1],
        ],
      },
      { slug: 'otro-grupo', productCount: 1, children: [['categoria-del-otro', 1]] },
    ]);
    // Each category sits in one block, once (AC 6).
    const everySlug = tree.flatMap((group) => [group.slug, ...slugs(group.children)]);
    expect(new Set(everySlug).size).toBe(everySlug.length);
    expect(everySlug).not.toContain('categoria-vacia');
  });

  it('puts groups of equal position in name order, then id order, at both levels (D-14)', async () => {
    // Inserted in the reverse of name order, so insertion order and name order disagree.
    const zeta = await insertCategory({ slug: 'grupo-zeta', name: 'Zeta', position: 5 });
    const alfa = await insertCategory({ slug: 'grupo-alfa', name: 'Alfa', position: 5 });
    const hijaZ = await insertCategory({ slug: 'hija-zeta', name: 'Zeta', parentId: alfa.id, position: 3 });
    const hijaA = await insertCategory({ slug: 'hija-alfa', name: 'Alfa', parentId: alfa.id, position: 3 });
    await listIn('en-zeta', zeta.id);
    await listIn('en-hija-zeta', hijaZ.id);
    await listIn('en-hija-alfa', hijaA.id);

    const tree = await getPublicCategoryTree();

    expect(slugs(tree)).toEqual(['grupo-alfa', 'grupo-zeta']);
    expect(slugs(tree[0].children)).toEqual(['hija-alfa', 'hija-zeta']);
  });

  it('breaks a tie of position and name by id', async () => {
    const first = await insertCategory({ slug: 'gemelo-primero', name: 'Gemelo', position: 7 });
    const second = await insertCategory({ slug: 'gemelo-segundo', name: 'Gemelo', position: 7 });
    // Products inserted in the opposite order, so only the category ids can decide.
    await listIn('en-segundo', second.id);
    await listIn('en-primero', first.id);

    expect(slugs(await getPublicCategoryTree())).toEqual(['gemelo-primero', 'gemelo-segundo']);
  });

  it('keeps a group with products of its own and no populated category, with no children (AC 51)', async () => {
    const solo = await insertCategory({ slug: 'grupo-solo', name: 'Grupo solo', position: 1 });
    await insertCategory({ slug: 'hija-sin-nada', parentId: solo.id });
    const hermano = await insertCategory({ slug: 'grupo-hermano', name: 'Grupo hermano', position: 2 });
    const hija = await insertCategory({ slug: 'hija-llena', parentId: hermano.id });
    await listIn('propio-del-solo', solo.id);
    await listIn('en-la-hija', hija.id);

    const tree = await getPublicCategoryTree();

    expect(tree.map((group) => [group.slug, group.productCount, group.children.length])).toEqual([
      ['grupo-solo', 1, 0],
      ['grupo-hermano', 1, 1],
    ]);
  });

  it('draws a group on the next read once it gains its first public product, and not before', async () => {
    const world = await twoGroups();
    const tercero = await insertCategory({ slug: 'tercer-grupo', name: 'Tercer grupo', position: 30 });
    const hijaTercero = await insertCategory({ slug: 'categoria-tercera', parentId: tercero.id });
    expect(slugs(await getPublicCategoryTree())).toEqual([world.grupo.slug, world.otro.slug]);

    await listIn('primero-del-tercero', hijaTercero.id);

    const tree = await getPublicCategoryTree();
    expect(slugs(tree)).toEqual([world.grupo.slug, world.otro.slug, 'tercer-grupo']);
    expect(slugs(tree[2].children)).toEqual(['categoria-tercera']);
  });

  it('draws no group whose only products are hidden, mapped nowhere or without a visible offer (ruling 5)', async () => {
    const world = await twoGroups();
    const sinNada = await insertCategory({ slug: 'grupo-sin-nada', name: 'Grupo sin nada', position: 40 });
    const hija = await insertCategory({ slug: 'hija-sin-nada', parentId: sinNada.id });
    await insertListedProduct({ slug: 'oculto', prices: [100], categoryId: hija.id, isHidden: true });
    await listIn('sin-categoria', null);
    const sinAprobar = await insertFeed((await insertShop()).id, { isApproved: false });
    await insertListedProduct({ slug: 'sin-aprobar', prices: [100], categoryId: sinNada.id, feedId: sinAprobar });

    expect(slugs(await getPublicCategoryTree())).toEqual([world.grupo.slug, world.otro.slug]);
  });
});

describe('TT-8 the page of a second group', () => {
  it('lists the products of the group and of its categories, with the group count', async () => {
    await twoGroups();

    const page = await pageOf('grupo-de-prueba');

    expect(page).not.toBeNull();
    expect(page?.state).toBe('results');
    expect(page?.ancestors).toEqual([]);
    expect(page?.productCount).toBe(4);
    expect(page?.categoryProductCount).toBe(4);
    expect(page?.products.map((card) => card.slug).sort()).toEqual([
      'tornillo-dos',
      'tornillo-nuevo-dos',
      'tornillo-nuevo-uno',
      'tornillo-propio',
    ]);
    // Each card keeps its own category, so the drawing is chosen per product, not per page.
    const categoryOf = Object.fromEntries((page?.products ?? []).map((card) => [card.slug, card.categorySlug]));
    expect(categoryOf).toEqual({
      'tornillo-propio': 'grupo-de-prueba',
      'tornillo-nuevo-uno': 'categoria-nueva',
      'tornillo-nuevo-dos': 'categoria-nueva',
      'tornillo-dos': 'categoria-nueva-dos',
    });
  });

  it('lists nothing of the other group, and the other group the same way round', async () => {
    await twoGroups();

    const otro = await pageOf('otro-grupo');

    expect(otro?.products.map((card) => card.slug)).toEqual(['tuerca-del-otro']);
    expect(otro?.productCount).toBe(1);
  });

  it('gives each group its own populated categories as links, in order, and none of the other group', async () => {
    await twoGroups();

    expect(await getPublicSubcategories('grupo-de-prueba')).toEqual([
      { slug: 'categoria-nueva', name: 'Categoría nueva' },
      { slug: 'categoria-nueva-dos', name: 'Categoría nueva dos' },
    ]);
    expect(await getPublicSubcategories('otro-grupo')).toEqual([
      { slug: 'categoria-del-otro', name: 'Categoría del otro' },
    ]);
  });

  it('gives a group whose products are all its own an empty list of links', async () => {
    const solo = await insertCategory({ slug: 'grupo-solo', name: 'Grupo solo' });
    await insertCategory({ slug: 'hija-sin-nada', parentId: solo.id });
    await listIn('propio-del-solo', solo.id);

    expect(await getPublicSubcategories('grupo-solo')).toEqual([]);
    expect((await pageOf('grupo-solo'))?.productCount).toBe(1);
  });

  it('follows a hide on the next read: the page count and the links drop the category', async () => {
    await twoGroups();

    await getDb().update(products).set({ isHidden: true }).where(eq(products.slug, 'tornillo-dos'));

    expect((await pageOf('grupo-de-prueba'))?.productCount).toBe(3);
    expect(slugs(await getPublicSubcategories('grupo-de-prueba'))).toEqual(['categoria-nueva']);
  });
});

describe('TT-9 a new category has the general filter and sorts only', () => {
  /** A new category holding two brands, each product with the engine-oil attributes stored (they are never shown here). */
  async function brandedCategory() {
    const grupo = await insertCategory({ slug: 'grupo-de-prueba', name: 'Grupo de prueba' });
    const nueva = await insertCategory({ slug: 'categoria-nueva', name: 'Categoría nueva', parentId: grupo.id });
    const held = { attrViscosity: '5W-30', attrVolumeMl: 4000, attrAcea: ['A3/B4'] };
    await insertListedProduct({
      slug: 'caro-uno',
      prices: [3000],
      categoryId: nueva.id,
      brand: 'Marca Uno',
      extra: { brandNormalised: 'MARCA UNO', ...held },
    });
    await insertListedProduct({
      slug: 'barato-dos',
      prices: [1000],
      categoryId: nueva.id,
      brand: 'Marca Dos',
      extra: { brandNormalised: 'MARCA DOS', ...held },
    });
    return nueva;
  }

  it('draws no engine-oil filter and no oil figure, whatever the page is asked', async () => {
    const nueva = await brandedCategory();

    const page = await getPublicCategoryPage(nueva.slug, 1, null, 'price-asc');

    expect(page?.attributeFilter).toBeNull();
    expect(page?.withoutVolumeCount).toBeNull();
    expect(page?.products.map((card) => card.oil)).toEqual([null, null]);
  });

  it('ignores an attribute selection: the listed set is the whole category', async () => {
    const nueva = await brandedCategory();

    const selected = await getPublicCategoryPage(nueva.slug, 1, null, 'price-asc', null, '10W-40', 1000, 'C3');

    expect(selected?.productCount).toBe(2);
    expect(selected?.products).toHaveLength(2);
    expect(selected?.attributeFilter).toBeNull();
  });

  it('falls back to the default sort when asked for the per-litre one, and keeps the general sorts', async () => {
    const nueva = await brandedCategory();
    const bySort = async (sort: Parameters<typeof pageOf>[1]) => {
      const page = await pageOf(nueva.slug, sort);
      return { sort: page?.sort, order: page?.products.map((card) => card.slug) };
    };

    expect(await bySort('price-per-litre')).toEqual({ sort: 'price-asc', order: ['barato-dos', 'caro-uno'] });
    expect(await bySort('price-desc')).toEqual({ sort: 'price-desc', order: ['caro-uno', 'barato-dos'] });
    expect((await bySort('name')).sort).toBe('name');
  });

  it('keeps the general brand filter', async () => {
    const nueva = await brandedCategory();
    const unfiltered = await pageOf(nueva.slug);
    const chip = unfiltered?.brands.find((brand) => brand.label === 'Marca Dos');
    expect(chip).toBeDefined();

    const narrowed = await getPublicCategoryPage(nueva.slug, 1, chip?.slug ?? null, 'price-asc');

    expect(narrowed?.selectedBrand?.label).toBe('Marca Dos');
    expect(narrowed?.products.map((card) => card.slug)).toEqual(['barato-dos']);
    expect(narrowed?.productCount).toBe(1);
  });

  it('control: the engine-oil category keeps its filter and its per-litre sort', async () => {
    const oil = (await fiveTargets()).find((target) => target.slug === 'aceite-de-motor');
    expect(oil).toBeDefined();
    await insertOilProduct({ slug: 'aceite-de-control', viscosity: '5W-30', volumeMl: 4000, acea: ['A3/B4'] });

    const page = await pageOf('aceite-de-motor', 'price-per-litre');

    expect(page?.attributeFilter).not.toBeNull();
    expect(page?.sort).toBe('price-per-litre');
    expect(page?.products[0].oil).not.toBeNull();
  });
});

describe('TT-10 the breadcrumb under a second group', () => {
  it('names the group then the category on the category page, and the group alone on the group page', async () => {
    await twoGroups();

    expect((await pageOf('categoria-nueva'))?.ancestors).toEqual([
      { slug: 'grupo-de-prueba', name: 'Grupo de prueba' },
    ]);
    expect((await pageOf('categoria-del-otro'))?.ancestors).toEqual([{ slug: 'otro-grupo', name: 'Otro grupo' }]);
    expect((await pageOf('grupo-de-prueba'))?.ancestors).toEqual([]);
  });

  it('names the group then the category on the product page, root first', async () => {
    await twoGroups();

    const product = await getPublicProductBySlug('tornillo-nuevo-uno');

    expect(product?.categorySlug).toBe('categoria-nueva');
    expect(product?.categoryTrail).toEqual([
      { slug: 'grupo-de-prueba', name: 'Grupo de prueba' },
      { slug: 'categoria-nueva', name: 'Categoría nueva' },
    ]);
  });

  it('ends the trail at the group for a product directly in a group (AC 31)', async () => {
    await twoGroups();

    const product = await getPublicProductBySlug('tornillo-propio');

    expect(product?.categorySlug).toBe('grupo-de-prueba');
    expect(product?.categoryTrail).toEqual([{ slug: 'grupo-de-prueba', name: 'Grupo de prueba' }]);
  });
});

describe('TT-11 search over several groups', () => {
  it('finds a product of each group and of each new category, each with its own category slug', async () => {
    await twoGroups();

    const result = await getPublicSearchPage(parseSearchTerm('zafiro'), 1);

    expect(result?.state).toBe('results');
    if (result?.state !== 'results') return;
    expect(result.productCount).toBe(5);
    expect(result.products.map((card) => card.slug).sort()).toEqual([...WORLD_PRODUCTS].sort());
    const categoryOf = Object.fromEntries(result.products.map((card) => [card.slug, card.categorySlug]));
    expect(categoryOf).toEqual({
      'tornillo-propio': 'grupo-de-prueba',
      'tornillo-nuevo-uno': 'categoria-nueva',
      'tornillo-nuevo-dos': 'categoria-nueva',
      'tornillo-dos': 'categoria-nueva-dos',
      'tuerca-del-otro': 'categoria-del-otro',
    });
    // A card names no category and no group: the drawing alone stands for it (AC 37).
    const shown = JSON.stringify(result.products);
    for (const name of ['Categoría nueva', 'Grupo de prueba', 'Otro grupo']) expect(shown).not.toContain(name);
  });

  it('finds a product the moment it is listed, in a category that had none', async () => {
    const world = await twoGroups();
    expect(await searchSlugs('zafiro')).not.toContain('tornillo-tres');

    await listIn('tornillo-tres', world.vacia.id);

    expect(await searchSlugs('zafiro')).toContain('tornillo-tres');
  });
});

describe('TT-12 the sitemap with several groups', () => {
  it('lists a populated second group and new categories, and omits an empty category', async () => {
    await twoGroups();

    const listed = await getSitemapCategorySlugs();

    for (const slug of ['grupo-de-prueba', 'categoria-nueva', 'categoria-nueva-dos', 'otro-grupo', 'categoria-del-otro']) {
      expect(listed, slug).toContain(slug);
    }
    expect(listed).not.toContain('categoria-vacia');
    // Nothing of the empty fixed tree is listed with it.
    expect(listed).not.toContain(ROOT_SLUG);
    expect((await sitemapProducts()).sort()).toEqual([...WORLD_PRODUCTS].sort());
  });

  it('omits a group and its category whose only products are hidden or from an unapproved feed', async () => {
    await twoGroups();
    const oculto = await insertCategory({ slug: 'grupo-oculto', name: 'Grupo oculto' });
    const ocultoHija = await insertCategory({ slug: 'hija-oculta', parentId: oculto.id });
    await insertListedProduct({ slug: 'producto-oculto', prices: [100], categoryId: ocultoHija.id, isHidden: true });
    const sinAprobar = await insertCategory({ slug: 'grupo-sin-aprobar', name: 'Grupo sin aprobar' });
    const sinAprobarHija = await insertCategory({ slug: 'hija-sin-aprobar', parentId: sinAprobar.id });
    const feedId = await insertFeed((await insertShop()).id, { isApproved: false });
    await insertListedProduct({ slug: 'producto-sin-aprobar', prices: [100], categoryId: sinAprobarHija.id, feedId });

    const listed = await getSitemapCategorySlugs();

    expect(listed).toContain('grupo-de-prueba');
    for (const slug of ['grupo-oculto', 'hija-oculta', 'grupo-sin-aprobar', 'hija-sin-aprobar']) {
      expect(listed, slug).not.toContain(slug);
    }
    expect(await sitemapProducts()).not.toContain('producto-oculto');
    expect(await sitemapProducts()).not.toContain('producto-sin-aprobar');
  });

  it('drops a group and its category on the next read once an admin hides their only product', async () => {
    const grupo = await insertCategory({ slug: 'grupo-de-un-producto', name: 'Grupo de un producto' });
    const hija = await insertCategory({ slug: 'hija-de-un-producto', parentId: grupo.id });
    await listIn('el-unico', hija.id);
    expect(await getSitemapCategorySlugs()).toEqual(expect.arrayContaining([grupo.slug, hija.slug]));

    await getDb().update(products).set({ isHidden: true }).where(eq(products.slug, 'el-unico'));

    const listed = await getSitemapCategorySlugs();
    expect(listed).not.toContain(grupo.slug);
    expect(listed).not.toContain(hija.slug);
  });
});

// Guardrail 1 and ruling 5 on every reader of a second group: a category whose only product is not
// public, beside a populated category of the same group, appears on none of them.
describe('what stays off every reader of a second group (guardrail 1, ruling 5)', () => {
  type Setup = {
    product?: { isHidden?: boolean; categoryId?: null };
    shop?: { isApproved?: boolean };
    feed?: { isApproved?: boolean };
    offer?: { isHidden?: boolean; inReview?: boolean; isRemoved?: boolean };
  };

  it.each<[string, Setup]>([
    ['the product is hidden', { product: { isHidden: true } }],
    ['the offer is hidden', { offer: { isHidden: true } }],
    ['the offer is in review', { offer: { inReview: true } }],
    ['the offer is removed', { offer: { isRemoved: true } }],
    ['the feed is not approved', { feed: { isApproved: false } }],
    ['the shop is not approved', { shop: { isApproved: false } }],
    ['the product has no category', { product: { categoryId: null } }],
  ])('shows nothing of a product when %s', async (_cause, setup) => {
    const grupo = await insertCategory({ slug: 'grupo-de-prueba', name: 'Grupo de prueba' });
    const buena = await insertCategory({ slug: 'categoria-buena', name: 'Categoría buena', parentId: grupo.id, position: 1 });
    const mala = await insertCategory({ slug: 'categoria-mala', name: 'Categoría mala', parentId: grupo.id, position: 0 });
    await listIn('producto-de-control', buena.id);
    const shop = await insertShop(setup.shop);
    const feedId = await insertFeed(shop.id, setup.feed);
    const product = await insertProduct({
      slug: 'producto-excluido',
      title: 'Zafiro producto-excluido',
      categoryId: mala.id,
      ...setup.product,
    });
    await insertOffer({ productId: product.id, feedId, ...setup.offer });

    const tree = await getPublicCategoryTree();
    expect(tree.map((group) => [group.slug, group.productCount, slugs(group.children)])).toEqual([
      ['grupo-de-prueba', 1, ['categoria-buena']],
    ]);
    expect((await pageOf('grupo-de-prueba'))?.products.map((card) => card.slug)).toEqual(['producto-de-control']);
    expect(await getPublicSubcategories('grupo-de-prueba')).toEqual([
      { slug: 'categoria-buena', name: 'Categoría buena' },
    ]);
    expect(await searchSlugs('zafiro')).toEqual(['producto-de-control']);
    expect(await getPublicProductBySlug('producto-excluido')).toBeNull();
    const listed = await getSitemapCategorySlugs();
    expect(listed).toEqual(expect.arrayContaining(['grupo-de-prueba', 'categoria-buena']));
    expect(listed).not.toContain('categoria-mala');
    expect(await sitemapProducts()).toEqual(['producto-de-control']);
  });
});
