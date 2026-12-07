import { expect, test } from '@playwright/test';

import messages from '../../messages/es-ES.json';
import { FIXED_CATEGORY_TREE } from '../../src/db/category-tree';
import { DEMO_CATEGORY_NAMES, DEMO_SHARED } from '../fixtures/demo';
import { icuPlural } from '../support/messages';
import { aria, expectSmoke, PRODUCTS } from '../support/smoke';

const ROOT = FIXED_CATEGORY_TREE.slug;

// #339 (0006 rules 11 and 12): the smoke test of the home page family and journey J2. The tile
// counts are patterns; the names are the fixed category tree's.
test.describe('home smoke and journey (#339)', () => {
  test('S1 smoke: the home page answers 200, its main region matches and the console is clean', async ({ page }) => {
    await expectSmoke(
      page,
      '/',
      aria`
        - heading "${messages.Home.heading}" [level=1]
        - paragraph: ${messages.Home.tagline}
        - search:
          - searchbox "${messages.Home.searchLabel}"
          - button "${messages.Home.searchButton}"
        - text: ${messages.Car.groupLabel}
        - button "${messages.Car.select}"
        - paragraph: ${messages.Home.carHint}
        - paragraph:
          - strong: /^[\d.]+$/
          - text: /productos? de/
          - strong: /^[\d.]+$/
          - text: /tiendas/
        - heading "${messages.Home.categoriesHeading}" [level=2]
        - link /${messages.Home.allLink} ${PRODUCTS}/:
          - /url: /categoria/${ROOT}
        - list:
          - listitem:
            - link /${DEMO_CATEGORY_NAMES['aceite-de-motor']} ${PRODUCTS}/:
              - /url: /categoria/aceite-de-motor
          - listitem:
            - link /${DEMO_CATEGORY_NAMES['filtros-de-aceite']} ${PRODUCTS}/:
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

    // The products number of the figures sentence is the count beside "Ver todo el catálogo" (AC 22).
    const figures = page.getByTestId('home-figures');
    await expect(figures).toBeVisible();
    const figure = /^([\d.]+) productos?(?: de [\d.]+ tiendas)?$/.exec((await figures.innerText()).trim());
    expect(figure, 'the figures sentence').not.toBeNull();
    const figureProducts = Number((figure?.[1] ?? '').replace(/\./g, ''));
    expect(figureProducts).toBeGreaterThan(0);
    await expect(page.getByTestId('home-all-count')).toHaveText(icuPlural(messages.Home.productCount, figureProducts));

    // The tile is found inside the tiles list: the new blocks hold no link named like a tile.
    const tile = page
      .getByTestId('category-tiles')
      .getByRole('link', { name: new RegExp(`^${DEMO_CATEGORY_NAMES[leaf]} \\d+ productos?$`) });
    const shown = Number(/(\d+)/.exec(await tile.innerText())?.[1]);
    expect(shown).toBeGreaterThan(0);

    await tile.click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${leaf}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEMO_CATEGORY_NAMES[leaf]);
    // The home count and the category page count are the same number (invariant I-1).
    await expect(page.getByText(icuPlural(messages.Category.summary, shown), { exact: true })).toBeVisible();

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
  });
});
