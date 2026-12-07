import { expect, test } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { countArgs } from '../../src/i18n/count';
import { DEMO_CATEGORY_COUNTS, DEMO_CATEGORY_NAMES, DEMO_OIL_BRAND } from '../fixtures/demo';
import { icuPlural } from '../support/messages';
import { aria, expectSmoke, PRICE, PRODUCTS, SHOPS } from '../support/smoke';

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });

// The engine-oil slug, and what the demo data gives it (US-15.5 § What J14 relies on): 16 public products, four
// of which hold a viscosity (three at 5W-30, one at 10W-40), so choosing 5W-30 lists three and leaves twelve
// out of the filter. tests/integration/importer-demo.test.ts and tests/unit/demo-feeds.test.ts pin the data.
const SLUG = 'aceite-de-motor';
const HOLDING_A_VISCOSITY = 4;
const AT_5W_30 = 3;
// The four that hold a volume, in the per-litre order (S17.2), with the figure each row shows (the demo feeds' lowest
// price over the volume, in cents to the nearest cent): 25,95 EUR over 4 L, 31,95 over 4,5 L, 29,49 over 4 L, 49,49 over 5 L.
const PER_LITRE_LEADERS = [
  { brand: 'Castrol', viscosity: '5W-30', euros: '6,49' },
  { brand: 'Repsol', viscosity: '5W-30', euros: '7,10' },
  { brand: 'Mobil', viscosity: '5W-30', euros: '7,37' },
  { brand: 'Shell', viscosity: '10W-40', euros: '9,90' },
];

// #339 (0006 rule 11), S15.5 and S17.1, journey J14: it replaces the S2 smoke of the category family, so it keeps
// that smoke's three duties (the status, the ARIA snapshot of the main region, a clean console) on a page that has
// the filter panel, then follows two choices through the URL, the products listed, the left-out note and the strip,
// and clears both with "Quitar todos". The viewport is the project's Desktop Chrome, 1280 wide:
// the panel's column is the visible render and the phone bar is `display: none`, so every panel query is scoped to
// the column; the strip is outside it, in the results, at every width. The listing is matched as a subset: the
// groups' shape and the first card's shape, not every option or every card. The brand to choose is the fixture's
// DEMO_OIL_BRAND, found in the panel by name after 5W-30 is chosen: the group offers only a brand that still holds a
// product, so the option is there because one of its products holds 5W-30, and its count is read from the option and
// is the number of cards the choice must leave. The browser
// cannot see the phone bar, the 1023 and 1024 boundary, the one-brand state or the page with script off; those are
// unit and integration (tests/unit/category-filters-components.test.ts, tests/integration/category-filters.test.ts).
test.describe('category journey (#339, S15.5, S17.1)', () => {
  test('J14: engine oil, the one panel narrows by a value and a brand, the strip clears them, and Quitar todos returns to the list', async ({ page }) => {
    const column = page.getByTestId('filter-column');
    const viscosity = column.locator('[data-testid="filter-group"][data-group="viscosity"]');
    const brandGroup = column.locator('[data-testid="filter-group"][data-group="brand"]');
    const strip = page.getByTestId('filter-active');
    const chips = page.getByTestId('filter-active-remove');
    const removeAll = page.getByTestId('filter-remove-all');
    const cards = page.getByTestId('category-card');

    // The smoke duties on the unfiltered page: 200, the main region and a clean console. The brand list leads the
    // column, no group has an "all" link, and the strip has not drawn.
    await expectSmoke(
      page,
      `/categoria/${SLUG}`,
      aria`
        - note: ${JSON.stringify(messages.DemoNotice.body)}
        - navigation "${messages.Product.breadcrumbLabel}":
          - list:
            - listitem:
              - link "${DEMO_CATEGORY_NAMES['mantenimiento-del-coche']}":
                - /url: /categoria/mantenimiento-del-coche
        - heading "${DEMO_CATEGORY_NAMES[SLUG]}" [level=1]
        - complementary "${messages.Category.filtersLabel}":
          - heading "${messages.Category.filtersLabel}" [level=2]
          - list "${messages.Category.brandGroupLabel}":
            - listitem:
              - link /^.+:\s${PRODUCTS}$/:
                - /url: /^\/categoria\/${SLUG}\?marca=\S+$/
          - list "${messages.Category.filterGroup.viscosity}":
            - listitem:
              - link /^\S+,\s${messages.Category.filterGroupName.viscosity}:\s${PRODUCTS}$/:
                - /url: /^\/categoria\/${SLUG}\?viscosidad=\S+$/
          - list "${messages.Category.filterGroup.volume}":
            - listitem:
              - link /^.+,\s${messages.Category.filterGroupName.volume}:\s${PRODUCTS}$/:
                - /url: /^\/categoria\/${SLUG}\?volumen=\S+$/
          - list "${messages.Category.filterGroup.acea}":
            - listitem:
              - link /^.+,\s${messages.Category.filterGroupName.acea}:\s${PRODUCTS}$/:
                - /url: /^\/categoria\/${SLUG}\?acea=\S+$/
        - paragraph: /${PRODUCTS}/
        - combobox "${messages.Category.sortLabel}":
          - option "${messages.Category.sortPriceAsc}" [selected]
        - list:
          - listitem:
            - heading /DEMO Aceite .+/ [level=2]:
              - link /DEMO Aceite .+/:
                - /url: /^\/producto\/demo-aceite-.+$/
            - text: /(Ref\. \S+ )?(${messages.Category.priceFrom} )?${PRICE} ${SHOPS}/
      `,
    );

    // The snapshot is a subset, so the order and the absence are read here: Marca leads the four groups, no link
    // anywhere offers "all", and the column shows no strip and no "Quitar todos" (the strip is the results').
    await expect(column.getByTestId('filter-group')).toHaveCount(4);
    expect(await column.getByTestId('filter-group').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-group')))).toEqual([
      'brand',
      'viscosity',
      'volume',
      'acea',
    ]);
    await expect(page.getByRole('link', { name: /Todas las marcas|Cualquier/u })).toHaveCount(0);
    await expect(column.getByTestId('filter-remove-all')).toHaveCount(0);

    // Unfiltered: the whole category, no count chip, no note, no strip, and no option is the current choice.
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
    await expect(page.getByTestId('filter-note')).toHaveCount(0);
    await expect(strip).toHaveCount(0);
    await expect(column.locator('[aria-current="true"]')).toHaveCount(0);
    await expect(column.getByText(t('filtersSelected', { count: 1 }), { exact: true })).toHaveCount(0);

    // Choose 5W-30: the URL carries that one choice, three products are listed, and the note counts what was left out.
    await viscosity.getByRole('link', { name: /^5W-30, /u }).click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}\\?viscosidad=5w-30$`));
    await expect(cards).toHaveCount(AT_5W_30);
    await expect(page.getByTestId('category-summary')).toHaveText(icuPlural(messages.Category.summary, AT_5W_30));
    const note = page.getByTestId('filter-note');
    await expect(note).toHaveCount(1);
    await expect(note).toHaveText(
      t('filterLeftOutNote', {
        ...countArgs(DEMO_CATEGORY_COUNTS[SLUG] - HOLDING_A_VISCOSITY),
        what: messages.Category.filterDataName.viscosity,
      }),
    );
    // The chosen option is current and named as selected; the column says one choice is active; the strip holds
    // that one chip and no "Quitar todos".
    const chosen = viscosity.getByTestId('filter-option').and(page.locator('[aria-current="true"]'));
    await expect(chosen).toHaveCount(1);
    await expect(chosen).toHaveAccessibleName(/Seleccionado/u);
    await expect(column.getByText(t('filtersSelected', { count: 1 }), { exact: true })).toBeVisible();
    await expect(strip).toHaveCount(1);
    await expect(chips).toHaveCount(1);
    await expect(chips).toHaveAccessibleName(t('filterRemoveLabel', { group: messages.Category.filterGroupName.viscosity, value: '5W-30' }));
    await expect(removeAll).toHaveCount(0);

    // Choose the fixture's brand from the same panel: the group now offers the brands that still hold a 5W-30
    // product, and the demo brand is one of them, so its option is there and its count is what the listing must show.
    const brandOption = brandGroup.getByTestId('filter-option').filter({ hasText: DEMO_OIL_BRAND.name });
    await expect(brandOption).toHaveCount(1);
    const named = /^(.+):\s(\d+) productos?$/u.exec((await brandOption.getAttribute('aria-label')) ?? '');
    expect(named, 'the brand option names the brand and its count').not.toBeNull();
    expect(named?.[1]).toBe(DEMO_OIL_BRAND.name);
    const brandCount = Number(named?.[2]);
    expect(brandCount).toBeGreaterThan(0);
    expect(brandCount).toBeLessThanOrEqual(AT_5W_30);
    await brandOption.click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}\\?marca=${DEMO_OIL_BRAND.slug}&viscosidad=5w-30$`));
    await expect(cards).toHaveCount(brandCount);
    await expect(page.getByTestId('category-summary')).toHaveText(icuPlural(messages.Category.summary, brandCount));

    // Two choices: the count chip says so, brand counted; the brand is current in its group and named as selected.
    await expect(column.getByText(t('filtersSelected', { count: 2 }), { exact: true })).toBeVisible();
    const chosenBrand = brandGroup.getByTestId('filter-option').and(page.locator('[aria-current="true"]'));
    await expect(chosenBrand).toHaveCount(1);
    await expect(chosenBrand).toHaveAccessibleName(t('brandChipSelectedLabel', { brand: DEMO_OIL_BRAND.name, ...countArgs(brandCount) }));

    // The strip is outside the column, with two remove chips, brand first, then "Quitar todos".
    await expect(column.getByTestId('filter-active')).toHaveCount(0);
    await expect(strip).toBeVisible();
    await expect(chips).toHaveCount(2);
    await expect(chips).toHaveText([DEMO_OIL_BRAND.name, '5W-30']);
    await expect(chips.first()).toHaveAccessibleName(t('filterRemoveLabel', { group: t('brandGroupName'), value: DEMO_OIL_BRAND.name }));
    await expect(chips.last()).toHaveAccessibleName(t('filterRemoveLabel', { group: messages.Category.filterGroupName.viscosity, value: '5W-30' }));
    await expect(removeAll).toHaveCount(1);
    await expect(removeAll).toHaveText(messages.Category.filterRemoveAll);
    await expect(removeAll).toHaveAccessibleName(messages.Category.filterRemoveAllLabel);
    await expect(column.getByTestId('filter-remove-all')).toHaveCount(0);

    // Quitar todos: the bare URL, the whole category, no strip, no note, no count chip, nothing current.
    await removeAll.click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}$`));
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
    await expect(page.getByTestId('filter-note')).toHaveCount(0);
    await expect(strip).toHaveCount(0);
    await expect(column.locator('[aria-current="true"]')).toHaveCount(0);
    await expect(column.getByText(t('filtersSelected', { count: 2 }), { exact: true })).toHaveCount(0);

    // S17.2: the per-litre sort, through the page's own form. The four demo oils that hold a volume lead, by the
    // exact ratio of their lowest price to their volume (Castrol 5W-30 4 L, Repsol 5W-30 4,5 L, Mobil 5W-30 4 L,
    // Shell 10W-40 5 L: tests/integration/importer-demo.test.ts reads these from the shipped feeds), each with its
    // figure; the twelve others follow, all listed, with no figure, and the note says why they are last.
    const perLitre = page.getByTestId('card-price-per-litre');
    const sortNote = page.getByTestId('category-sort-note');
    // S17.1b: choosing the option is the whole action, so no step presses the "Ordenar" button. Until the script runs
    // the control is the server form with its button, and a choice made then would sit unapplied. Each step therefore
    // first waits for the script's own positive signal, the select described by the keyboard hint, and only then
    // reads that the button is gone and chooses. The button's absence is never the thing waited on: on a new document
    // it is absent too while the page is still streaming. The snapshot above has no button line, because that line
    // flips with the script's readiness. The page with script off is not a browser test: its markup is
    // tests/unit/category-components.test.ts.
    const sortSelect = page.getByTestId('category-sort-select');
    const chooseSort = async (label: string) => {
      await expect(sortSelect).toHaveAccessibleDescription(messages.Category.sortApplyHint);
      await expect(page.getByTestId('category-sort-submit')).toHaveCount(0);
      await sortSelect.selectOption({ label });
    };
    await expect(sortNote).toHaveCount(0);
    // AC 25, 53: the select offers exactly the four sorts of aceite-de-motor, in this order, and no other.
    await expect(page.getByTestId('category-sort-select').locator('option')).toHaveText([
      messages.Category.sortPriceAsc,
      messages.Category.sortPricePerLitre,
      messages.Category.sortPriceDesc,
      messages.Category.sortName,
    ]);
    await chooseSort(messages.Category.sortPricePerLitre);
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}\\?orden=precio-litro$`));
    await expect(page.getByRole('combobox', { name: messages.Category.sortLabel })).toHaveValue('precio-litro');
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
    await expect(sortNote).toHaveCount(1);
    await expect(sortNote).toHaveText(messages.Category.sortNoVolumeNote);
    await expect(perLitre).toHaveCount(PER_LITRE_LEADERS.length);
    for (const [index, leader] of PER_LITRE_LEADERS.entries()) {
      const card = cards.nth(index);
      await expect(card.getByTestId('card-brand')).toHaveText(leader.brand);
      await expect(card.getByTestId('card-price-per-litre').locator('[aria-hidden="true"]')).toHaveText(
        new RegExp(`^${leader.euros}\\s€/L$`, 'u'),
      );
      await expect(card.getByTestId('card-tags')).toContainText(leader.viscosity);
    }
    // The rows with no volume carry no figure and no gap: the figure is on the first four cards only.
    await expect(cards.nth(PER_LITRE_LEADERS.length).getByTestId('card-price-per-litre')).toHaveCount(0);
    await expect(cards.last().getByTestId('card-price-per-litre')).toHaveCount(0);

    // Back to "Menor precio": the note goes with the per-litre order and no figure moves a row.
    await chooseSort(messages.Category.sortPriceAsc);
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}\\?orden=precio-asc$`));
    await expect(sortNote).toHaveCount(0);
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
  });
});
