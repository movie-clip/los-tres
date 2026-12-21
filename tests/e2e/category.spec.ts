import { expect, test } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { countArgs } from '../../src/i18n/count';
import { formatEuroCents } from '../../src/server/money';
import {
  DEMO_CATEGORY_COUNTS,
  DEMO_CATEGORY_NAMES,
  DEMO_OIL_BRAND,
  DEMO_OIL_PRICE_BOUNDS,
  DEMO_OIL_PRICE_RANGE,
} from '../fixtures/demo';
import { aria, expectSmoke, PRODUCTS, SHOPS } from '../support/smoke';

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
const tc = createTranslator({ locale: 'es-ES', messages, namespace: 'Compare' });

// US-19.6: a card lists its shops, each a link named "Ir a la tienda {shop}" (the cheapest) or "Ver {shop}".
const SHOP_LINK = `(?:${messages.Category.shopLinkBestName.split('{shopName}')[0]}|${messages.Category.shopLinkOtherName.split('{shopName}')[0]})\\S`;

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

// #339 (0006 rule 11), S15.5, S17.1 and S19.5, journey J14: it replaces the S2 smoke of the category family, so it
// keeps that smoke's three duties (the status, the ARIA snapshot of the main region, a clean console) on a page that
// has the filter panel: the breadcrumb from "Inicio" to the category as the current page, the h1, the 16rem column
// and its groups, the sort switch and the count. It then follows two choices through the URL, the products listed,
// the left-out note and the strip, and clears both with the column's "Borrar filtros". The viewport is the project's
// Desktop Chrome, 1280 wide: the column is the visible render, and the phone sheet and its "Filtros" button are
// `display: none`, so every panel query is scoped to the column; the strip is outside it, in the results, and its own
// "Borrar filtros" is drawn below 64rem only. The listing is matched as a subset: the groups' shape and the first
// card's shape, not every option or every card. The brand to choose is the fixture's DEMO_OIL_BRAND, found in the
// panel by name after 5W-30 is chosen: the group offers only a brand that still holds a product, so the option is
// there because one of its products holds 5W-30, and its count is read from the option and is the number of cards the
// choice must leave. US-17.9 (point 3): at its end the window is set to 390 wide and the phone sheet is opened by
// "Filtros": the title holds the focus, Tab walks every control of the sheet and once more with the focus never on the
// page behind it, and Escape returns the focus to "Filtros". The browser does not test the sheet's look, the 1023 and
// 1024 boundary, the one-brand state or the page with script off; those are unit and integration (tests/unit/category-filters-components.test.ts,
// tests/integration/category-filters.test.ts) and the ux-review screens. S19.12 (AC 57, D-16 A10): the demo list has
// several shops, so the shop strip leads the results and the Tienda group ends the column; the journey ends with one
// press on a strip card, which puts the shop in the address and draws the bar. S17.7 (D-22): the Precio group leads the
// column; before the shop step a range is typed, applied and removed by its chip. Every other shop-filter case is a unit
// or integration test (tests/unit/category-filters-components.test.ts, shop-strip-copy.test.ts,
// tests/integration/category-shops.test.ts).
test.describe('category journey (#339, S15.5, S17.1, S19.5, S19.12, S19.7, S17.7)', () => {
  test('J14: engine oil, the column narrows by a value and a brand, the strip shows them, and Borrar filtros returns to the list', async ({ page }) => {
    const column = page.getByTestId('filter-column');
    const viscosity = column.locator('[data-testid="filter-group"][data-group="viscosity"]');
    const brandGroup = column.locator('[data-testid="filter-group"][data-group="brand"]');
    const clearAll = column.getByTestId('filter-clear-all');
    const strip = page.getByTestId('filter-active');
    const chips = page.getByTestId('filter-active-remove');
    const removeAll = page.getByTestId('filter-remove-all');
    const sheet = page.getByTestId('filter-sheet');
    const sheetButton = page.getByTestId('filter-sheet-button');
    const cards = page.getByTestId('category-card');

    // The smoke duties on the unfiltered page: 200, the main region and a clean console. The breadcrumb runs from
    // "Inicio" to the category as the current page; the Precio group leads the column, the brand list follows and the Tienda list comes last (#601 D-8, S17.7),
    // no group has an "all" link, the shop strip heads the results, and the filter strip has not drawn.
    await expectSmoke(
      page,
      `/categoria/${SLUG}`,
      aria`
        - note:
          - paragraph: ${JSON.stringify(messages.DemoNotice.body)}
        - navigation "${messages.Product.breadcrumbLabel}":
          - list:
            - listitem:
              - link "${messages.Product.breadcrumbHome}":
                - /url: /
            - listitem:
              - link "${DEMO_CATEGORY_NAMES['mantenimiento-del-coche']}":
                - /url: /categoria/mantenimiento-del-coche
            - listitem: ${JSON.stringify(DEMO_CATEGORY_NAMES[SLUG])}
        - heading "${DEMO_CATEGORY_NAMES[SLUG]}" [level=1]
        - paragraph: /^${PRODUCTS} · Precios con IVA incluido$/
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
          - list "${messages.Category.shopGroupLabel}":
            - listitem:
              - link /^.+:\s${PRODUCTS}$/:
                - /url: /^\/categoria\/${SLUG}\?tienda=\S+$/
        - region /^\d+ tiendas venden estos aceites$/
        - group "${messages.Category.sortLabel}":
          - list:
            - listitem:
              - link "${messages.Category.sortPriceAsc}":
                - /url: /categoria/${SLUG}
        - list:
          - listitem:
            - heading /DEMO Aceite .+/ [level=2]:
              - link /DEMO Aceite .+/:
                - /url: /^\/producto\/demo-aceite-.+$/
            - paragraph: /^${SHOPS}$/
            - list /^${SHOPS}$/:
              - listitem:
                - link /^${SHOP_LINK}/:
                  - /url: /^\/go\/\d+$/
      `,
    );

    // S20.5 (AC 7, 23, 43): at 1280 x 900 three cards are at least partly on the first screen; the count is the meta
    // line under the h1, said once with the VAT statement, and the toolbar draws none. The step sets its own window,
    // since the project's is 1280 x 720.
    await page.setViewportSize({ width: 1280, height: 900 });
    expect((await cards.nth(2).boundingBox())?.y ?? Infinity).toBeLessThan(900);
    await expect(page.getByTestId('category-toolbar').getByTestId('category-summary')).toHaveCount(0);
    await expect(page.getByText(/IVA incl\./u)).toHaveCount(0);

    // The snapshot is a subset, so the order and the absence are read here: the breadcrumb's last item is the current
    // page and no link, Precio leads the six groups and Tienda is last (#601 D-8, S17.7 AC 31), no link anywhere offers "all", the column shows no strip and no
    // "Borrar filtros", and at this width the phone sheet and its button are not displayed (S19.5 AC 37, 41).
    const breadcrumb = page.getByTestId('breadcrumb');
    await expect(breadcrumb.getByRole('link')).toHaveText([messages.Product.breadcrumbHome, DEMO_CATEGORY_NAMES['mantenimiento-del-coche']]);
    await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(DEMO_CATEGORY_NAMES[SLUG]);
    await expect(column.getByTestId('filter-group')).toHaveCount(6);
    expect(await column.getByTestId('filter-group').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-group')))).toEqual([
      'price',
      'brand',
      'viscosity',
      'volume',
      'acea',
      'shop',
    ]);
    await expect(page.getByRole('link', { name: /Todas las marcas|Cualquier/u })).toHaveCount(0);
    await expect(column.getByTestId('filter-remove-all')).toHaveCount(0);
    await expect(column).toBeVisible();
    await expect(sheet).toHaveCount(1);
    await expect(sheet).toBeHidden();
    await expect(sheetButton).toHaveCount(1);
    await expect(sheetButton).toBeHidden();

    // Unfiltered: the whole category, no "Borrar filtros", no note, no strip, and no option is the current choice.
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
    await expect(page.getByTestId('filter-note')).toHaveCount(0);
    await expect(strip).toHaveCount(0);
    await expect(column.locator('[aria-current="true"]')).toHaveCount(0);
    await expect(clearAll).toHaveCount(0);
    await expect(sheetButton).toHaveText(messages.Category.filtersLabel);

    // S19.7 (AC 1, 11, 22, 32, 59): with script, every card has a tick. Two ticks draw the tray, "2 de 3"; "Comparar"
    // opens "Cara a cara" with the focus on its title; Escape closes it and the focus is back on "Comparar". Nothing in
    // that window makes a request: the facts are in the page.
    const ticks = page.getByTestId('compare-tick');
    await expect(ticks).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
    const tray = page.getByTestId('compare-tray');
    const caption = page.getByTestId('compare-tray-caption');
    await expect(tray).toHaveCount(0);
    const requests: string[] = [];
    const onRequest = (request: { url: () => string }) => requests.push(request.url());
    page.on('request', onRequest);
    const pickedSlugs: string[] = [];
    for (const index of [0, 1]) {
      const box = cards.nth(index).getByRole('checkbox');
      pickedSlugs.push((await box.getAttribute('data-compare-tick')) ?? '');
      await box.check();
      await expect(cards.nth(index).getByTestId('compare-tick')).toHaveText(messages.Compare.tickLabelOn);
    }
    await expect(tray).toBeVisible();
    await expect(tray).toHaveAccessibleName(messages.Compare.trayName);
    await expect(caption).toHaveText(tc('trayCount', { count: 2 }));
    const openView = page.getByTestId('compare-open');
    await openView.click();
    const view = page.getByTestId('compare-view');
    await expect(view).toBeVisible();
    await expect(page.getByTestId('compare-view-title')).toBeFocused();
    await expect(view.getByTestId('compare-go')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await expect(openView).toBeFocused();
    page.off('request', onRequest);
    expect(requests).toEqual([]);

    // Choose 5W-30: the URL carries that one choice, three products are listed, and the note counts what was left out.
    await viscosity.getByRole('link', { name: /^5W-30, /u }).click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}\\?viscosidad=5w-30$`));
    await expect(cards).toHaveCount(AT_5W_30);
    await expect(page.getByTestId('category-summary')).toHaveText(t('metaCount', countArgs(AT_5W_30)));
    const note = page.getByTestId('filter-note');
    await expect(note).toHaveCount(1);
    await expect(note).toHaveText(
      t('filterLeftOutNote', {
        ...countArgs(DEMO_CATEGORY_COUNTS[SLUG] - HOLDING_A_VISCOSITY),
        what: messages.Category.filterDataName.viscosity,
      }),
    );
    // The chosen option is current and named as selected; the column's head offers "Borrar filtros"; the strip holds
    // that one chip and no "Borrar filtros" of its own (S19.5 AC 20, 21).
    const chosen = viscosity.getByTestId('filter-option').and(page.locator('[aria-current="true"]'));
    await expect(chosen).toHaveCount(1);
    await expect(chosen).toHaveAccessibleName(/Seleccionado/u);
    await expect(clearAll).toBeVisible();
    await expect(clearAll).toHaveText(messages.Category.filterRemoveAll);
    await expect(sheetButton).toHaveText(t('filtersButtonCount', { count: 1 }));
    await expect(strip).toHaveCount(1);
    await expect(chips).toHaveCount(1);
    await expect(chips).toHaveAccessibleName(t('filterRemoveLabel', { group: messages.Category.filterGroupName.viscosity, value: '5W-30' }));
    await expect(removeAll).toHaveCount(0);

    // S19.7 (AC 13, 16, 22): the filter link was a new page, and the picks came back: a picked card on this page is
    // ticked, the others count as off this list. Pressing every slot empties the tray (AC 24), so the steps below
    // run on the page as it was.
    let offList = 0;
    for (const slug of pickedSlugs) {
      const box = page.locator(`input[data-compare-tick="${slug}"]`);
      if ((await box.count()) === 0) offList += 1;
      else await expect(box).toBeChecked();
    }
    await expect(tray).toBeVisible();
    await expect(caption).toHaveText(
      offList === 0
        ? tc('trayCount', { count: 2 })
        : tc('trayJoin', { first: tc('trayCount', { count: 2 }), second: tc('trayOffList', { count: offList }) }),
    );
    const slots = page.getByTestId('compare-slot');
    await expect(slots).toHaveCount(2);
    await slots.first().click();
    await slots.first().click();
    await expect(tray).toHaveCount(0);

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
    await expect(page.getByTestId('category-summary')).toHaveText(t('metaCount', countArgs(brandCount)));

    // Two choices: the sheet's button counts them, brand counted; the brand is current in its group and named as selected.
    await expect(sheetButton).toHaveText(t('filtersButtonCount', { count: 2 }));
    await expect(sheetButton).toHaveAttribute('aria-label', t('filtersButtonLabel', { count: 2 }));
    const chosenBrand = brandGroup.getByTestId('filter-option').and(page.locator('[aria-current="true"]'));
    await expect(chosenBrand).toHaveCount(1);
    await expect(chosenBrand).toHaveAccessibleName(t('brandChipSelectedLabel', { brand: DEMO_OIL_BRAND.name, ...countArgs(brandCount) }));

    // The strip is outside the column, with two remove chips, brand first. Its own "Borrar filtros" is in the markup
    // with two choices and not displayed from 64rem, where the column's carries it: one visible remove-all (AC 21).
    await expect(column.getByTestId('filter-active')).toHaveCount(0);
    await expect(strip).toBeVisible();
    await expect(chips).toHaveCount(2);
    await expect(chips).toHaveText([DEMO_OIL_BRAND.name, '5W-30']);
    await expect(chips.first()).toHaveAccessibleName(t('filterRemoveLabel', { group: t('brandGroupName'), value: DEMO_OIL_BRAND.name }));
    await expect(chips.last()).toHaveAccessibleName(t('filterRemoveLabel', { group: messages.Category.filterGroupName.viscosity, value: '5W-30' }));
    await expect(removeAll).toHaveCount(1);
    await expect(removeAll).toBeHidden();
    await expect(column.getByTestId('filter-remove-all')).toHaveCount(0);
    await expect(clearAll).toBeVisible();
    await expect(page.getByRole('link', { name: messages.Category.filterRemoveAll, exact: true })).toHaveCount(1);

    // Borrar filtros: the bare URL, the whole category, no strip, no note, no "Borrar filtros", nothing current.
    await clearAll.click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}$`));
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
    await expect(page.getByTestId('filter-note')).toHaveCount(0);
    await expect(strip).toHaveCount(0);
    await expect(column.locator('[aria-current="true"]')).toHaveCount(0);
    await expect(clearAll).toHaveCount(0);
    await expect(sheetButton).toHaveText(messages.Category.filtersLabel);

    // S17.2: the per-litre sort, through the page's own sort links. The four demo oils that hold a volume lead, by the
    // exact ratio of their lowest price to their volume (Castrol 5W-30 4 L, Repsol 5W-30 4,5 L, Mobil 5W-30 4 L,
    // Shell 10W-40 5 L: tests/integration/importer-demo.test.ts reads these from the shipped feeds), each with its
    // figure; the twelve others follow, all listed, with no figure, and the note says why they are last.
    const perLitre = page.getByTestId('card-price-per-litre');
    const sortNote = page.getByTestId('category-sort-note');
    // S19.5 (AC 25, 29): the sort is a group of plain links, so pressing one is the whole action and needs no script.
    const sortGroup = page.getByRole('group', { name: messages.Category.sortLabel });
    const sortOptions = page.getByTestId('category-sort-option');
    const chooseSort = async (label: string) => {
      await sortGroup.getByRole('link', { name: label, exact: true }).click();
    };
    await expect(sortNote).toHaveCount(0);
    // AC 24: the switch offers exactly the four sorts of aceite-de-motor, in this order, and no other.
    await expect(sortOptions).toHaveText([
      messages.Category.sortPriceAsc,
      messages.Category.sortPricePerLitre,
      messages.Category.sortPriceDesc,
      messages.Category.sortName,
    ]);
    await chooseSort(messages.Category.sortPricePerLitre);
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}\\?orden=precio-litro$`));
    await expect(sortGroup.locator('[aria-current="true"]')).toHaveText(messages.Category.sortPricePerLitre);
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
    // The default sort's link is the clean address (AC 25).
    await chooseSort(messages.Category.sortPriceAsc);
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}$`));
    await expect(sortGroup.locator('[aria-current="true"]')).toHaveText(messages.Category.sortPriceAsc);
    await expect(sortNote).toHaveCount(0);
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);

    // S17.7 (AC 27, 30, 34, 35, 42, 46, 47): the hint gives the category's scale; a typed range is in the address alone,
    // narrows the list, is echoed in its fields and counts one selection; its chip takes it away.
    const priceFrom = column.getByTestId('filter-price-from');
    const priceTo = column.getByTestId('filter-price-to');
    await expect(column.getByTestId('filter-price-hint')).toHaveText(
      t('priceHint', {
        min: formatEuroCents(DEMO_OIL_PRICE_BOUNDS.minCents),
        max: formatEuroCents(DEMO_OIL_PRICE_BOUNDS.maxCents),
      }),
    );
    await priceFrom.fill(DEMO_OIL_PRICE_RANGE.from);
    await priceTo.fill(DEMO_OIL_PRICE_RANGE.to);
    await column.getByTestId('filter-price-apply').click();
    await expect(page).toHaveURL(
      new RegExp(`/categoria/${SLUG}\\?precio_desde=${DEMO_OIL_PRICE_RANGE.from}&precio_hasta=${DEMO_OIL_PRICE_RANGE.to}$`),
    );
    await expect(cards).toHaveCount(DEMO_OIL_PRICE_RANGE.count);
    await expect(page.getByTestId('category-summary')).toHaveText(t('metaCount', countArgs(DEMO_OIL_PRICE_RANGE.count)));
    await expect(chips).toHaveCount(1);
    await expect(chips).toHaveText(
      t('priceChip', {
        range: t('priceRange', { kind: 'both', from: DEMO_OIL_PRICE_RANGE.from, to: DEMO_OIL_PRICE_RANGE.to }),
      }),
    );
    await expect(priceFrom).toHaveValue(DEMO_OIL_PRICE_RANGE.from);
    await expect(priceTo).toHaveValue(DEMO_OIL_PRICE_RANGE.to);
    await expect(sheetButton).toHaveText(t('filtersButtonCount', { count: 1 }));
    await chips.click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}$`));
    await expect(cards).toHaveCount(DEMO_CATEGORY_COUNTS[SLUG]);
    await expect(strip).toHaveCount(0);
    await expect(priceFrom).toHaveValue('');
    await expect(priceTo).toHaveValue('');

    // S19.12 (AC 5, 25, 57): one press on the first shop card of the strip. The address carries that shop alone, the
    // card is current, the bar names it and offers "Ver todas las tiendas", and the button counts one selection.
    // S20.5 (AC 36, 37): the strip is a closed row on load, its cards hidden; a press on the row opens it.
    const shopStrip = page.getByTestId('category-shop-strip');
    const shopCard = page.getByTestId('category-shop-card').first();
    await expect(shopStrip.locator('details')).toHaveJSProperty('open', false);
    await expect(shopCard).toBeHidden();
    await shopStrip.getByTestId('category-shop-strip-title').click();
    await expect(shopStrip.locator('details')).toHaveJSProperty('open', true);
    await expect(shopCard).toBeVisible();
    const shopSlug = (await shopCard.getAttribute('data-shop')) ?? '';
    const shopName = /^(.+?):\s/u.exec((await shopCard.getAttribute('aria-label')) ?? '')?.[1] ?? '';
    expect(shopSlug).not.toBe('');
    expect(shopName).not.toBe('');
    await expect(page.getByTestId('category-shop-bar')).toHaveCount(0);
    await shopCard.click();
    await expect(page).toHaveURL(new RegExp(`/categoria/${SLUG}\\?tienda=${shopSlug}$`));
    const chosenCard = page.locator(`[data-testid="category-shop-card"][data-shop="${shopSlug}"]`);
    await expect(chosenCard).toHaveAttribute('aria-current', 'true');
    const bar = page.getByTestId('category-shop-bar');
    await expect(bar).toBeVisible();
    await expect(bar.locator('p')).toHaveText(t('shopBar', { shops: shopName }));
    await expect(bar.getByTestId('category-shop-bar-clear')).toHaveText(messages.Category.shopBarClear);
    await expect(sheetButton).toHaveText(t('filtersButtonCount', { count: 1 }));

    // US-17.9 (AC 12, 13, 14): on a phone the sheet is a modal dialog. Opening puts the focus on its title; Tab walks
    // its own controls, "Cerrar" first, and one Tab past the last leaves the focus on no control of the page behind;
    // Escape closes it and the focus is back on "Filtros". The number of Tabs comes
    // from the sheet's own controls, and every wait is on a focus state.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(sheetButton).toBeVisible();
    await sheetButton.click();
    await expect(sheet).toBeVisible();
    const sheetTitle = sheet.getByRole('heading', { level: 2, name: messages.Category.filtersLabel });
    await expect(sheetTitle).toBeFocused();
    const stops = await sheet.evaluate(
      (node) =>
        [...node.querySelectorAll('a[href], button, input:not([type="hidden"]), summary')].filter(
          (control) => control.getAttribute('tabindex') !== '-1' && control.checkVisibility(),
        ).length,
    );
    expect(stops).toBeGreaterThan(1);
    const focusedOnPage = page.locator(':focus');
    const focusedInSheet = sheet.locator(':focus');
    for (let step = 0; step < stops; step += 1) {
      await page.keyboard.press('Tab');
      await expect(focusedInSheet).toHaveCount(1);
    }
    await page.keyboard.press('Tab');
    await expect(focusedOnPage).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(sheetButton).toBeFocused();

    // S20.5 (AC 1, 36): on the bare listing at 390 x 844 the first card's name, its best-price row and its shop are
    // inside the first screen, and the strip is its closed row with no card shown. The window is set here.
    await page.goto(`/categoria/${SLUG}`);
    await page.setViewportSize({ width: 390, height: 844 });
    const firstCard = cards.first();
    const bestRow = firstCard.getByTestId('offer-row').first();
    for (const part of [firstCard.getByTestId('card-title'), bestRow, bestRow.getByTestId('offer-shop'), bestRow.getByTestId('offer-price')]) {
      const box = await part.boundingBox();
      expect(box, 'the part is drawn').not.toBeNull();
      expect((box?.y ?? Infinity) + (box?.height ?? 0)).toBeLessThanOrEqual(844);
    }
    await expect(page.getByTestId('category-shop-strip-title')).toBeVisible();
    await expect(page.getByTestId('category-shop-card').first()).toBeHidden();
  });
});
