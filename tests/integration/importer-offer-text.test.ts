import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { feeds, offers } from '@/db/schema';
import { formatImportReport, importExitCode } from '@/server/importer';

import { allOffers, allProducts, insertOffer, insertProduct } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { aFeedOf, importText } from '../support/matching';
import { stubNetworkOff } from '../support/network-off';

// S7.7 (US-7.7, T7.7.1), test target 3: every offer stores the title and description of its own
// feed row, written once on insert and filled once, together, for a stored offer with no text; a
// later changed cell is ignored (D-10). No eligibility gate and no output change (D-23). The
// product row is never written by any of it (AC 25). Every shop, feed and product is invented.

beforeEach(async () => {
  await resetDatabase();
  stubNetworkOff();
});
afterEach(() => {
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await closeDb();
});

const HEADER = 'id,title,brand,part_number,price,currency,url,description';
const csv = (...rows: string[]) => [HEADER, ...rows, ''].join('\n');
/** One row of the shared key (Marca Texto, PN 700), so rows of two feeds converge on one product. */
const row = (id: string, title: string, description: string, price = '10.00') =>
  `${id},${title},Marca Texto,PN 700,${price},EUR,https://tienda-${id}.example/p/${id},${description}`;

/** The stored text of each offer, keyed by external id. */
async function offerText(): Promise<Record<string, { title: string | null; description: string | null }>> {
  const text: Record<string, { title: string | null; description: string | null }> = {};
  for (const offer of await allOffers()) {
    text[offer.externalId] = { title: offer.title, description: offer.description };
  }
  return text;
}

describe('a new offer stores its own row text (AC 21)', () => {
  it('the creating offer carries the product text, and a joining offer its own row text', async () => {
    const a = await aFeedOf('Tienda Alfa');
    const b = await aFeedOf('Tienda Beta');
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo de Alfa', 'Descripcion de Alfa')) }, { feedId: a.feedId });
    await importText({ [b.feedId]: csv(row('b-1', 'Titulo de Beta', 'Descripcion de Beta')) }, { feedId: b.feedId });

    const [product] = await allProducts();
    expect(await allProducts()).toHaveLength(1);
    expect(await offerText()).toEqual({
      'a-1': { title: 'Titulo de Alfa', description: 'Descripcion de Alfa' },
      'b-1': { title: 'Titulo de Beta', description: 'Descripcion de Beta' },
    });
    expect([product.title, product.description]).toEqual(['Titulo de Alfa', 'Descripcion de Alfa']);
  });

  it('a row with no description stores its title and no description', async () => {
    const a = await aFeedOf();
    await importText({ [a.feedId]: csv(row('a-1', 'Solo titulo', '')) });

    expect(await offerText()).toEqual({ 'a-1': { title: 'Solo titulo', description: null } });
  });
});

describe('a stored offer with no text is filled once by the next import (AC 22)', () => {
  it('takes the title and the description of its own row, together', async () => {
    const a = await aFeedOf();
    const product = await insertProduct({ slug: 'guardado-antes', title: 'Texto del producto' });
    await insertOffer({ productId: product.id, feedId: a.feedId, externalId: 'a-1', title: null });
    expect(await offerText()).toEqual({ 'a-1': { title: null, description: null } });

    const report = await importText({ [a.feedId]: csv(row('a-1', 'Titulo de su fila', 'Descripcion de su fila')) });

    expect(report.feeds[0]).toMatchObject({ offersUpdated: 1, offersCreated: 0, productsCreated: 0 });
    expect(await offerText()).toEqual({ 'a-1': { title: 'Titulo de su fila', description: 'Descripcion de su fila' } });
  });
});

describe('once stored, an offer text is never changed or cleared (AC 23)', () => {
  it.each([
    ['a different title and description', row('a-1', 'Titulo nuevo', 'Descripcion nueva')],
    ['a blank description cell', row('a-1', 'Titulo nuevo', '')],
    ['a blank title cell (the row is rejected)', row('a-1', '', 'Descripcion nueva')],
  ])('a later file with %s changes nothing in it', async (_label, later) => {
    const a = await aFeedOf();
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo primero', 'Descripcion primera')) });

    await importText({ [a.feedId]: csv(later) });

    expect(await offerText()).toEqual({ 'a-1': { title: 'Titulo primero', description: 'Descripcion primera' } });
  });

  it('a stored title with no description stays without one when a later row has a description', async () => {
    const a = await aFeedOf();
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo primero', '')) });

    await importText({ [a.feedId]: csv(row('a-1', 'Titulo primero', 'Descripcion tardia')) });

    expect(await offerText()).toEqual({ 'a-1': { title: 'Titulo primero', description: null } });
  });
});

describe('an offer stores its text whether or not it is eligible (AC 24, D-23)', () => {
  it('an offer of an unapproved shop stores it', async () => {
    const a = await aFeedOf(undefined, { shopApproved: false });
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo tienda pendiente', 'Descripcion')) });

    expect(await offerText()).toEqual({ 'a-1': { title: 'Titulo tienda pendiente', description: 'Descripcion' } });
  });

  it('an offer of a feed unapproved after its import keeps it (the importer never reads an unapproved feed)', async () => {
    const a = await aFeedOf();
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo feed retirado', 'Descripcion')) });
    await getDb().update(feeds).set({ isApproved: false }).where(eq(feeds.id, a.feedId));

    const report = await importText({ [a.feedId]: csv(row('a-1', 'Otro titulo', 'Otra')) }, { feedId: a.feedId });

    expect(report.feeds[0].outcome).toBe('skipped');
    expect(await offerText()).toEqual({ 'a-1': { title: 'Titulo feed retirado', description: 'Descripcion' } });
  });

  it.each([
    ['hidden', { isHidden: true }],
    ['in review', { inReview: true }],
  ])('a %s stored offer with no text is filled, and keeps its state', async (_label, state) => {
    const a = await aFeedOf();
    const product = await insertProduct({ slug: 'con-estado' });
    await insertOffer({ productId: product.id, feedId: a.feedId, externalId: 'a-1', title: null, ...state });

    await importText({ [a.feedId]: csv(row('a-1', 'Titulo con estado', 'Descripcion con estado')) });

    const [offer] = await allOffers();
    expect(offer).toMatchObject({ title: 'Titulo con estado', description: 'Descripcion con estado', ...state });
  });

  it('a collected offer that joins an unmarked product stores its own text, and the product is unchanged', async () => {
    const a = await aFeedOf();
    const c = await aFeedOf(undefined, { sourceType: 'collected_file' });
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo a mano', 'Descripcion a mano')) }, { feedId: a.feedId });
    const before = await allProducts();

    await importText({ [c.feedId]: csv(row('c-1', 'Titulo recopilado', '')) }, { feedId: c.feedId });

    expect(await allProducts()).toEqual(before);
    expect(await offerText()).toEqual({
      'a-1': { title: 'Titulo a mano', description: 'Descripcion a mano' },
      'c-1': { title: 'Titulo recopilado', description: null },
    });
  });
});

describe('no product row is written by a join, a fill or a repeat import (AC 25)', () => {
  it('every product column is identical before and after', async () => {
    const a = await aFeedOf();
    const b = await aFeedOf();
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo de Alfa', 'Descripcion de Alfa')) }, { feedId: a.feedId });
    // A stored offer of B with no text, on the same product, as one stored before this story.
    const [product] = await allProducts();
    await insertOffer({ productId: product.id, feedId: b.feedId, externalId: 'b-0', title: null });
    const before = await allProducts();

    // A join (b-1), a fill (b-0), then a repeat of both feeds.
    const bFile = csv(row('b-0', 'Titulo de Beta cero', 'Otra'), row('b-1', 'Titulo de Beta', 'Otra mas'));
    await importText({ [b.feedId]: bFile }, { feedId: b.feedId });
    await importText({ [a.feedId]: csv(row('a-1', 'Titulo cambiado', 'Cambiada')), [b.feedId]: bFile });

    expect(await allProducts()).toEqual(before);
    expect(await offerText()).toEqual({
      'a-1': { title: 'Titulo de Alfa', description: 'Descripcion de Alfa' },
      'b-0': { title: 'Titulo de Beta cero', description: 'Otra' },
      'b-1': { title: 'Titulo de Beta', description: 'Otra mas' },
    });
  });
});

describe('the import output and exit code do not change (AC 26, D-23)', () => {
  it('an import that fills offer text prints what a repeat import prints, and exits 0', async () => {
    const a = await aFeedOf();
    const product = await insertProduct({ slug: 'salida-igual' });
    await insertOffer({ productId: product.id, feedId: a.feedId, externalId: 'a-1', title: null });
    const file = csv(row('a-1', 'Titulo', 'Descripcion'));

    const filling = await importText({ [a.feedId]: file });
    const [filled] = await getDb().select({ title: offers.title }).from(offers);
    const repeat = await importText({ [a.feedId]: file });

    expect(filled.title).toBe('Titulo');
    expect(formatImportReport(filling)).toBe(formatImportReport(repeat));
    expect(filling.feeds[0]).toEqual(repeat.feeds[0]);
    expect(importExitCode(filling)).toBe(0);
  });
});
