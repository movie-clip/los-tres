import { expect, test } from '@playwright/test';

import messages from '../../messages/es-ES.json';
import { FIXED_CATEGORY_TREE } from '../../src/db/category-tree';
import { DEMO_CATEGORY_NAMES, DEMO_SHARED } from '../fixtures/demo';
import { icuPlural } from '../support/messages';
import { aria, expectSmoke } from '../support/smoke';

const ROOT = FIXED_CATEGORY_TREE.slug;
// A count as the home writes it, grouped from four digits: `50`, `2.166`. Regex source, no slashes.
const COUNT = String.raw`\d{1,3}(?:\.\d{3})*`;

// #339 (0006 rules 11 and 12): the smoke test of the home page family and journey J2, changed in place by
// S19.3 for the new home. The counts are patterns; the names are the fixed category tree's.
test.describe('home smoke and journey (#339)', () => {
  test('S1 smoke: the home page answers 200, its main region matches and the console is clean', async ({ page }) => {
    // S19.3: the hero on the canvas (h1, subline with the grouped count, the search box, the car line), then
    // "Explora el catálogo" with "Ver todo" (one group) and one department card with its category chips.
    // S19.4: with script the field is the live panel's combobox, so the snapshot also waits for hydration.
    const explore = messages.Home.exploreHeading;
    const rootName = DEMO_CATEGORY_NAMES[ROOT];
    await expectSmoke(
      page,
      '/',
      aria`
        - heading "${messages.Home.heading}" [level=1]
        - paragraph: /^${COUNT} productos?\. Te decimos dónde sale más barato\.$/
        - search:
          - combobox "${messages.Home.searchLabel}"
          - button "${messages.Home.searchButton}"
        - button "${messages.Car.select}"
        - paragraph: ${messages.Home.carHint}
        - region "${explore}":
          - heading "${explore}" [level=2]
          - link /^${messages.Home.allLink} ${COUNT} productos?$/:
            - /url: /categoria/${ROOT}
          - list "${explore}":
            - listitem:
              - link /^${rootName} ${COUNT} productos?$/:
                - /url: /categoria/${ROOT}
                - heading "${rootName}" [level=3]
              - list "Categorías de ${rootName}":
                - listitem:
                  - link "${DEMO_CATEGORY_NAMES['aceite-de-motor']}":
                    - /url: /categoria/aceite-de-motor
                - listitem:
                  - link "${DEMO_CATEGORY_NAMES['filtros-de-aceite']}":
                    - /url: /categoria/filtros-de-aceite
        - region "${messages.Home.stepsHeading}":
          - heading "${messages.Home.stepsHeading}" [level=2]
          - list:
            - listitem:
              - text: /1 ${messages.Home.step1Title}/
              - paragraph: ${JSON.stringify(messages.Home.step1Body)}
            - listitem:
              - text: /2 ${messages.Home.step2Title}/
              - paragraph: ${JSON.stringify(messages.Home.step2Body)}
            - listitem:
              - text: /3 ${messages.Home.step3Title}/
              - paragraph: ${JSON.stringify(messages.Home.step3Body)}
          - link "${messages.Footer.funding}":
            - /url: /como-nos-financiamos
      `,
    );
  });

  test('J2: from the home page to a category to a product through the category tree', async ({ page }) => {
    const leaf = 'filtros-de-aceite';
    await page.goto('/');

    // S19.3 (ACs 9, 10, 32): the subline's product count, the count in "Ver todo" and the one card's count
    // are the same number, written with the es-ES grouping.
    const subline = /^([\d.]+) productos?\. /.exec((await page.getByTestId('home-subline').innerText()).trim());
    expect(subline, 'the subline').not.toBeNull();
    const n = Number((subline?.[1] ?? '').replace(/\./g, ''));
    expect(n).toBeGreaterThan(0);
    const countIn = async (testId: string) =>
      Number((/([\d.]+) productos?/.exec(await page.getByTestId(testId).innerText())?.[1] ?? '').replace(/\./g, ''));
    expect(await countIn('home-all-link')).toBe(n);
    expect(await countIn('home-department-count')).toBe(n);

    // "Ver todo" opens the one group's page, which counts the same products (invariant I-1). The root lists
    // more than one page, but the summary is the meta line under the h1 ("N productos · Precios con IVA incluido",
    // S20.5), not the page indicator, which is a separate span.
    await page.getByTestId('home-all-link').click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${ROOT}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEMO_CATEGORY_NAMES[ROOT]);
    await expect(page.getByText(new RegExp(`^${icuPlural(messages.Category.metaCount, n)} · `))).toBeVisible();

    // S20.5 (AC 4): at 390 x 844 the first card's name and its best-price row, with its shop, are inside the first
    // screen. The step sets its own window, since the project's is 1280 x 720, and gives it back after.
    await page.setViewportSize({ width: 390, height: 844 });
    const firstCard = page.getByTestId('category-card').first();
    const bestRow = firstCard.getByTestId('offer-row').first();
    for (const part of [firstCard.getByTestId('card-title'), bestRow, bestRow.getByTestId('offer-shop'), bestRow.getByTestId('offer-price')]) {
      const box = await part.boundingBox();
      expect(box, 'the part is drawn').not.toBeNull();
      expect((box?.y ?? Infinity) + (box?.height ?? 0)).toBeLessThanOrEqual(844);
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    // Back home, a category chip of the card opens that category.
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await page
      .getByTestId('home-catalogue')
      .getByRole('link', { name: DEMO_CATEGORY_NAMES[leaf], exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${leaf}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEMO_CATEGORY_NAMES[leaf]);

    await page.getByRole('link', { name: DEMO_SHARED.title, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/producto/${DEMO_SHARED.slug}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEMO_SHARED.title);

    // The crumbs run from Inicio and the root down, the product is the current page and not a link, and the
    // leaf crumb leads back into the tree.
    const trail = page.getByRole('navigation', { name: messages.Product.breadcrumbLabel });
    const crumbs = trail.getByRole('link');
    await expect(crumbs).toHaveText([messages.Product.breadcrumbHome, DEMO_CATEGORY_NAMES[ROOT], DEMO_CATEGORY_NAMES[leaf]]);
    await expect(trail.locator('[aria-current="page"]')).toHaveText(DEMO_SHARED.title);
    await crumbs.nth(2).click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${leaf}$`));

    // S20.3 (AC 61): another category from the footer of that page opens its own page.
    const fromFooter = 'aceite-de-motor';
    await page
      .getByRole('contentinfo')
      .getByRole('link', { name: DEMO_CATEGORY_NAMES[fromFooter], exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${fromFooter}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEMO_CATEGORY_NAMES[fromFooter]);
  });
});
