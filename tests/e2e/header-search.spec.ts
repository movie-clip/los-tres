import { expect, test, type Page } from '@playwright/test';

import messages from '../../messages/es-ES.json';
import { DEMO_SHARED } from '../fixtures/demo';
import { CAR, queryOf } from '../support/car';

// S5.4 T5.4.5 (US-5.4, AC 38, D-2, D-8) and S20.3 against the Compose stack, J3 of 0006 rule 12: a search from the
// header of a public page lands on /buscar, from the field on a wide page and from the bar on a phone. Which widths
// and pages show the field or the button is unit/site-header.test.ts.

const TERM = 'filtro';
const PHONE = { width: 390, height: 844 };

const field = (page: Page) => page.getByTestId('header-search');
const openButton = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: messages.Search.fieldLabel, exact: true });
const bar = (page: Page) => page.getByRole('dialog', { name: messages.Search.fieldLabel, exact: true });
const barField = (page: Page) => bar(page).getByRole('searchbox', { name: messages.Search.fieldLabel, exact: true });
/** The query of the address, sorted: the forms send the car before the term, and the order is no promise. */
const sortedQuery = (page: Page) => queryOf(page.url()).sort(([a], [b]) => a.localeCompare(b));

test.describe('header search (S5.4 T5.4.5, S20.3)', () => {
  test('J3: submitting from a product page by the button, and from a text page with Enter, lands on /buscar?q=<term>, where the header draws its button in the place of its field; on a phone the button opens the bar, Escape closes it, and its field submits with the car, with and without script', async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.goto(`/producto/${DEMO_SHARED.slug}`);
    await expect(openButton(page)).toBeHidden();
    await page.getByTestId('header-search-input').fill(TERM);
    await page.getByTestId('header-search-button').click();
    await page.waitForURL((url) => url.pathname === '/buscar');
    expect(new URL(page.url()).search).toBe(`?q=${TERM}`);
    await expect(field(page)).toBeHidden();
    await expect(openButton(page)).toBeVisible();
    await expect(page.getByTestId('search-input')).toHaveValue(TERM);
    await expect(page.getByTestId('category-card').first()).toBeVisible();

    // Enter in the field submits the same search.
    await page.goto('/como-nos-financiamos');
    await page.getByTestId('header-search-input').fill(TERM);
    await page.getByTestId('header-search-input').press('Enter');
    await page.waitForURL((url) => url.pathname === '/buscar');
    expect(new URL(page.url()).search).toBe(`?q=${TERM}`);

    // On a phone the header draws a button, which opens the bar with the cursor in its empty field (S20.3 AC 7, 9, 10).
    await page.setViewportSize(PHONE);
    await page.goto(`/producto/${DEMO_SHARED.slug}?coche=${CAR.slug}`);
    await expect(field(page)).toBeHidden();
    await expect(bar(page)).toBeHidden();
    await openButton(page).click();
    await expect(bar(page)).toBeVisible();
    await expect(barField(page)).toBeFocused();
    await expect(barField(page)).toHaveValue('');

    // Escape in the empty field closes it and gives the focus back to the button (AC 14).
    await page.keyboard.press('Escape');
    await expect(bar(page)).toBeHidden();
    await expect(openButton(page)).toBeFocused();

    // Opened again, from the keyboard, Enter in the field searches with the term and the chosen car (AC 12).
    await page.keyboard.press('Enter');
    await expect(barField(page)).toBeFocused();
    await page.keyboard.type(TERM);
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.pathname === '/buscar');
    expect(sortedQuery(page)).toEqual([
      ['coche', CAR.slug],
      ['q', TERM],
    ]);

    // The same with no script: the button opens the bar and the bar submits (AC 51).
    const noScript = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: PHONE });
    const plain = await noScript.newPage();
    await plain.goto(`/producto/${DEMO_SHARED.slug}?coche=${CAR.slug}`);
    await openButton(plain).click();
    await expect(barField(plain)).toBeFocused();
    await barField(plain).fill(TERM);
    await bar(plain).getByRole('button', { name: messages.Search.button, exact: true }).click();
    await plain.waitForURL((url) => url.pathname === '/buscar');
    expect(sortedQuery(plain)).toEqual([
      ['coche', CAR.slug],
      ['q', TERM],
    ]);
    await noScript.close();
  });
});
