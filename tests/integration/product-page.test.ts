import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { eq } from 'drizzle-orm';

import { closeDb, getDb } from '@/db/client';
import { categories, offers, products } from '@/db/schema';
import { importFeeds } from '@/server/importer';
import { getPublicProductBySlug, type PublicProductPage } from '@/server/catalogue/product-page';

import {
  insertCategory,
  insertCategoryMapping,
  insertFeed,
  insertFixtureFeed,
  insertListedProduct,
  insertOffer,
  insertProduct,
  insertShop,
  productBySlug,
} from '../support/catalogue';
import { insertOilProduct } from '../support/attributes';
import { fiveTargets } from '../support/categories';
import { resetDatabase } from '../support/db';
import { fixtureDeps } from '../support/feeds';
import { stubNetworkOff } from '../support/network-off';
import { BACKSTOP_MODES, stubLocalFlag, type LocalFlagMode } from '../support/local-flag';
import { pgErrorOf } from '../support/pg-error';

beforeEach(async () => {
  await resetDatabase();
  stubNetworkOff();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

describe('getPublicProductBySlug shape (C-11)', () => {
  it('returns exactly the contract keys, with integer cents and a Date', async () => {
    const shop = await insertShop({ name: 'Tienda Forma' });
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({
      slug: 'forma',
      title: 'Producto forma',
      brand: 'MarcaF',
      partNumber: 'PN 1',
      ean: '2000000000015',
      description: 'Texto plano',
    });
    const updated = new Date('2026-10-05T08:30:00Z');
    const offerId = await insertOffer({
      productId: product.id,
      feedId,
      priceCents: 1999,
      priceUpdatedAt: updated,
    });

    const page = await getPublicProductBySlug('forma');

    // toEqual on the whole value: adding `url`, a shop id or an internal id
    // to the public contract fails here on purpose. One shop: shopCount 1 and
    // no saving (S17.3 D-2, D-6).
    expect(page).toEqual({
      slug: 'forma',
      title: 'Producto forma',
      brand: 'MarcaF',
      partNumber: 'PN 1',
      ean: '2000000000015',
      description: 'Texto plano',
      offers: [
        {
          offerId,
          shopName: 'Tienda Forma',
          priceCents: 1999,
          priceUpdatedAt: updated,
          isBestPrice: false,
        },
      ],
      categorySlug: 'categoria-de-prueba',
      categoryTrail: [{ slug: 'categoria-de-prueba', name: 'Categoría de prueba' }],
      demoOnly: false,
      indexable: true,
      attributes: null,
      pricePerLitreCents: null,
      shopCount: 1,
      savingCents: null,
    } satisfies PublicProductPage);
    expect(page?.offers[0].priceUpdatedAt).toBeInstanceOf(Date);
    expect(Number.isInteger(page?.offers[0].priceCents)).toBe(true);
  });

  it('never exposes the affiliate url of an offer', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({ slug: 'sin-url' });
    await insertOffer({
      productId: product.id,
      feedId,
      url: 'https://affiliate.example/secret-tracking-link',
    });
    const page = await getPublicProductBySlug('sin-url');
    expect(JSON.stringify(page)).not.toContain('affiliate.example');
    expect(JSON.stringify(page)).not.toContain('secret-tracking-link');
  });

  it('keeps null brand, part number, EAN and description as null', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({ slug: 'solo-titulo', title: 'Solo titulo' });
    await insertOffer({ productId: product.id, feedId });
    const page = await getPublicProductBySlug('solo-titulo');
    expect(page).toMatchObject({
      title: 'Solo titulo',
      brand: null,
      partNumber: null,
      ean: null,
      description: null,
    });
  });

  it('returns description text as stored, without interpreting markup', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({
      slug: 'con-html',
      description: '<b>negrita</b> & <script>x()</script>',
    });
    await insertOffer({ productId: product.id, feedId });
    expect((await getPublicProductBySlug('con-html'))?.description).toBe(
      '<b>negrita</b> & <script>x()</script>',
    );
  });

  it('stores empty feed cells as null and the page returns them as null', async () => {
    const { feedId } = await insertFixtureFeed('empty-cells.csv');
    // The fixture's only filled optional cell is its category, mapped so the page is public.
    await insertCategoryMapping(feedId, 'Varios', (await insertCategory()).id);
    await importFeeds(getDb(), { deps: fixtureDeps });

    const stored = await productBySlug('producto-con-celdas-vacias');
    expect(stored.brand).toBeNull();
    expect(stored.brandNormalised).toBeNull();
    expect(stored.partNumber).toBeNull();
    expect(stored.partNumberNormalised).toBeNull();
    expect(stored.ean).toBeNull();
    expect(stored.eanNormalised).toBeNull();
    expect(stored.description).toBeNull();

    const page = await getPublicProductBySlug('producto-con-celdas-vacias');
    expect(page).toMatchObject({ brand: null, partNumber: null, ean: null, description: null });
  });
});

describe('getPublicProductBySlug category trail (S11.5)', () => {
  async function productIn(slug: string, categoryId: number) {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({ slug, categoryId });
    await insertOffer({ productId: product.id, feedId });
  }

  it('is a single crumb for a product in a root category', async () => {
    const root = await insertCategory({ slug: 'raiz-sola', name: 'Raíz sola' });
    await productIn('en-raiz', root.id);
    const page = await getPublicProductBySlug('en-raiz');
    expect(page?.categoryTrail).toEqual([{ slug: 'raiz-sola', name: 'Raíz sola' }]);
    expect(page?.categorySlug).toBe('raiz-sola');
  });

  it('is root first and ends with the own category for a child', async () => {
    const root = await insertCategory({ slug: 'padre', name: 'Padre' });
    const child = await insertCategory({ slug: 'hijo', name: 'Hijo', parentId: root.id });
    await productIn('en-hijo', child.id);
    const page = await getPublicProductBySlug('en-hijo');
    expect(page?.categoryTrail).toEqual([
      { slug: 'padre', name: 'Padre' },
      { slug: 'hijo', name: 'Hijo' },
    ]);
    expect(page?.categoryTrail.at(-1)?.slug).toBe(page?.categorySlug);
  });

  it('holds three crumbs, root first, for a three-level chain', async () => {
    const root = await insertCategory({ slug: 'nivel-1', name: 'Nivel 1' });
    const mid = await insertCategory({ slug: 'nivel-2', name: 'Nivel 2', parentId: root.id });
    const leaf = await insertCategory({ slug: 'nivel-3', name: 'Nivel 3', parentId: mid.id });
    await productIn('en-nivel-3', leaf.id);
    const page = await getPublicProductBySlug('en-nivel-3');
    expect(page?.categoryTrail.map((crumb) => crumb.slug)).toEqual(['nivel-1', 'nivel-2', 'nivel-3']);
    expect(page?.categoryTrail.map((crumb) => crumb.name)).toEqual(['Nivel 1', 'Nivel 2', 'Nivel 3']);
  });

  it('exposes only slug and name on a crumb, never an internal id', async () => {
    const root = await insertCategory({ slug: 'solo-dos', name: 'Solo dos' });
    const child = await insertCategory({ slug: 'solo-dos-hijo', name: 'Hijo', parentId: root.id });
    await productIn('sin-ids', child.id);
    const page = await getPublicProductBySlug('sin-ids');
    for (const crumb of page?.categoryTrail ?? []) {
      expect(Object.keys(crumb).sort()).toEqual(['name', 'slug']);
    }
  });

  it('terminates on a parent cycle with a bounded trail that ends at the own category', async () => {
    const a = await insertCategory({ slug: 'ciclo-a', name: 'Ciclo A' });
    const b = await insertCategory({ slug: 'ciclo-b', name: 'Ciclo B', parentId: a.id });
    await getDb().update(categories).set({ parentId: b.id }).where(eq(categories.id, a.id));
    await productIn('en-ciclo', b.id);

    const page = await getPublicProductBySlug('en-ciclo');
    expect(page).not.toBeNull();
    const trail = page?.categoryTrail ?? [];
    expect(trail.length).toBeGreaterThanOrEqual(1);
    expect(trail.length).toBeLessThanOrEqual(9);
    expect(trail.at(-1)?.slug).toBe('ciclo-b');
  });

  it('truncates a chain deeper than the cap at the root end instead of failing', async () => {
    let parentId: number | null = null;
    let last = { id: 0, slug: '' };
    for (let level = 1; level <= 12; level += 1) {
      last = await insertCategory({ slug: `hondo-${level}`, name: `Hondo ${level}`, parentId });
      parentId = last.id;
    }
    await productIn('muy-hondo', last.id);
    const trail = (await getPublicProductBySlug('muy-hondo'))?.categoryTrail ?? [];
    expect(trail.length).toBeLessThanOrEqual(9);
    expect(trail.at(-1)?.slug).toBe('hondo-12');
  });

  it('follows the real fixed tree: the root, then the leaf', async () => {
    const [leaf] = await getDb()
      .select({ id: categories.id, slug: categories.slug, name: categories.name })
      .from(categories)
      .where(eq(categories.slug, 'filtros-de-aire'));
    await productIn('en-arbol-fijo', leaf.id);
    const trail = (await getPublicProductBySlug('en-arbol-fijo'))?.categoryTrail ?? [];
    expect(trail).toHaveLength(2);
    expect(trail[0].slug).toBe('mantenimiento-del-coche');
    expect(trail[1]).toEqual({ slug: leaf.slug, name: leaf.name });
  });
});

describe('getPublicProductBySlug best price (S11.5, D-1)', () => {
  async function flagsFor(slug: string, prices: number[]) {
    await insertListedProduct({ slug, prices });
    const page = await getPublicProductBySlug(slug);
    return page?.offers.map((offer) => [offer.priceCents, offer.isBestPrice]);
  }

  it('flags both offers of a tie at the lowest price and not the dearer one', async () => {
    expect(await flagsFor('empate', [1130, 1049, 1049])).toEqual([
      [1049, true],
      [1049, true],
      [1130, false],
    ]);
  });

  it('flags only the cheapest of distinct prices', async () => {
    expect(await flagsFor('distintos', [1530, 1195, 1295])).toEqual([
      [1195, true],
      [1295, false],
      [1530, false],
    ]);
  });

  it('flags nothing for a single offer', async () => {
    expect(await flagsFor('una', [1049])).toEqual([[1049, false]]);
  });

  it('flags nothing when every offer has the same price', async () => {
    expect(await flagsFor('iguales', [1049, 1049, 1049])).toEqual([
      [1049, false],
      [1049, false],
      [1049, false],
    ]);
  });

  it('does not let a cheaper hidden offer take the flag away from the visible cheapest', async () => {
    const product = await insertProduct({ slug: 'oculta-barata' });
    const flagged = await insertFeed((await insertShop()).id);
    const dearer = await insertFeed((await insertShop()).id);
    const hiddenFeed = await insertFeed((await insertShop()).id);
    await insertOffer({ productId: product.id, feedId: hiddenFeed, priceCents: 100, isHidden: true });
    await insertOffer({ productId: product.id, feedId: flagged, priceCents: 1000 });
    await insertOffer({ productId: product.id, feedId: dearer, priceCents: 1200 });

    const page = await getPublicProductBySlug('oculta-barata');
    expect(page?.offers.map((offer) => [offer.priceCents, offer.isBestPrice])).toEqual([
      [1000, true],
      [1200, false],
    ]);
  });

  it('does not let a cheaper offer of an unapproved feed take the flag away', async () => {
    const product = await insertProduct({ slug: 'feed-sin-aprobar' });
    const approved = await insertFeed((await insertShop()).id);
    const approvedDear = await insertFeed((await insertShop()).id);
    const unapproved = await insertFeed((await insertShop()).id, { isApproved: false });
    await insertOffer({ productId: product.id, feedId: unapproved, priceCents: 50 });
    await insertOffer({ productId: product.id, feedId: approved, priceCents: 900 });
    await insertOffer({ productId: product.id, feedId: approvedDear, priceCents: 950 });

    const page = await getPublicProductBySlug('feed-sin-aprobar');
    expect(page?.offers.map((offer) => [offer.priceCents, offer.isBestPrice])).toEqual([
      [900, true],
      [950, false],
    ]);
  });

  it('flags nothing when hiding the dearer offer leaves a single visible one', async () => {
    const product = await insertProduct({ slug: 'queda-una' });
    const cheap = await insertFeed((await insertShop()).id);
    const dear = await insertFeed((await insertShop()).id);
    await insertOffer({ productId: product.id, feedId: cheap, priceCents: 500 });
    await insertOffer({ productId: product.id, feedId: dear, priceCents: 900, isHidden: true });

    const page = await getPublicProductBySlug('queda-una');
    expect(page?.offers.map((offer) => [offer.priceCents, offer.isBestPrice])).toEqual([[500, false]]);
  });

  it('never returns a page, so flags nothing, when every offer is hidden or unapproved', async () => {
    const product = await insertProduct({ slug: 'sin-visibles' });
    const hiddenFeed = await insertFeed((await insertShop()).id);
    const unapproved = await insertFeed((await insertShop()).id, { isApproved: false });
    await insertOffer({ productId: product.id, feedId: hiddenFeed, isHidden: true });
    await insertOffer({ productId: product.id, feedId: unapproved });
    expect(await getPublicProductBySlug('sin-visibles')).toBeNull();
  });
});

describe('getPublicProductBySlug blank text fields (S11.5)', () => {
  it('returns blank brand, part number, EAN and description as null', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({
      slug: 'en-blanco',
      brand: '  ',
      partNumber: '',
      ean: ' ',
      description: '  \n ',
    });
    await insertOffer({ productId: product.id, feedId });
    const page = await getPublicProductBySlug('en-blanco');
    expect(page).toMatchObject({ brand: null, partNumber: null, ean: null, description: null });
  });

  it('trims a padded value instead of returning it as stored', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({
      slug: 'con-espacios',
      brand: ' MarcaX ',
      partNumber: ' OC 1 ',
      ean: ' 2000000000015 ',
      description: '  Texto  ',
    });
    await insertOffer({ productId: product.id, feedId });
    const page = await getPublicProductBySlug('con-espacios');
    expect(page).toMatchObject({
      brand: 'MarcaX',
      partNumber: 'OC 1',
      ean: '2000000000015',
      description: 'Texto',
    });
  });

  it('does not make one blank field null its neighbours', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({ slug: 'mixto', brand: '   ', partNumber: 'REF-9' });
    await insertOffer({ productId: product.id, feedId });
    const page = await getPublicProductBySlug('mixto');
    expect(page?.brand).toBeNull();
    expect(page?.partNumber).toBe('REF-9');
  });
});

describe('getPublicProductBySlug ordering (C-11)', () => {
  it('orders offers by price, then shop name, then offer id, in SQL', async () => {
    const product = await insertProduct({ slug: 'orden' });
    // Inserted in the order that would be wrong if the database did not sort:
    // Zeta first (lowest ids), the cheapest last.
    const zeta = await insertShop({ name: 'Zeta' });
    const alfa1 = await insertShop({ name: 'Alfa' });
    const alfa2 = await insertShop({ name: 'Alfa' });
    const cheap = await insertShop({ name: 'Mitad' });
    const zetaOffer = await insertOffer({ productId: product.id, feedId: await insertFeed(zeta.id), priceCents: 1000 });
    const alfaOffer1 = await insertOffer({ productId: product.id, feedId: await insertFeed(alfa1.id), priceCents: 1000 });
    const alfaOffer2 = await insertOffer({ productId: product.id, feedId: await insertFeed(alfa2.id), priceCents: 1000 });
    const cheapOffer = await insertOffer({ productId: product.id, feedId: await insertFeed(cheap.id), priceCents: 900 });

    const page = await getPublicProductBySlug('orden');
    expect(page?.offers.map((offer) => offer.offerId)).toEqual([
      cheapOffer, // 900 first
      alfaOffer1, // price tie: shop name Alfa before Zeta
      alfaOffer2, // same price, same shop name: lower offer id first
      zetaOffer,
    ]);
  });

  it('puts the cheaper of the two demo-style shops first', async () => {
    const product = await insertProduct({ slug: 'dos-tiendas' });
    const dearShop = await insertShop({ name: 'Tienda Demo Uno' });
    const cheapShop = await insertShop({ name: 'Tienda Demo Dos' });
    await insertOffer({ productId: product.id, feedId: await insertFeed(dearShop.id), priceCents: 1299 });
    await insertOffer({ productId: product.id, feedId: await insertFeed(cheapShop.id), priceCents: 1149 });
    const page = await getPublicProductBySlug('dos-tiendas');
    expect(page?.offers.map((offer) => [offer.shopName, offer.priceCents])).toEqual([
      ['Tienda Demo Dos', 1149],
      ['Tienda Demo Uno', 1299],
    ]);
  });
});

// S15.3 (US-15.3) ACs 31, 36, 37, 39 and the three database checks of the store: the page reader answers the
// engine-oil attributes only for a product in aceite-de-motor, as written forms, and null when none is held;
// the store refuses a volume outside 100..220000 ml and an empty set. How the import fills them is
// importer-attributes.test.ts; the rendered card is unit/product-attributes.test.ts. Every value is invented.
describe('getPublicProductBySlug attributes (S15.3, AC 36, 37, 39)', () => {
  const HELD = {
    attrViscosity: '10W-40',
    attrVolumeMl: 1500,
    attrAcea: ['A3/B4', 'C2'],
    attrOilType: 'semi-synthetic',
    attrApprovals: ['VW 504 00', 'MB 229.51'],
  } satisfies Partial<typeof products.$inferInsert>;

  /** A public product (one visible offer) in the category with the given slug, holding `held`. */
  async function inCategory(
    categorySlug: string | null,
    held: Partial<typeof products.$inferInsert>,
    o: { slug?: string; hidden?: boolean; shopApproved?: boolean } = {},
  ) {
    const targets = await fiveTargets();
    const category = targets.find((target) => target.slug === categorySlug);
    const shop = await insertShop({ isApproved: o.shopApproved });
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({
      slug: o.slug ?? 'aceite-prueba',
      categoryId: categorySlug === null ? null : category?.id,
      isHidden: o.hidden ?? false,
      ...held,
    });
    await insertOffer({ productId: product.id, feedId, priceCents: 1999 });
    return product;
  }

  it('AC 36: an engine-oil product holding all five returns them as written forms: litres with a decimal comma, ACEA and approvals as held, the family as its key', async () => {
    await inCategory('aceite-de-motor', HELD);

    const page = await getPublicProductBySlug('aceite-prueba');

    expect(page?.attributes).toEqual({
      viscosity: '10W-40',
      volume: '1,5\u00a0L',
      acea: ['A3/B4', 'C2'],
      oilType: 'semi-synthetic',
      approvals: ['VW 504 00', 'MB 229.51'],
    });
  });

  it('AC 37: an attribute the product does not hold is null, and each of the five can be the only one held', async () => {
    const one: [string, Partial<typeof products.$inferInsert>, Record<string, unknown>][] = [
      ['viscosity', { attrViscosity: '0W-20' }, { viscosity: '0W-20' }],
      ['volume', { attrVolumeMl: 100 }, { volume: '0,1\u00a0L' }],
      ['acea', { attrAcea: ['C5'] }, { acea: ['C5'] }],
      ['oil type', { attrOilType: 'mineral' }, { oilType: 'mineral' }],
      ['approvals', { attrApprovals: ['VW 504 00'] }, { approvals: ['VW 504 00'] }],
    ];
    for (const [name, held, expected] of one) {
      await resetDatabase();
      await inCategory('aceite-de-motor', held);
      const page = await getPublicProductBySlug('aceite-prueba');
      expect(page?.attributes, name).toEqual({ viscosity: null, volume: null, acea: null, oilType: null, approvals: null, ...expected });
    }
  });

  it('AC 37: an engine-oil product that holds none has attributes null, not an object of nulls', async () => {
    await inCategory('aceite-de-motor', {});

    expect((await getPublicProductBySlug('aceite-prueba'))?.attributes).toBeNull();
  });

  it('AC 37 (D-4): a stored value outside its closed set is absent on the page: viscosity, ACEA and oil type alike', async () => {
    // Only a viscosity that merely looks like a grade: nothing else is held, so there is no card at all.
    await inCategory('aceite-de-motor', { attrViscosity: '99W-999' });
    expect((await getPublicProductBySlug('aceite-prueba'))?.attributes).toBeNull();

    // Every off-set value drops out on its own; what is in its set (the volume, the C2 of the ACEA list, the approvals) stays.
    await resetDatabase();
    await inCategory('aceite-de-motor', { ...HELD, attrViscosity: '10w-40', attrAcea: ['Z9', 'C2'], attrOilType: 'otro' });
    expect((await getPublicProductBySlug('aceite-prueba'))?.attributes).toEqual({
      viscosity: null,
      volume: '1,5\u00a0L',
      acea: ['C2'],
      oilType: null,
      approvals: ['VW 504 00', 'MB 229.51'],
    });
  });

  it('AC 39: a product outside aceite-de-motor returns null attributes whatever is stored, in each of the four filter categories', async () => {
    for (const slug of ['filtros-de-aceite', 'filtros-de-aire', 'filtros-de-combustible', 'filtros-de-habitaculo']) {
      await resetDatabase();
      const product = await inCategory(slug, HELD);
      expect(JSON.stringify(await productBySlug(product.slug)).includes('10W-40'), slug).toBe(true); // stored
      expect((await getPublicProductBySlug('aceite-prueba'))?.attributes, slug).toBeNull();
    }
  });

  it('AC 39: a product in no category is not public at all, so it has no attribute to show', async () => {
    await inCategory(null, HELD);

    expect(await getPublicProductBySlug('aceite-prueba')).toBeNull();
  });

  it('AC 31: a hidden product and a product whose only offers are from an unapproved shop have no page, and so no attribute', async () => {
    await inCategory('aceite-de-motor', HELD, { slug: 'oculto', hidden: true });
    await inCategory('aceite-de-motor', HELD, { slug: 'sin-aprobar', shopApproved: false });

    expect(await getPublicProductBySlug('oculto')).toBeNull();
    expect(await getPublicProductBySlug('sin-aprobar')).toBeNull();
  });

  it('AC 31: a product with an approved offer and an unapproved one shows its attributes and only the approved offer', async () => {
    const product = await inCategory('aceite-de-motor', HELD);
    const unapproved = await insertShop({ name: 'Tienda Sin Aprobar', isApproved: false });
    await insertOffer({ productId: product.id, feedId: await insertFeed(unapproved.id), priceCents: 500 });

    const page = await getPublicProductBySlug('aceite-prueba');

    expect(page?.attributes).toMatchObject({ viscosity: '10W-40' });
    expect(page?.offers.map((offer) => offer.priceCents)).toEqual([1999]);
  });

  it('AC 40: the rest of the answer is the same with and without attributes: the same keys but `attributes`', async () => {
    await inCategory('aceite-de-motor', {}, { slug: 'sin-datos' });
    await inCategory('aceite-de-motor', HELD, { slug: 'con-datos' });

    const without = await getPublicProductBySlug('sin-datos');
    const withHeld = await getPublicProductBySlug('con-datos');

    expect(Object.keys(withHeld ?? {}).sort()).toEqual(Object.keys(without ?? {}).sort());
    expect(Object.keys(withHeld?.attributes ?? {}).sort()).toEqual(['acea', 'approvals', 'oilType', 'viscosity', 'volume']);
  });
});

describe('the store of the attributes: its three structural checks (S15.3, C4)', () => {
  const insertWith = (held: Partial<typeof products.$inferInsert>) => insertProduct({ slug: 'comprobacion', ...held });

  it.each([100, 220000, 1005])('accepts a volume of %i ml', async (ml) => {
    await insertWith({ attrVolumeMl: ml });
    expect((await productBySlug('comprobacion')).attrVolumeMl).toBe(ml);
  });

  it.each([99, 220001, 0, -5])('refuses a volume of %i ml with the range check', async (ml) => {
    const error = await pgErrorOf(insertWith({ attrVolumeMl: ml }));
    expect(error).toEqual({ code: '23514', constraint: 'products_attr_volume_ml_range' });
  });

  it('refuses an empty ACEA set and an empty approvals list, each with its own check', async () => {
    expect(await pgErrorOf(insertWith({ attrAcea: [] }))).toEqual({ code: '23514', constraint: 'products_attr_acea_nonempty' });
    expect(await pgErrorOf(insertWith({ attrApprovals: [] }))).toEqual({ code: '23514', constraint: 'products_attr_approvals_nonempty' });
  });

  it('accepts absent (null) for all five, and a set of one item', async () => {
    await insertWith({});
    await resetDatabase();
    await insertWith({ attrAcea: ['C2'], attrApprovals: ['VW 504 00'] });
    expect(await productBySlug('comprobacion')).toMatchObject({
      attrViscosity: null,
      attrVolumeMl: null,
      attrOilType: null,
      attrAcea: ['C2'],
      attrApprovals: ['VW 504 00'],
    });
  });

  it('does not repeat the closed sets: a value outside a set is the importer\'s to refuse, not the database\'s (rule 1: the code is their one home)', async () => {
    await insertWith({ attrViscosity: '99W-999', attrOilType: 'otro', attrAcea: ['Z9'] });
    expect((await productBySlug('comprobacion')).attrViscosity).toBe('99W-999');
  });
});

// S17.2 (US-17.2) ACs 11, 18, 20: the product page's per-litre amount, integer cents, from the lowest visible offer's
// price and the stored volume, for an engine-oil product only. The line it feeds is unit/product-components.test.ts and
// unit/product-page-attributes.test.ts; the arithmetic is unit/price-per-litre.test.ts.
describe('getPublicProductBySlug price per litre (S17.2, AC 11, 18, 20)', () => {
  const perLitre = async (slug: string) => (await getPublicProductBySlug(slug))?.pricePerLitreCents;

  it('AC 18: is the lowest visible offer\'s price over the stored volume, in whole cents: 2949 over 4 000 ml is 737', async () => {
    await insertOilProduct({ slug: 'aceite-dos-tiendas', volumeMl: 4000, prices: [3339, 2949] });
    const page = await getPublicProductBySlug('aceite-dos-tiendas');
    expect(page?.offers[0].priceCents).toBe(2949);
    expect(page?.pricePerLitreCents).toBe(737);
    expect(Number.isInteger(page?.pricePerLitreCents)).toBe(true);
  });

  it('AC 18: is the same with one shop, and rounds half up on a tie (1595 over 2 000 ml is 798)', async () => {
    await insertOilProduct({ slug: 'aceite-una-tienda', volumeMl: 2000, prices: [1595] });
    expect(await perLitre('aceite-una-tienda')).toBe(798);
  });

  it.each([
    ['hidden', { isHidden: true }],
    ['removed', { isRemoved: true }],
    ['in review', { inReview: true }],
  ] as const)('AC 11: a cheaper offer that is %s is not the price and is not the figure: it follows the next offer', async (_name, state) => {
    const product = await insertOilProduct({ slug: 'aceite-oferta', volumeMl: 4000, prices: [1000, 3339] });
    await getDb().update(offers).set(state).where(eq(offers.id, product.offerIds[0]));
    const page = await getPublicProductBySlug('aceite-oferta');
    expect(page?.offers.map((offer) => offer.priceCents)).toEqual([3339]);
    expect(page?.pricePerLitreCents).toBe(835);
  });

  it('AC 11: a cheaper offer of an unapproved feed or shop is not the figure either', async () => {
    const product = await insertOilProduct({ slug: 'aceite-sin-aprobar', volumeMl: 4000, prices: [3339] });
    await insertOffer({ productId: product.id, feedId: await insertFeed((await insertShop()).id, { isApproved: false }), priceCents: 1000 });
    await insertOffer({ productId: product.id, feedId: await insertFeed((await insertShop({ isApproved: false })).id), priceCents: 900 });
    expect(await perLitre('aceite-sin-aprobar')).toBe(835);
  });

  it('AC 20: is null for an engine oil holding no volume, with the other attributes held', async () => {
    await insertOilProduct({ slug: 'aceite-sin-volumen', viscosity: '5W-30', acea: ['C3'], volumeMl: null, prices: [2949] });
    const page = await getPublicProductBySlug('aceite-sin-volumen');
    expect(page?.attributes).not.toBeNull();
    expect(page?.pricePerLitreCents).toBeNull();
  });

  it('AC 20: is null for a product that is not an engine oil, whatever volume is stored for it (A-4)', async () => {
    const filter = (await fiveTargets()).find((target) => target.slug === 'filtros-de-aceite');
    await insertListedProduct({ slug: 'filtro-con-valor', prices: [2949], categoryId: filter?.id, extra: { attrVolumeMl: 4000 } });
    expect(await perLitre('filtro-con-valor')).toBeNull();
  });

  it('AC 19: is on the page and never on an offer: the offer rows keep their own fields', async () => {
    await insertOilProduct({ slug: 'aceite-ofertas', volumeMl: 4000, prices: [3339, 2949] });
    const page = await getPublicProductBySlug('aceite-ofertas');
    for (const offer of page?.offers ?? []) {
      expect(Object.keys(offer).sort()).toEqual(['isBestPrice', 'offerId', 'priceCents', 'priceUpdatedAt', 'shopName']);
    }
  });

  it('AC 21: writes the Volumen row in the new form beside the figure: "4 L" with a non-breaking space', async () => {
    await insertOilProduct({ slug: 'aceite-forma', volumeMl: 4500, prices: [3195] });
    const page = await getPublicProductBySlug('aceite-forma');
    expect(page?.attributes?.volume).toBe('4,5\u00a0L');
    expect(page?.pricePerLitreCents).toBe(710);
  });
});

// S17.3 (US-17.3) ACs 3 to 6, 8, 12, 13 and 52, through the real reader: the product page's distinct-shop count and
// its saving are made from the offer rows the page itself lists, so they follow every rule that list follows. The
// arithmetic alone is unit/shop-spread.test.ts; the writers (hide) join in hide-public-sweep.test.ts.
describe('getPublicProductBySlug shop count and saving (S17.3, AC 3 to 6, 8, 12, 13, 52)', () => {
  type Spec = {
    shop: string;
    price: number;
    /** The shop or the feed the offer comes through is not approved. */
    shopApproved?: boolean;
    feedApproved?: boolean;
    /** The offer sits in a collected feed (S12.2). */
    collected?: boolean;
    offer?: Partial<typeof offers.$inferInsert>;
  };

  /** A product with one offer per spec; the specs that name one shop share that shop and its feed. */
  async function world(slug: string, specs: Spec[]) {
    const product = await insertProduct({ slug });
    const feedOf = new Map<string, number>();
    const offerIds: number[] = [];
    for (const spec of specs) {
      const key = `${spec.shop}|${spec.shopApproved ?? true}|${spec.feedApproved ?? true}|${spec.collected ?? false}`;
      let feedId = feedOf.get(key);
      if (feedId === undefined) {
        const shop = await insertShop({ name: `Tienda ${spec.shop}`, isApproved: spec.shopApproved });
        feedId = await insertFeed(shop.id, {
          isApproved: spec.feedApproved,
          sourceType: spec.collected ? 'collected_file' : undefined,
        });
        feedOf.set(key, feedId);
      }
      offerIds.push(await insertOffer({ productId: product.id, feedId, priceCents: spec.price, ...spec.offer }));
    }
    return { id: product.id, offerIds };
  }

  const figures = async (slug: string) => {
    const page = await getPublicProductBySlug(slug);
    return { shopCount: page?.shopCount, savingCents: page?.savingCents };
  };

  it('is one shop and no saving for one visible offer (AC 8)', async () => {
    await world('una-oferta', [{ shop: 'a', price: 2949 }]);
    expect(await figures('una-oferta')).toEqual({ shopCount: 1, savingCents: null });
  });

  it('is still one shop and no saving for two offers of one shop at two prices, and the page lists both offers (AC 3, 4, 8)', async () => {
    await world('una-tienda', [
      { shop: 'a', price: 2000 },
      { shop: 'a', price: 3500 },
    ]);
    expect(await figures('una-tienda')).toEqual({ shopCount: 1, savingCents: null });
    const offers = (await getPublicProductBySlug('una-tienda'))?.offers;
    expect(offers).toHaveLength(2);
    // D-4: one shop is never "Más barata" against itself.
    expect(offers?.map((offer) => offer.isBestPrice)).toEqual([false, false]);
  });

  it('counts a shop of two offers once and never lets its second offer make the saving: 2000 and 9000 against 2500 is 500 (AC 3, 4)', async () => {
    await world('dos-ofertas-una-tienda', [
      { shop: 'a', price: 2000 },
      { shop: 'a', price: 9000 },
      { shop: 'b', price: 2500 },
    ]);
    expect(await figures('dos-ofertas-una-tienda')).toEqual({ shopCount: 2, savingCents: 500 });
  });

  it('is the dearest shop price minus the cheapest for three shops: 29,49, 33,00 and 35,99 euros give 650 (AC 4)', async () => {
    await world('tres-tiendas', [
      { shop: 'a', price: 2949 },
      { shop: 'b', price: 3300 },
      { shop: 'c', price: 3599 },
    ]);
    const page = await getPublicProductBySlug('tres-tiendas');
    expect(page).toMatchObject({ shopCount: 3, savingCents: 650 });
    // Integer cents, and the offer list still says what it said: the cheapest first.
    expect(Number.isInteger(page?.savingCents)).toBe(true);
    expect(page?.offers.map((offer) => offer.priceCents)).toEqual([2949, 3300, 3599]);
  });

  it('is zero, not null, when every shop price is equal, and one cent when two shops are one cent apart (AC 6)', async () => {
    await world('iguales', [
      { shop: 'a', price: 1500 },
      { shop: 'b', price: 1500 },
    ]);
    await world('un-centimo', [
      { shop: 'a', price: 1049 },
      { shop: 'b', price: 1050 },
    ]);
    expect(await figures('iguales')).toEqual({ shopCount: 2, savingCents: 0 });
    expect(await figures('un-centimo')).toEqual({ shopCount: 2, savingCents: 1 });
  });

  it('is an exact integer for a four-figure saving: 1.234,50 euros is 123450 cents, and the stored prices stay what they were (AC 5, 52)', async () => {
    await world('cuatro-cifras', [
      { shop: 'a', price: 100 },
      { shop: 'b', price: 123_550 },
    ]);
    const page = await getPublicProductBySlug('cuatro-cifras');
    expect(page?.savingCents).toBe(123_450);
    expect(page?.offers.map((offer) => offer.priceCents)).toEqual([100, 123_550]);
    // A derived display figure: no offer row holds it, and nothing was written (AC 52).
    expect((await getDb().select().from(offers)).every((row) => row.priceCents === 100 || row.priceCents === 123_550)).toBe(true);
  });

  describe.each([
    ['hidden', { offer: { isHidden: true } }],
    ['removed', { offer: { isRemoved: true } }],
    ['in review', { offer: { inReview: true } }],
    ['from an unapproved feed', { feedApproved: false }],
    ['from an unapproved shop', { shopApproved: false }],
  ] as const)('an offer that is %s (AC 12)', (_name, state) => {
    it.each([
      ['the cheapest', 100],
      ['the dearest', 90_000],
    ])('is never %s: it does not count as a shop and does not set the saving', async (_end, price) => {
      await world('estado', [
        { shop: 'a', price: 1000 },
        { shop: 'b', price: 1500 },
        { shop: 'c', price, ...state },
      ]);
      expect(await figures('estado')).toEqual({ shopCount: 2, savingCents: 500 });
    });
  });

  it('follows a hide: hiding the cheapest and then the dearest offer changes the count and the saving, and one shop left returns the chip state (AC 12)', async () => {
    const { offerIds } = await world('oculto', [
      { shop: 'a', price: 1000 },
      { shop: 'b', price: 1500 },
      { shop: 'c', price: 2000 },
    ]);
    expect(await figures('oculto')).toEqual({ shopCount: 3, savingCents: 1000 });
    await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, offerIds[0]));
    expect(await figures('oculto')).toEqual({ shopCount: 2, savingCents: 500 });
    await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, offerIds[2]));
    expect(await figures('oculto')).toEqual({ shopCount: 1, savingCents: null });
  });

  it('counts a shop by what it still shows: hiding one of its two offers keeps the shop and moves only its price (AC 3, 12)', async () => {
    const { offerIds } = await world('mueve-precio', [
      { shop: 'a', price: 1000 },
      { shop: 'a', price: 1400 },
      { shop: 'b', price: 2000 },
    ]);
    expect(await figures('mueve-precio')).toEqual({ shopCount: 2, savingCents: 1000 });
    await getDb().update(offers).set({ isHidden: true }).where(eq(offers.id, offerIds[0]));
    expect(await figures('mueve-precio')).toEqual({ shopCount: 2, savingCents: 600 });
  });

  describe('a collected offer and the local flag (AC 13, guardrail 2)', () => {
    const SPECS: Spec[] = [
      { shop: 'a', price: 1000 },
      { shop: 'b', price: 1500 },
      { shop: 'marcada', price: 100, collected: true },
    ];

    it.each(['off', ...BACKSTOP_MODES] as LocalFlagMode[])(
      'flag mode %s: the collected offer is computed out, as if it did not exist, and the page shows no sign of it',
      async (mode) => {
        stubLocalFlag(mode);
        await world('coleccion', SPECS);
        expect(await figures('coleccion')).toEqual({ shopCount: 2, savingCents: 500 });
        const page = await getPublicProductBySlug('coleccion');
        expect(page?.offers.map((offer) => offer.priceCents)).toEqual([1000, 1500]);
        expect(JSON.stringify(page)).not.toMatch(/marcada/);
      },
    );

    it('flag on beside a loopback origin: the collected offer counts as a shop and sets the saving, where it is already shown', async () => {
      stubLocalFlag('on');
      await world('coleccion', SPECS);
      expect(await figures('coleccion')).toEqual({ shopCount: 3, savingCents: 1400 });
      expect((await getPublicProductBySlug('coleccion'))?.offers.map((offer) => offer.priceCents)).toEqual([100, 1000, 1500]);
    });

    it('a product holding only collected offers has no page with the flag off, so no figure to leak', async () => {
      stubLocalFlag('off');
      await world('solo-marcada', [{ shop: 'marcada', price: 100, collected: true }]);
      expect(await getPublicProductBySlug('solo-marcada')).toBeNull();
    });
  });
});
