import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';

import { insertCategory, insertCollectedFeed, insertFeed, insertOffer, insertProduct, insertShop } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { stubLocalFlag } from '../support/local-flag';

// S7.7 (US-7.7, T7.7.2), test target 2, the supplier rule (D-15, AC 1, 3, 4, 5, 19): of the product's listed offers
// that stored their own row's text, the one stored first (the lowest offer id) supplies the title and the description
// together, whatever the price or the order offers were attached in. Read through the product reader and the
// category name sort. Every shop, feed and product is invented.

beforeEach(resetDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

/** A fresh approved shop and feed, so each offer is its own shop's. */
async function feed(): Promise<number> {
  return insertFeed((await insertShop()).id);
}

type Text = { title: string | null; description?: string | null; priceCents: number };

/** A product whose own stored text is `stored`, and one offer per entry, inserted in order (so ids rise). */
async function productWith(slug: string, stored: string, entries: Text[], categoryId?: number) {
  const product = await insertProduct({ slug, title: stored, description: `Descripcion guardada de ${stored}`, categoryId });
  const ids: number[] = [];
  for (const entry of entries) {
    ids.push(
      await insertOffer({
        productId: product.id,
        feedId: await feed(),
        priceCents: entry.priceCents,
        title: entry.title,
        description: entry.description ?? null,
      }),
    );
  }
  return { id: product.id, ids };
}

describe('the lowest-id listed offer with text supplies the text (AC 3)', () => {
  it('the dearer offer stored first wins over a cheaper one stored later', async () => {
    await productWith('caro-primero', 'Guardado', [
      { title: 'Titulo primero', description: 'Descripcion primera', priceCents: 2000 },
      { title: 'Titulo segundo', description: 'Descripcion segunda', priceCents: 1000 },
    ]);
    const page = await getPublicProductBySlug('caro-primero');
    expect(page).toMatchObject({ title: 'Titulo primero', description: 'Descripcion primera' });
    // The offers are still listed cheapest first: the text rule does not reorder them.
    expect(page?.offers.map((offer) => offer.priceCents)).toEqual([1000, 2000]);
  });

  it('the cheaper offer stored first wins over a dearer one stored later', async () => {
    await productWith('barato-primero', 'Guardado', [
      { title: 'Titulo primero', description: 'Descripcion primera', priceCents: 1000 },
      { title: 'Titulo segundo', description: 'Descripcion segunda', priceCents: 2000 },
    ]);
    expect(await getPublicProductBySlug('barato-primero')).toMatchObject({ title: 'Titulo primero', description: 'Descripcion primera' });
  });

  it('gives the same answer on a repeat read', async () => {
    await productWith('repetido', 'Guardado', [
      { title: 'Titulo tercero', priceCents: 3000 },
      { title: 'Titulo primero', priceCents: 1000 },
      { title: 'Titulo segundo', priceCents: 2000 },
    ]);
    const reads = [];
    for (let i = 0; i < 3; i += 1) reads.push((await getPublicProductBySlug('repetido'))?.title);
    expect(reads).toEqual(['Titulo tercero', 'Titulo tercero', 'Titulo tercero']);
  });

  it('a creating offer that is listed shows exactly the product\'s stored text (AC 1)', async () => {
    const product = await insertProduct({ slug: 'creadora', title: 'Texto de la creadora', description: 'Descripcion de la creadora' });
    // insertOffer copies the product's text, as the import does for the creating offer.
    await insertOffer({ productId: product.id, feedId: await feed() });
    await insertOffer({ productId: product.id, feedId: await feed(), title: 'Otro texto', description: 'Otra descripcion' });
    expect(await getPublicProductBySlug('creadora')).toMatchObject({ title: 'Texto de la creadora', description: 'Descripcion de la creadora' });
  });
});

describe('an offer with no stored text is never the text offer (AC 4)', () => {
  it('a listed offer stored first with no text is skipped for the next one that has it', async () => {
    await productWith('sin-texto-primero', 'Guardado', [
      { title: null, priceCents: 1000 },
      { title: 'Titulo con texto', description: 'Descripcion con texto', priceCents: 2000 },
    ]);
    expect(await getPublicProductBySlug('sin-texto-primero')).toMatchObject({ title: 'Titulo con texto', description: 'Descripcion con texto' });
  });
});

describe('title and description come from the same offer (AC 5)', () => {
  it('a text offer with no description shows none, never another offer\'s or the product\'s own', async () => {
    await productWith('sin-descripcion', 'Guardado', [
      { title: 'Titulo sin descripcion', description: null, priceCents: 1000 },
      { title: 'Titulo con descripcion', description: 'Descripcion ajena', priceCents: 2000 },
    ]);
    expect(await getPublicProductBySlug('sin-descripcion')).toMatchObject({ title: 'Titulo sin descripcion', description: null });
  });

  it('a blank stored description is absent too', async () => {
    await productWith('descripcion-blanca', 'Guardado', [{ title: 'Titulo', description: '   ', priceCents: 1000 }]);
    expect(await getPublicProductBySlug('descripcion-blanca')).toMatchObject({ title: 'Titulo', description: null });
  });
});

describe('the category name sort orders by the shown title (AC 12)', () => {
  it('orders by the text offer\'s title, not the stored one, and the cards show it', async () => {
    const category = await insertCategory({ slug: 'orden-nombre' });
    // Stored titles say Z then A; the shown titles say the opposite.
    await productWith('x-guardado-zeta', 'Zeta guardado', [{ title: 'Alfa mostrado', priceCents: 1000 }], category.id);
    await productWith('y-guardado-alfa', 'Alfa guardado', [{ title: 'Zeta mostrado', priceCents: 2000 }], category.id);

    const page = await getPublicCategoryPage('orden-nombre', 1, null, 'name');
    expect(page?.products.map((card) => [card.slug, card.title])).toEqual([
      ['x-guardado-zeta', 'Alfa mostrado'],
      ['y-guardado-alfa', 'Zeta mostrado'],
    ]);
  });

  it('a card shows the lowest-id text offer\'s title, not the cheapest offer\'s', async () => {
    const category = await insertCategory({ slug: 'orden-precio' });
    await productWith('tarjeta', 'Guardado', [
      { title: 'Titulo primero', priceCents: 2000 },
      { title: 'Titulo barato', priceCents: 1000 },
    ], category.id);
    const page = await getPublicCategoryPage('orden-precio', 1, null, 'price-asc');
    expect(page?.products.map((card) => [card.title, card.lowestPriceCents, card.offerCount])).toEqual([['Titulo primero', 1000, 2]]);
  });
});

describe('a collected product takes the text of its own collected offers, flag on (AC 19)', () => {
  it('shows its collected offer\'s title and no description; the flag decides only whether it is shown', async () => {
    const { feedId } = await insertCollectedFeed();
    const marked = await insertProduct({ slug: 'marcado', title: 'Guardado', description: 'Descripcion guardada', isCollected: true });
    await insertOffer({ productId: marked.id, feedId, title: 'Titulo recopilado', description: null });

    stubLocalFlag('on');
    expect(await getPublicProductBySlug('marcado')).toMatchObject({ title: 'Titulo recopilado', description: null });
    stubLocalFlag('off');
    expect(await getPublicProductBySlug('marcado')).toBeNull();
  });
});
