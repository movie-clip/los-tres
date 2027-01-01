import { expect, test, type Locator } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { DEMO_SHARED, DEMO_SHOP_HOSTS, DEMO_SHOPS } from '../fixtures/demo';
import { icuPlural } from '../support/messages';
import { aria, expectSmoke, PRODUCTS, SHOPS } from '../support/smoke';

// S5.4 (US-5.4) against the Compose stack, demo data after one import: the smoke test of the results page and
// journey J1. The privacy proof (ACs 31 and 32) is search-privacy.spec.ts. S17.8 (AC 65) adds to J1 the filtered
// search: a shop and a sort chosen by their links, a brand that leaves nothing, and the link that clears it.

const MANY = 'filtro';

const tCategory = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });

// The demo data of S17.8's J1 (read from the feeds, not run by the author): no product of Tienda Demo Cuatro is a
// Purflux, and both match "filtro", so shop first and then brand leaves nothing while each alone leaves some.
const EMPTY_SHOP = DEMO_SHOPS[3];
const EMPTY_BRAND = { name: 'Purflux', slug: 'purflux' } as const;
// SEARCH_PAGE_SIZE (src/server/catalogue/search-choice.ts), not imported: that module reaches the admin rules.
const PAGE_SIZE = 24;

// US-19.6: a card lists its shops, each a link named "Ir a la tienda {shop}" (the cheapest) or "Ver {shop}".
const SHOP_LINK = `(?:${messages.Category.shopLinkBestName.split('{shopName}')[0]}|${messages.Category.shopLinkOtherName.split('{shopName}')[0]})\\S`;

/** Any shop link of the product page: its accessible name is Product.goToShop with a shop in place of {shopName}. */
const GO_TO_SHOP = new RegExp(`^${messages.Product.goToShop.split('{shopName}')[0]}\\S`);

const url = (term: string, page?: number) =>
  `/buscar?q=${encodeURIComponent(term)}${page === undefined ? '' : `&pagina=${page}`}`;

const productHref = (slug: string) => `/producto/${slug}`;

// #339 (0006 rules 11 and 12): the smoke test of the search page family and journey J1.
test.describe('search smoke and journey (#339)', () => {
  test('S4 smoke: the results page answers 200, its main region matches and the console is clean', async ({ page }) => {
    await expectSmoke(
      page,
      url(MANY),
      aria`
        - heading "${messages.Search.heading}" [level=1]
        - search:
          - searchbox "${messages.Search.fieldLabel}": ${MANY}
          - button "${messages.Search.button}"
        - paragraph: /${PRODUCTS} para «${MANY}» · Página 1 de \d+/
        - list:
          - listitem:
            - heading /DEMO Filtro .+/ [level=2]:
              - link /DEMO Filtro .+/:
                - /url: /^\/producto\/demo-filtro-.+$/
            - paragraph: /^${SHOPS}$/
            - list /^${SHOPS}$/:
              - listitem:
                - link /^${SHOP_LINK}/:
                  - /url: /^\/go\/\d+$/
        - navigation "${messages.Category.paginationLabel}":
          - link "${messages.Category.nextPage}":
            - /url: ${url(MANY, 2)}
      `,
    );

    // S20.5 (AC 5): at 390 x 844 the first card's name and its best-price row, with its shop, are inside the first
    // screen. The step sets its own window, since the project's is 1280 x 720.
    await page.setViewportSize({ width: 390, height: 844 });
    const firstCard = page.getByTestId('category-card').first();
    const bestRow = firstCard.getByTestId('offer-row').first();
    for (const part of [firstCard.getByTestId('card-title'), bestRow, bestRow.getByTestId('offer-shop'), bestRow.getByTestId('offer-price')]) {
      const box = await part.boundingBox();
      expect(box, 'the part is drawn').not.toBeNull();
      expect((box?.y ?? Infinity) + (box?.height ?? 0)).toBeLessThanOrEqual(844);
    }
  });

  test('J1: search, the product page with its offers cheapest first, and the click-out to the shop', async ({
    page,
    context,
  }) => {
    const [cheaper, dearer] = DEMO_SHARED.offers;
    // The price as the page writes it: cents formatted with a decimal comma, the euro sign after U+00A0.
    const price = (cents: number) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}\\s€`;

    // Every request to /go/ from the first load on: the only one allowed is the click's.
    const goRequests: { url: string; referer: string | undefined }[] = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/go/')) {
        void req.headerValue('referer').then((referer) => goRequests.push({ url: req.url(), referer: referer ?? undefined }));
      }
    });

    // S17.8 (AC 65): the filtered search, no car. The viewport is the project's Desktop Chrome, 1280 wide: the column
    // is the visible render of the panel, so every panel query is scoped to it; the strip is outside it.
    const column = page.getByTestId('filter-column');
    const shopGroup = column.locator('[data-testid="filter-group"][data-group="shop"]');
    const brandGroup = column.locator('[data-testid="filter-group"][data-group="brand"]');
    const chips = page.getByTestId('filter-active-remove');
    const cards = page.getByTestId('category-card');
    const summary = page.getByTestId('search-summary');
    const field = page.getByTestId('search-panel').getByRole('searchbox', { name: messages.Search.fieldLabel });
    const sortGroup = page.getByRole('group', { name: messages.Category.sortLabel });
    const summaryOf = (count: number) => icuPlural(messages.Search.summary, count).replace('{term}', MANY);
    /** The count an option's accessible name gives ("Tienda Demo Cuatro: 18 productos"). */
    const optionCount = async (option: Locator) => {
      const named = /:\s(\d+) productos?$/u.exec((await option.getAttribute('aria-label')) ?? '');
      expect(named, 'the option names its count').not.toBeNull();
      return Number(named?.[1]);
    };

    await page.goto(url(MANY));
    await expect(chips).toHaveCount(0);
    await expect(sortGroup.locator('[aria-current="true"]')).toHaveText(messages.Category.sortPriceAsc);
    const allCount = Number(/^(\d+)/u.exec(await summary.innerText())?.[1]);
    expect(allCount, 'the term has several pages of products').toBeGreaterThan(PAGE_SIZE);

    // A shop chosen by its option: the address carries it, the list is that shop's products only, the term stays in
    // the field and the strip holds the shop's remove chip.
    const shopOption = shopGroup.getByTestId('filter-option').filter({ hasText: EMPTY_SHOP.name });
    await expect(shopOption).toHaveCount(1);
    const shopCount = await optionCount(shopOption);
    expect(shopCount).toBeGreaterThan(0);
    expect(shopCount).toBeLessThan(allCount);
    await shopOption.click();
    await expect(page).toHaveURL(new RegExp(`/buscar\\?q=${MANY}&tienda=${EMPTY_SHOP.slug}$`));
    await expect(summary).toContainText(summaryOf(shopCount));
    await expect(cards).toHaveCount(Math.min(shopCount, PAGE_SIZE));
    await expect(field).toHaveValue(MANY);
    await expect(chips).toHaveCount(1);
    await expect(chips).toHaveAccessibleName(messages.Search.shopRemoveLabel.replace('{shop}', EMPTY_SHOP.name));

    // A sort chosen by its link: the address adds it after the shop, the shop and the term stay, the same products
    // are listed (a sort changes nothing but the order).
    const titles = async () => (await page.getByTestId('card-title').allTextContents()).map((text) => text.trim());
    const byPrice = await titles();
    await sortGroup.getByRole('link', { name: messages.Category.sortPriceDesc, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/buscar\\?q=${MANY}&tienda=${EMPTY_SHOP.slug}&orden=precio-desc$`));
    await expect(sortGroup.locator('[aria-current="true"]')).toHaveText(messages.Category.sortPriceDesc);
    await expect(summary).toContainText(summaryOf(shopCount));
    await expect(chips).toHaveCount(1);
    expect((await titles()).sort()).toEqual([...byPrice].sort());

    // A brand no product of that shop has: the shop was chosen first, so the group still offers the brand (brand
    // counts do not follow the shop). Nothing is left: no cards, no count, the panel and both chips stay, the term
    // stays in the field, and the card says so.
    const brandOption = brandGroup.getByTestId('filter-option').filter({ hasText: EMPTY_BRAND.name });
    await expect(brandOption).toHaveCount(1);
    await brandOption.click();
    await expect(page).toHaveURL(
      new RegExp(`/buscar\\?q=${MANY}&marca=${EMPTY_BRAND.slug}&tienda=${EMPTY_SHOP.slug}&orden=precio-desc$`),
    );
    await expect(page.getByTestId('category-empty')).toContainText(messages.Search.filterEmptyHeading);
    await expect(cards).toHaveCount(0);
    await expect(summary).toHaveCount(0);
    await expect(field).toHaveValue(MANY);
    await expect(chips).toHaveText([EMPTY_BRAND.name, EMPTY_SHOP.name]);
    await expect(chips.first()).toHaveAccessibleName(
      tCategory('filterRemoveLabel', { group: tCategory('brandGroupName'), value: EMPTY_BRAND.name }),
    );
    await expect(chips.last()).toHaveAccessibleName(messages.Search.shopRemoveLabel.replace('{shop}', EMPTY_SHOP.name));
    await expect(shopGroup.locator('[aria-current="true"]')).toHaveCount(1);
    await expect(brandGroup.locator('[aria-current="true"]')).toHaveCount(1);

    // S20.8 (AC 25, 26): the card names both filters as removal links, brand then shop, inside the card. Following
    // the brand's removes the brand only: the term, the shop and the sort stay, and the shop's products are back.
    const removals = page.getByTestId('category-empty').getByTestId('filter-empty-remove');
    await expect(removals).toHaveText([
      tCategory('filterRemoveLabel', { group: tCategory('brandGroupName'), value: EMPTY_BRAND.name }),
      messages.Search.shopRemoveLabel.replace('{shop}', EMPTY_SHOP.name),
    ]);
    await removals.first().click();
    await expect(page).toHaveURL(new RegExp(`/buscar\\?q=${MANY}&tienda=${EMPTY_SHOP.slug}&orden=precio-desc$`));
    await expect(summary).toContainText(summaryOf(shopCount));
    await expect(chips).toHaveCount(1);

    // The brand again, back to the empty card.
    await brandOption.click();
    await expect(page.getByTestId('category-empty')).toContainText(messages.Search.filterEmptyHeading);

    // The card's link clears the brand and the shop and keeps the term and the sort: the whole list is back.
    await page.getByTestId('category-empty-action').click();
    await expect(page).toHaveURL(new RegExp(`/buscar\\?q=${MANY}&orden=precio-desc$`));
    await expect(summary).toContainText(summaryOf(allCount));
    await expect(cards).toHaveCount(PAGE_SIZE);
    await expect(chips).toHaveCount(0);
    await expect(field).toHaveValue(MANY);
    await expect(sortGroup.locator('[aria-current="true"]')).toHaveText(messages.Category.sortPriceDesc);

    // Search from the home form by the shared EAN, and open the one result.
    await page.goto('/');
    // S19.4: with script the home field is the live panel's combobox; asserting it waits for hydration.
    await page.getByRole('combobox', { name: messages.Home.searchLabel }).fill(DEMO_SHARED.ean);
    await page.getByRole('main').getByRole('button', { name: messages.Home.searchButton }).click();
    await expect(page).toHaveURL(new RegExp(`/buscar\\?q=${DEMO_SHARED.ean}$`));
    await page.getByRole('link', { name: DEMO_SHARED.title, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${productHref(DEMO_SHARED.slug)}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DEMO_SHARED.title);
    const productUrl = page.url();

    // Both shops, cheapest first, each with its price, and no shipping wording (money guardrail).
    const rows = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: GO_TO_SHOP }) });
    await expect(rows).toHaveCount(DEMO_SHARED.offers.length);
    await expect(rows.nth(0)).toHaveText(new RegExp(`${cheaper.shopName}.*${price(cheaper.priceCents)}`));
    await expect(rows.nth(1)).toHaveText(new RegExp(`${dearer.shopName}.*${price(dearer.priceCents)}`));
    expect(cheaper.priceCents).toBeLessThan(dearer.priceCents);
    await expect(page.getByRole('main')).not.toContainText(/env[ií]o/i);

    // No /go request on load, hover or focus of the offer links: they are not prefetched.
    await page.waitForLoadState('networkidle');
    const links = page.getByRole('link', { name: GO_TO_SHOP });
    for (let index = 0; index < DEMO_SHARED.offers.length; index += 1) {
      await links.nth(index).hover();
      await links.nth(index).focus();
    }
    await page.waitForLoadState('networkidle');
    expect(goRequests).toEqual([]);

    // The click on the cheaper offer is the one /go request; the browser follows it to that shop with the
    // product page as Referer, and no cookie is set. The shop host is reserved and never resolves.
    const shopRequest = page.waitForRequest((req) => new URL(req.url()).hostname === DEMO_SHOP_HOSTS[1]);
    await links.nth(0).click();
    await shopRequest;
    expect(goRequests).toHaveLength(1);
    expect(goRequests[0].referer).toBe(productUrl);
    expect(await context.cookies()).toEqual([]);
  });
});
