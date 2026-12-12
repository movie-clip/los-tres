import { expect, test } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { adminTest } from '../support/admin-e2e';
import { psql } from '../support/e2e-stack';
import { expectNoSetCookie, stripScripts, withoutShopsNoteText } from '../support/page-checks';

// US-3.1 against the e2e stack, J9 of 0006 rule 12: the admin registers a network, a shop and a feed through the
// forms, approves them, disables them again and deletes the feed (US-3.1 ACs 37 to 43, US-3.9). The pages, the
// refusals and the writers are integration tests (admin-source-pages.test.ts, admin-source-actions.test.ts,
// admin-source-writers.test.ts, admin-feed-delete-action.test.ts, admin-feed-delete-writer.test.ts).
//
// This spec writes to the e2e database, so it is bounded and runs in the `serial` project. The one feed and the
// one shop it approves are disabled again by the journey itself and, as a safety net, by `releaseRows()` before
// and after the run, so an approved e2e feed with an https address never reaches an `import-feeds`. The journey
// ends by deleting its own feed (S3.9: a feed with no offers, not approved, through the confirmation), which
// leaves nothing of it for `releaseRows()` to find; the shop stays, with no feed. It signs in as the e2e admin
// the global setup created.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const copy = messages.Admin.Sources;
const form = messages.Admin.Form;
// The messages with plurals are built by the translator, as the component builds them (`icuPlural` cannot read them).
const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Admin.Sources' });

/** Un-approves everything this spec may have approved. */
function releaseRows(): void {
  psql("update feeds set is_approved = false where shop_id in (select id from shops where slug like 'e2e-tienda-%')");
  psql("update shops set is_approved = false where slug like 'e2e-tienda-%'");
}

test.beforeAll(() => {
  releaseRows();
});
test.afterAll(() => {
  releaseRows();
});

const SOURCES = '/admin/tiendas';

/**
 * The product page as the journey compares it: the server HTML without its scripts and without the text of the
 * shops note, whose age ("hace N min") follows the wall clock. Nothing else is left out (CR-5).
 */
const productPage = (html: string): string => withoutShopsNoteText(stripScripts(html));

// #339 (0006 rule 12): journey J9, an admin registers a network, a shop and an https feed through the forms and
// approves them, and nothing of it reaches the public site. It signs in once per worker (`adminTest`), uses rows
// of its own (a fresh e2e database has none, and `releaseRows()` above finds them by the slug pattern of their shop), and
// ends with the feed and the shop disabled again, so nothing is left approved for the next `import-feeds`, and
// the feed deleted through its confirmation, with the public pages still as they were (S3.9).
adminTest.describe('registering and approving a feed journey (#339)', () => {
  const JOURNEY = {
    network: { name: 'Red e2e viaje', slug: 'e2e-red-viaje' },
    shop: { name: 'Tienda e2e viaje', slug: 'e2e-tienda-viaje' },
    host: 'e2e-feeds-viaje.example',
    url: 'https://e2e-feeds-viaje.example/privado/KEY-E2E-VIAJE/viaje-datos.csv?token=TOKEN-E2E-VIAJE',
  };

  adminTest('J9: network, shop and feed through the forms; both approved and disabled again; the feed deleted; the public site unchanged', async ({
    page,
    publicRequest: request,
  }) => {
    const sitemapBefore = await (await request.get('/sitemap.xml')).text();
    const productBefore = productPage(await (await request.get('/producto/demo-filtro-de-aceite-oc-1234')).text());

    // The network, from the toolbar.
    await page.goto(SOURCES);
    await page.getByRole('link', { name: copy.addNetwork, exact: true }).click();
    await page.getByLabel(form.nameLabel, { exact: true }).fill(JOURNEY.network.name);
    await page.getByLabel(form.slugLabel, { exact: true }).fill(JOURNEY.network.slug);
    await page.getByRole('button', { name: form.Network.submitNew, exact: true }).click();
    await expect(page.getByText(copy.noticeNetworkCreated, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: JOURNEY.network.name, exact: true })).toBeVisible();

    // The shop: it starts not approved and with no feed.
    await page.getByRole('link', { name: copy.addShop, exact: true }).click();
    await page.getByLabel(form.nameLabel, { exact: true }).fill(JOURNEY.shop.name);
    await page.getByLabel(form.slugLabel, { exact: true }).fill(JOURNEY.shop.slug);
    await page.getByRole('button', { name: form.Shop.submitNew, exact: true }).click();
    await expect(page.getByText(copy.noticeShopCreated, { exact: true })).toBeVisible();
    const shop = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { level: 2, name: JOURNEY.shop.name, exact: true }),
    });
    await expect(shop.getByText(copy.shopNotApproved, { exact: true })).toBeVisible();
    await expect(shop.getByText(copy.shopNoFeeds, { exact: true })).toBeVisible();

    // The feed, from the shop's own link: it starts not approved, and the page shows the host and nothing else of the address.
    await shop.getByRole('link', { name: copy.addFeedName.replace('{shop}', JOURNEY.shop.name), exact: true }).click();
    await page.getByLabel(form.Feed.networkLabel, { exact: true }).selectOption({ label: JOURNEY.network.name });
    await page.getByLabel(form.Feed.urlLabelNew, { exact: true }).fill(JOURNEY.url);
    await page.getByRole('button', { name: form.Feed.submitNew, exact: true }).click();
    await expect(page.getByText(copy.noticeFeedCreated, { exact: true })).toBeVisible();
    const feedHeading = shop.getByRole('heading', { level: 3 });
    const feedId = /\d+/.exec(await feedHeading.innerText())?.[0] ?? '';
    expect(feedId).not.toBe('');
    await expect(shop.getByText(copy.feedNotApproved, { exact: true })).toBeVisible();
    await expect(shop).toContainText(JOURNEY.host);
    // A fresh load of the list: what Next sent for the form page is not part of it.
    await page.goto(SOURCES);
    const content = await page.content();
    for (const secret of ['KEY-E2E-VIAJE', 'TOKEN-E2E-VIAJE', '/privado/', 'viaje-datos.csv']) expect(content, secret).not.toContain(secret);

    // Two separate approvals, each one a press that says what it saved.
    await shop.getByRole('button', { name: copy.shopApproveName.replace('{shop}', JOURNEY.shop.name), exact: true }).click();
    await expect(shop.getByText(copy.doneShopApproved, { exact: true })).toBeVisible();
    await shop
      .getByRole('button', {
        name: copy.feedApproveName.replace('{id}', feedId).replace('{shop}', JOURNEY.shop.name),
        exact: true,
      })
      .click();
    await expect(shop.getByText(copy.doneFeedApproved, { exact: true })).toBeVisible();
    await expect(shop.getByText(copy.feedApproved, { exact: true })).toBeVisible();

    // Approving publishes nothing by itself: no import has run, so the public pages are as they were.
    const sitemap = await request.get('/sitemap.xml');
    expectNoSetCookie(sitemap);
    expect(await sitemap.text()).toBe(sitemapBefore);
    expect(productPage(await (await request.get('/producto/demo-filtro-de-aceite-oc-1234')).text())).toBe(productBefore);
    expect(await (await request.get(`/buscar?q=${JOURNEY.shop.slug}`)).text()).not.toContain(JOURNEY.shop.name);

    // Disable the shop, then the feed, each behind its confirmation: nothing stays approved. The shop goes first on
    // purpose (#384): its stored result ends the "Feed aprobado" line its feed row still shows, in the same update
    // that shows the shop's own line, and the feed row says what is true now through its own pause note. This is the
    // only proof on the real action and the real revalidation; the rule itself is unit/source-row-feedback.test.ts.
    await shop.getByRole('button', { name: copy.shopDisableName.replace('{shop}', JOURNEY.shop.name), exact: true }).click();
    await shop.getByRole('button', { name: copy.confirmShopYes, exact: true }).click();
    await expect(shop.getByText(copy.doneShopDisabled, { exact: true })).toBeVisible();
    await expect(shop.getByText(copy.doneFeedApproved, { exact: true })).toHaveCount(0);
    await expect(shop.getByText(copy.feedNotePaused, { exact: true })).toBeVisible();
    await shop
      .getByRole('button', {
        name: copy.feedDisableName.replace('{id}', feedId).replace('{shop}', JOURNEY.shop.name),
        exact: true,
      })
      .click();
    await shop.getByRole('button', { name: copy.confirmFeedYes, exact: true }).click();
    // The feed's own answer shows as ever, and a feed press does not end the shop's line.
    await expect(shop.getByText(copy.doneFeedDisabled, { exact: true })).toBeVisible();
    await expect(shop.getByText(copy.doneShopDisabled, { exact: true })).toBeVisible();
    await expect(shop.getByText(copy.shopNotApproved, { exact: true })).toBeVisible();

    // Delete the feed (S3.9): the control is there now that it is not approved, it names the feed and the shop,
    // and the confirmation names the feed by its host, says it has no offers and cannot be undone. The page has
    // never shown a part of the address, and still does not.
    const deleteName = copy.feedDeleteName.replace('{id}', feedId).replace('{shop}', JOURNEY.shop.name);
    await shop.getByRole('button', { name: deleteName, exact: true }).click();
    const confirm = shop.getByTestId('source-delete-confirm');
    await expect(confirm).toContainText(t('confirmDeleteFeedTitle', { id: feedId, shop: JOURNEY.shop.name }));
    await expect(confirm).toContainText(`Dominio: ${JOURNEY.host}`);
    await expect(confirm).toContainText('No tiene ofertas.');
    await expect(confirm).toContainText('No se puede deshacer.');
    for (const secret of ['KEY-E2E-VIAJE', 'TOKEN-E2E-VIAJE', '/privado/', 'viaje-datos.csv']) {
      expect(await confirm.innerText(), secret).not.toContain(secret);
    }
    await shop.getByTestId('source-confirm-yes').click();

    // The shop box says what was removed, in words, and the feed row is gone.
    const result = t('doneFeedDeleted', {
      id: feedId,
      offers: 0,
      offersText: '0',
      mappings: 0,
      mappingsText: '0',
      fitments: 0,
      fitmentsText: '0',
    });
    expect(result).toBe(
      `Feed ${feedId} eliminado. Se han quitado 0 ofertas, 0 asignaciones de categoría y 0 registros de compatibilidad con vehículos.`,
    );
    await expect(shop.getByTestId('shop-delete-result')).toHaveText(result);
    await expect(shop.getByRole('heading', { level: 3 })).toHaveCount(0);
    await expect(shop.getByText(copy.shopNoFeeds, { exact: true })).toBeVisible();

    // A fresh load: the feed is not listed, the line is not stored, and its address is nowhere in the page.
    await page.goto(SOURCES);
    const after = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { level: 2, name: JOURNEY.shop.name, exact: true }),
    });
    await expect(after.getByRole('heading', { level: 3 })).toHaveCount(0);
    await expect(after.getByTestId('shop-delete-result')).toHaveCount(0);
    await expect(after.getByText(copy.shopNoFeeds, { exact: true })).toBeVisible();
    expect(await page.content()).not.toContain('KEY-E2E-VIAJE');

    // Deleting a feed with no offers changes nothing the public sees.
    const sitemapAfter = await request.get('/sitemap.xml');
    expectNoSetCookie(sitemapAfter);
    expect(await sitemapAfter.text()).toBe(sitemapBefore);
    expect(productPage(await (await request.get('/producto/demo-filtro-de-aceite-oc-1234')).text())).toBe(productBefore);
  });
});
