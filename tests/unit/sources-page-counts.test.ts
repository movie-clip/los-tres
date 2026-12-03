import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminFeed, AdminShop } from '@/server/admin/sources';

import { propValues } from '../support/element-props';
import { sourceRowOf } from '../support/source-rows';

// US-2.6 (T-2.6.3b), ACs 1 to 5, 28 (the shop line's prefix) and 29: the lines `/admin/tiendas` draws from the
// two counts, rendered from the real page module with a real translator and the reader replaced by a holder, so
// the states a database would need a thousand rows for (1.000 or more) are reached without one. The lines are
// the exact ones of 03-ux § States. The reader's own numbers are tests/integration/admin-sources-counts.test.ts;
// the notes beside the counts are admin-source-pages.test.ts.

const holder = vi.hoisted(() => ({ shops: [] as unknown[], failure: null as Error | null }));

vi.mock('@/server/admin/sources', () => ({
  listSourcesForAdmin: async () => {
    if (holder.failure) throw holder.failure;
    return holder.shops;
  },
  listNetworksForAdmin: async () => [],
}));
vi.mock('@/server/auth/guard', () => ({ requireAdminPage: async () => ({}) }));
vi.mock('@/app/admin/(shell)/tiendas/actions', () => ({
  setShopApprovalAction: vi.fn(),
  setFeedApprovalAction: vi.fn(),
  deleteFeedAction: vi.fn(),
}));
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
  };
});

beforeEach(() => {
  holder.shops = [];
  holder.failure = null;
});

let serial = 0;
function feed(o: Partial<AdminFeed> = {}): AdminFeed {
  serial += 1;
  return {
    id: serial,
    approved: true,
    demo: false,
    source: 'catalogue_file',
    networkId: null,
    networkName: null,
    offerCount: 0,
    onSiteOfferCount: 0,
    offerRowCount: 0,
    host: null,
    fileName: `archivo-${serial}.csv`,
    ...o,
  };
}

function shop(o: Partial<AdminShop> = {}): AdminShop {
  serial += 1;
  return {
    id: serial,
    name: `Tienda de prueba ${serial}`,
    slug: `tienda-de-prueba-${serial}`,
    approved: true,
    demo: false,
    offerCount: 0,
    onSiteOfferCount: 0,
    feeds: [],
    ...o,
  };
}

/** A shop whose counts are the sums of the feeds given, as the reader makes them. */
function shopOf(feeds: AdminFeed[], o: Partial<AdminShop> = {}): AdminShop {
  return shop({
    offerCount: feeds.reduce((sum, row) => sum + row.offerCount, 0),
    onSiteOfferCount: feeds.reduce((sum, row) => sum + row.onSiteOfferCount, 0),
    feeds,
    ...o,
  });
}

async function renderPage(shops: AdminShop[]): Promise<string> {
  holder.shops = shops;
  const { default: Page } = await import('@/app/admin/(shell)/tiendas/page');
  return renderToStaticMarkup((await Page({ searchParams: Promise.resolve({}) })) as never);
}

const metaOf = (page: string, kind: 'shop' | 'feed', id: number): string => sourceRowOf(page, kind, id).meta;

describe('the shop line and the feed line carry both counts, each with its words (AC 1, 3, 5)', () => {
  it('a shop with several feeds: feeds, offers, then the offers on the site now', async () => {
    const a = feed({ offerCount: 5, onSiteOfferCount: 3 });
    const b = feed({ offerCount: 3, onSiteOfferCount: 1 });
    const group = shopOf([a, b]);
    const page = await renderPage([group]);

    expect(metaOf(page, 'shop', group.id)).toBe('2 feeds · 8 ofertas · 4 en el sitio ahora');
    expect(metaOf(page, 'feed', a.id)).toBe('Archivo de catálogo · 5 ofertas · 3 en el sitio ahora');
    expect(metaOf(page, 'feed', b.id)).toBe('Archivo de catálogo · 3 ofertas · 1 en el sitio ahora');
  });

  it('exactly one offer on both: "oferta" in the singular, and the second count never has a plural of its own', async () => {
    const only = feed({ offerCount: 1, onSiteOfferCount: 1 });
    const group = shopOf([only]);
    const page = await renderPage([group]);

    expect(metaOf(page, 'shop', group.id)).toBe('1 feed · 1 oferta · 1 en el sitio ahora');
    expect(metaOf(page, 'feed', only.id)).toBe('Archivo de catálogo · 1 oferta · 1 en el sitio ahora');
  });

  it('zero is written, never blank, a dash or left out: a new shop and a feed with nothing imported', async () => {
    const bare = feed();
    const withFeed = shopOf([bare]);
    const none = shop();
    const page = await renderPage([withFeed, none]);

    expect(metaOf(page, 'shop', none.id)).toBe('Sin feeds · 0 ofertas · 0 en el sitio ahora');
    expect(metaOf(page, 'feed', bare.id)).toBe('Archivo de catálogo · 0 ofertas · 0 en el sitio ahora');
    expect(metaOf(page, 'shop', withFeed.id)).toBe('1 feed · 0 ofertas · 0 en el sitio ahora');
    expect(page).toContain('data-testid="shop-no-feeds"');
  });

  it('a second count of 0 beside a first count above 0 reads as a fact, with no word of its own for the cause', async () => {
    const waiting = feed({ offerCount: 8, onSiteOfferCount: 0 });
    const group = shopOf([waiting], { approved: false });
    const page = await renderPage([group]);

    expect(metaOf(page, 'feed', waiting.id)).toBe('Archivo de catálogo · 8 ofertas · 0 en el sitio ahora');
    expect(metaOf(page, 'shop', group.id)).toBe('1 feed · 8 ofertas · 0 en el sitio ahora');
  });

  it.each([
    ['affiliate network', { source: 'affiliate_network', networkId: 1, networkName: 'Awin', fileName: null } as const, 'Red: Awin'],
    ['shop upload', { source: 'shop_upload', fileName: null } as const, 'Subido por la tienda'],
    ['collected file', { source: 'collected_file' } as const, 'Archivo recopilado (solo local)'],
  ])('a %s feed keeps its source label first and both counts after it', async (_label, source, label) => {
    const row = feed({ ...source, offerCount: 40, onSiteOfferCount: 0 });
    const page = await renderPage([shopOf([row])]);
    expect(metaOf(page, 'feed', row.id)).toBe(`${label} · 40 ofertas · 0 en el sitio ahora`);
  });

  it('a feed with no source label reads the two counts alone', async () => {
    const row = feed({ source: 'affiliate_network', networkId: null, networkName: null, fileName: null, offerCount: 2, onSiteOfferCount: 2 });
    const page = await renderPage([shopOf([row])]);
    expect(metaOf(page, 'feed', row.id)).toBe('2 ofertas · 2 en el sitio ahora');
  });

  it('the labels are words in the page text, not an attribute only (AC 5)', async () => {
    const row = feed({ offerCount: 4, onSiteOfferCount: 2 });
    const page = await renderPage([shopOf([row])]);
    expect(page).toContain('>Archivo de catálogo · 4 ofertas · 2 en el sitio ahora</span>');
    for (const attribute of ['title', 'aria-label', 'alt']) {
      expect(page, attribute).not.toMatch(new RegExp(`${attribute}="[^"]*en el sitio ahora`));
    }
  });
});

describe('a count of 1.000 or more carries its thousands separator, on both counts (AC 4)', () => {
  it('writes 1.234 and 1.000, never 1234 or 1000', async () => {
    const big = feed({ offerCount: 1234, onSiteOfferCount: 1000 });
    const group = shopOf([big, feed(), feed()]);
    const page = await renderPage([group]);

    expect(metaOf(page, 'shop', group.id)).toBe('3 feeds · 1.234 ofertas · 1.000 en el sitio ahora');
    expect(metaOf(page, 'feed', big.id)).toBe('Archivo de catálogo · 1.234 ofertas · 1.000 en el sitio ahora');
    expect(page).not.toMatch(/(^|\D)1234(\D|$)/);
    expect(page).not.toMatch(/(^|\D)1000(\D|$)/);
  });

  it('the longest line, with millions on both counts, is whole and separated', async () => {
    const huge = feed({ source: 'collected_file', offerCount: 1_234_567, onSiteOfferCount: 1_234_567 });
    const page = await renderPage([shopOf([huge])]);
    expect(metaOf(page, 'feed', huge.id)).toBe('Archivo recopilado (solo local) · 1.234.567 ofertas · 1.234.567 en el sitio ahora');
  });

  it('999 stays without a separator', async () => {
    const edge = feed({ offerCount: 999, onSiteOfferCount: 999 });
    const page = await renderPage([shopOf([edge])]);
    expect(metaOf(page, 'feed', edge.id)).toBe('Archivo de catálogo · 999 ofertas · 999 en el sitio ahora');
  });
});

describe('the shop line keeps "N feeds · N ofertas" first and contiguous (AC 28)', () => {
  it.each([
    ['no feed', shopOf([])],
    ['one feed', shopOf([feed({ offerCount: 1, onSiteOfferCount: 1 })])],
    ['many feeds and offers', shopOf([feed({ offerCount: 1500, onSiteOfferCount: 2 }), feed({ offerCount: 7, onSiteOfferCount: 7 })])],
  ])('%s: the unanchored pattern of the e2e smoke still matches', async (_label, group) => {
    const page = await renderPage([group]);
    // The pattern of tests/e2e/admin-smoke.spec.ts: a count of feeds, " · ", a count of offers.
    expect(metaOf(page, 'shop', group.id)).toMatch(/(Sin feeds|\d+ feeds?) · [\d.]+ ofertas?/);
    // The second count follows, last on the line.
    expect(metaOf(page, 'shop', group.id)).toMatch(/ · [\d.]+ ofertas? · [\d.]+ en el sitio ahora$/);
  });
});

describe('a read that fails is the existing error screen, never a count (AC 29)', () => {
  it('rejects with the reader\'s own error and renders no partial counts, no zero', async () => {
    holder.failure = Object.assign(new Error('sources: failed'), { code: '57P01' });
    holder.shops = [shopOf([feed({ offerCount: 3, onSiteOfferCount: 3 })])];
    const { default: Page } = await import('@/app/admin/(shell)/tiendas/page');

    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toBe(holder.failure);
  });
});

// US-3.9 (T3.9.3), ACs 23 and 24, 8 and 11: the confirmation count of a feed delete. The page builds it from
// `offerRowCount`, every offer row including those an import removed, and never from `offerCount`, which is
// what the list's meta line says; the reader is replaced so a feed of 3 rows with 1 removed (list 2, delete 3)
// and a count of 1.000 or more need no database. The factory above defaults `offerRowCount` to 0, so each case
// sets both counts itself.
type Deletion =
  | { kind: 'note'; note: string }
  | { kind: 'control'; label: string; ariaLabel: string; confirmTitle: string; confirmBody: string };

async function deletionOf(shops: AdminShop[], feedId: number): Promise<Deletion> {
  holder.shops = shops;
  const { default: Page } = await import('@/app/admin/(shell)/tiendas/page');
  const element = await Page({ searchParams: Promise.resolve({}) });
  const views = propValues(element, 'shops')[0] as { feeds: { id: number; deletion: Deletion }[] }[];
  const found = views.flatMap((view) => view.feeds).find((view) => view.id === feedId);
  if (!found) throw new Error(`no view for feed ${feedId}`);
  return found.deletion;
}

const control = (view: Deletion) => {
  if (view.kind !== 'control') throw new Error('expected the delete control, got a note');
  return view;
};

describe('the confirmation counts every offer row, not the list count (AC 23, 24)', () => {
  it('a feed of 3 offer rows with 1 removed: the meta line says 2 and the confirmation says 3', async () => {
    const row = feed({ approved: false, source: 'affiliate_network', networkId: 1, networkName: 'Awin', fileName: null, host: 'tienda.example', offerCount: 2, onSiteOfferCount: 2, offerRowCount: 3 });
    const group = shopOf([row]);

    const page = await renderPage([group]);
    const view = control(await deletionOf([group], row.id));

    expect(metaOf(page, 'feed', row.id)).toBe('Red: Awin · 2 ofertas · 2 en el sitio ahora');
    expect(view.confirmBody).toContain('Dominio: tienda.example · Tiene 3 ofertas, contando las que el feed ya no trae.');
    expect(view.confirmBody).not.toMatch(/(^|\D)2 ofertas/);
    expect(view.confirmTitle).toBe(`¿Eliminar el feed ${row.id} de ${group.name}?`);
    expect(view.ariaLabel).toBe(`Eliminar feed ${row.id} de ${group.name}`);
    expect(view.label).toBe('Eliminar feed');
  });

  it('a feed with every row removed has a list count of 0 and a confirmation that still counts them', async () => {
    const row = feed({ approved: false, offerCount: 0, onSiteOfferCount: 0, offerRowCount: 5 });
    const view = control(await deletionOf([shopOf([row])], row.id));
    expect(view.confirmBody).toContain('Tiene 5 ofertas, contando las que el feed ya no trae.');
  });

  it.each([
    [0, 'No tiene ofertas.'],
    [1, 'Tiene 1 oferta, contando las que el feed ya no trae.'],
    [999, 'Tiene 999 ofertas, contando'],
    [1000, 'Tiene 1.000 ofertas, contando'],
    [1234, 'Tiene 1.234 ofertas, contando'],
  ])('%i offer rows read "%s"', async (rows, sentence) => {
    const row = feed({ approved: false, offerCount: rows, onSiteOfferCount: 0, offerRowCount: rows });
    const view = control(await deletionOf([shopOf([row])], row.id));
    expect(view.confirmBody).toContain(sentence);
    expect(view.confirmBody).not.toMatch(/(^|\D)(1000|1234)(\D|$)/);
    if (rows === 0) expect(view.confirmBody).not.toMatch(/(^|\D)0 ofertas/);
  });

  it('a file feed names its file and says the file stays; an address feed names its host and never a file', async () => {
    const file = feed({ approved: false, source: 'catalogue_file', fileName: 'catalogo-uno.csv', offerRowCount: 2 });
    const collected = feed({ approved: false, source: 'collected_file', fileName: 'recopilado.csv', offerRowCount: 2 });
    const address = feed({ approved: false, source: 'affiliate_network', networkId: 1, networkName: 'Awin', fileName: null, host: 'tienda.example', offerRowCount: 2 });
    const group = shopOf([file, collected, address]);

    const files = [control(await deletionOf([group], file.id)), control(await deletionOf([group], collected.id))];
    const host = control(await deletionOf([group], address.id));

    expect(files[0].confirmBody).toContain('Archivo: catalogo-uno.csv · ');
    expect(files[1].confirmBody).toContain('Archivo: recopilado.csv · ');
    for (const view of files) expect(view.confirmBody).toContain('el archivo no se borra');
    expect(host.confirmBody).toContain('Dominio: tienda.example · ');
    expect(host.confirmBody).not.toMatch(/archivo/i);
  });

  it('with no host and no readable file name the source line says "no disponible" and the delete stays allowed', async () => {
    const upload = feed({ approved: false, source: 'shop_upload', fileName: null, host: null, offerRowCount: 1 });
    const badFile = feed({ approved: false, source: 'catalogue_file', fileName: null, host: null, offerRowCount: 1 });
    const group = shopOf([upload, badFile]);

    expect(control(await deletionOf([group], upload.id)).confirmBody).toContain('Dominio: no disponible · ');
    expect(control(await deletionOf([group], badFile.id)).confirmBody).toContain('Archivo: no disponible · ');
  });
});

describe('the page decides the delete control or its note from the stored flags alone (AC 8, 11)', () => {
  it.each([
    [{ approved: false, demo: false }, 'control'],
    [{ approved: true, demo: false }, 'disable-first'],
    [{ approved: false, demo: true }, 'demo'],
    [{ approved: true, demo: true }, 'demo'],
  ] as const)('%j: %s', async (flags, expected) => {
    const row = feed({ ...flags, source: 'affiliate_network', networkId: 1, networkName: 'Awin', fileName: null, host: 'tienda.example', offerRowCount: 1 });
    const view = await deletionOf([shopOf([row])], row.id);
    if (expected === 'control') expect(view.kind).toBe('control');
    else expect(view).toEqual({ kind: 'note', note: expected === 'demo' ? 'Un feed de demostración no se puede eliminar.' : 'Para eliminar este feed, desactívalo primero.' });
  });

  it('the shop being approved or not does not change it, and every source kind follows the one rule', async () => {
    const kinds = ['affiliate_network', 'shop_upload', 'catalogue_file', 'collected_file'] as const;
    for (const shopApproved of [true, false]) {
      const rows = kinds.map((source) => feed({ approved: false, source, networkId: source === 'affiliate_network' ? 1 : null, networkName: null, host: null, offerRowCount: 1 }));
      const group = shopOf(rows, { approved: shopApproved });
      for (const row of rows) expect((await deletionOf([group], row.id)).kind, `${row.source} ${shopApproved}`).toBe('control');
    }
  });
});
