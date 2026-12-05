import { expect, test, type Locator, type Page } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import { FIXED_CATEGORY_TREE } from '../../src/db/category-tree';
import messages from '../../messages/es-ES.json';
import { signInAsAdmin } from '../support/admin-e2e';
import { psql, psqlScalar } from '../support/e2e-stack';

// US-4.2 against the e2e stack, at desktop width only (admin screens are not checked at phone
// width): J10 of 0006 rule 12, an admin maps a feed category (the screen, the refusals and the confirm
// panels are integration tests, category-mapping-page.test.ts and category-mapping-actions.test.ts).
//
// The spec works on a feed of its own (one shop, two feeds, five products) and never touches the
// demo mappings or demo products, which other specs depend on (D-5). Its rows are a FIXED set, found
// again on every run and put back to their starting state (no record, no category, nothing approved),
// so repeated runs add no row. The feed stays NOT approved for the whole spec, on purpose: that makes the
// public side of guardrail 1 the thing this spec shows end to end (a mapping on an unapproved feed
// publishes nothing). The shop IS approved and every offer carries a title of its own (S7.7: a public
// product shows the text of a listed offer), so the unapproved feed is the one thing that keeps the rows off
// the public site: a regression that ignored feed approval would publish them and AC 40 would fail. The
// shop is approved only while the spec runs and released as before. That a removal takes an approved feed's product off every public reader at once is
// proved in integration, with the real readers (category-mapping-writer.test.ts, AC 31). It signs in as the
// e2e admin the global setup created.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const copy = messages.Admin.Categories;
const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Admin.Categories' });

const SHOP = { slug: 'e2e-cat-tienda', name: 'Tienda e2e categorias' };
const KEY = 'KEY-E2E-CATEGORIAS';
const HOST = 'e2e-categorias.example';
const URL_MAIN = `https://${HOST}:8443/privado/${KEY}/catalogo.csv?apikey=${KEY}#frag-${KEY}`;
const URL_EMPTY = 'https://e2e-categorias-vacia.example/catalogo.csv';

const UNO = 'Filtros e2e'; // two products
const MINUSCULAS = 'filtros e2e'; // the same words in lower case: a different category (D-6)
const ACEITES = 'Aceites e2e'; // one product
const PRODUCTS = [
  { slug: 'e2e-cat-uno', category: UNO },
  { slug: 'e2e-cat-dos', category: UNO },
  { slug: 'e2e-cat-tres', category: MINUSCULAS },
  { slug: 'e2e-cat-cuatro', category: ACEITES },
  { slug: 'e2e-cat-cinco', category: null },
];

/** The five choosable categories, named from the fixed tree and never retyped. */
const TARGETS = FIXED_CATEGORY_TREE.children.map((child) => child.name);
const [, FILTRO_ACEITE] = TARGETS;
/** The one group of the shipped tree. */
const GROUP = FIXED_CATEGORY_TREE.name;
/** The category J10 creates while mapping (S18.2); the reset deletes it, so every run starts without it. */
const NUEVA = 'Nueva categoria e2e';
const NUEVA_ADDRESS = '/categoria/nueva-categoria-e2e';

const count = (statement: string): number => Number(psqlScalar(statement));
const feedIdOf = (url: string): number => count(`select id from feeds where url = '${url}'`);

function releaseRows(): void {
  psql(`update feeds set is_approved = false where url in ('${URL_MAIN}', '${URL_EMPTY}')`);
  psql(`update shops set is_approved = false where slug = '${SHOP.slug}'`);
}

/** Puts the fixed rows in their starting state: created when missing, otherwise reset. */
function resetRows(): void {
  psql(
    `insert into shops (slug, name, is_approved) values ('${SHOP.slug}', '${SHOP.name}', true) on conflict (slug) do update set name = excluded.name, is_approved = true`,
  );
  for (const url of [URL_MAIN, URL_EMPTY]) {
    psql(
      `insert into feeds (shop_id, source_type, url, is_approved, is_demo) select id, 'shop_upload', '${url}', false, false from shops where slug = '${SHOP.slug}' on conflict (shop_id, url) do update set is_approved = false`,
    );
  }
  const feedId = feedIdOf(URL_MAIN);
  psql(`delete from feed_category_mappings where feed_id in (select id from feeds where url in ('${URL_MAIN}', '${URL_EMPTY}'))`);
  PRODUCTS.forEach(({ slug, category }, index) => {
    psql(
      `insert into products (slug, title, category_id, is_hidden) values ('${slug}', 'Producto ${slug}', null, false) on conflict (slug) do update set category_id = null, is_hidden = false`,
    );
    psql(
      `insert into offers (product_id, feed_id, external_id, title, price_cents, url, feed_category, price_updated_at) select p.id, ${feedId}, 'e2e-cat-${index + 1}', 'Oferta e2e-cat ${index + 1}', 1000, 'https://affiliate.example/e2e-cat/${index + 1}', ${category === null ? 'null' : `'${category}'`}, now() from products p where p.slug = '${slug}' on conflict (feed_id, external_id) do update set title = excluded.title, feed_category = excluded.feed_category, is_hidden = false, in_review = false`,
    );
  });
  removeCreatedCategory();
}

/** Deletes the category J10 creates, once its mapping is gone and its products hold no category (S18.2, D-14). */
function removeCreatedCategory(): void {
  psql(`update products set category_id = null where category_id in (select id from categories where name = '${NUEVA}')`);
  psql(`delete from categories where name = '${NUEVA}'`);
}

let mainId = 0;

test.beforeAll(() => {
  releaseRows();
  resetRows();
  mainId = feedIdOf(URL_MAIN);
});
test.afterAll(() => {
  psql(`delete from feed_category_mappings where feed_id in (select id from feeds where url in ('${URL_MAIN}', '${URL_EMPTY}'))`);
  psql("update products set category_id = null where slug like 'e2e-cat-%'");
  removeCreatedCategory();
  releaseRows();
});

const SCREEN = '/admin/categorias';

function feedSection(page: Page): Locator {
  return page.getByTestId(`category-feed-${mainId}`);
}

/** The row of one feed category inside this spec's feed. */
function row(page: Page, name: string): Locator {
  return feedSection(page)
    .getByTestId('category-row')
    .filter({ has: page.getByTestId('category-name').getByText(name, { exact: true }) });
}

async function openScreen(page: Page): Promise<void> {
  await page.goto(SCREEN);
  await expect(feedSection(page)).toBeVisible();
  await page.waitForLoadState('networkidle');
}

const recordCount = (): number => count(`select count(*) from feed_category_mappings where feed_id = ${mainId}`);
const categorised = (): number => count("select count(*) from products where slug like 'e2e-cat-%' and category_id is not null");
const categoryOfProduct = (slug: string): string => psqlScalar(`select coalesce(c.name, 'none') from products p left join categories c on c.id = p.category_id where p.slug = '${slug}'`);

test.describe('saving (AC 18 to 22, 24, 26 to 33, 40, 49)', () => {
  test('assigning moves the row to Revisadas, says what was done and how many products followed, and moves them with no import', async ({ page }) => {
    await signInAsAdmin(page);
    await openScreen(page);
    const section = feedSection(page);
    const pending = row(page, UNO);

    await pending.getByRole('combobox').selectOption({ label: FILTRO_ACEITE });
    await pending.getByTestId('category-assign').click();

    const done = row(page, UNO);
    await expect(done.getByTestId('category-tag')).toHaveText(t('tagMapped', { target: FILTRO_ACEITE }));
    await expect(section.getByTestId('category-group-reviewed').getByTestId('category-name')).toHaveText([UNO]);
    await expect(done.getByTestId('category-result')).toContainText(t('doneMapped', { category: UNO, target: FILTRO_ACEITE }));
    await expect(done.getByTestId('category-result')).toContainText(t('productsMoved', { count: 2, countText: '2', target: FILTRO_ACEITE }));
    await expect(done.getByTestId('category-result')).toBeFocused();
    await expect(section.getByTestId('category-feed-summary')).toHaveText(
      t('feedSummary', { total: 3, totalText: '3', pending: 2, pendingText: '2' }),
    );
    // The select now sits on the stored target, with Cambiar, Marcar fuera and Quitar (04-ux checks 11, 21).
    await expect(done.getByRole('combobox')).toHaveValue(/^\d+$/);
    await expect(done.getByTestId('category-change')).toHaveText(copy.change);
    await expect(done.getByTestId('category-remove')).toHaveText(copy.removeMapped);
    expect(recordCount()).toBe(1);
    expect(categorised()).toBe(2);
    expect(categoryOfProduct('e2e-cat-uno')).toBe(FILTRO_ACEITE);
    expect(categoryOfProduct('e2e-cat-tres')).toBe('none');

    // S18.2 (T-19): "Categoría nueva" on the mapped row creates a category in the one group and maps the row to it
    // in one save; its two products leave the old target for the new category.
    await done.getByTestId('category-new').click();
    const panel = done.getByTestId('category-new-panel');
    const name = panel.getByTestId('category-new-name');
    await expect(name).toHaveValue(UNO);
    await expect(name).toBeFocused();
    await expect(panel.getByTestId('category-new-group').locator('option')).toHaveText([GROUP]);
    await name.fill(NUEVA);
    await panel.getByTestId('category-new-submit').click();

    const created = row(page, UNO);
    await expect(created.getByTestId('category-tag')).toHaveText(t('tagMapped', { target: NUEVA }));
    await expect(created.getByTestId('category-new-panel')).toHaveCount(0);
    const line = created.getByTestId('category-result');
    await expect(line).toContainText(t('doneCreated', { target: NUEVA, group: GROUP, category: UNO }));
    await expect(line).toContainText(t('productsMoved', { count: 2, countText: '2', target: NUEVA }));
    await expect(line).toContainText(t('doneCreatedAddress', { address: NUEVA_ADDRESS }));
    await expect(line).toBeFocused();
    // The select sits on the new category, the last option under its group's heading (AC 24, 32).
    const newId = psqlScalar(`select id from categories where name = '${NUEVA}'`);
    await expect(created.getByRole('combobox')).toHaveValue(newId);
    await expect(created.locator(`optgroup[label="${GROUP}"] option`).last()).toHaveText(NUEVA);
    expect(recordCount()).toBe(1);
    expect(categorised()).toBe(2);
    expect(categoryOfProduct('e2e-cat-uno')).toBe(NUEVA);
  });

  test('a mapping on a feed that is not approved publishes nothing: no product page, nothing on the category page (AC 40)', async ({ request }) => {
    // The previous test left two products with a category on a feed that nobody approved.
    expect(categorised()).toBe(2);
    for (const { slug } of PRODUCTS) {
      const product = await request.get(`/producto/${slug}`);
      expect(product.status(), slug).toBe(404);
    }
    const category = await request.get('/categoria/filtros-de-aceite');
    const body = await category.text();
    expect(body).not.toContain('Oferta e2e-cat'); // the title a public card would show
    expect(body).not.toContain('/producto/e2e-cat-'); // a card link, whatever its title
    expect(body).not.toContain('Producto e2e-cat');
    // The feed is the only gate: the shop is approved, the feed is not.
    expect(psqlScalar(`select count(*) from shops where slug = '${SHOP.slug}' and is_approved`)).toBe('1');
    expect(psqlScalar(`select count(*) from feeds where url = '${URL_MAIN}' and is_approved`)).toBe('0');
  });
});
