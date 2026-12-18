import { expect, test, type Locator } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { BEST_LINE_ID } from '../../src/components/best-price-bar';
import { DEMO_BOSCH, DEMO_CATEGORY_NAMES, DEMO_SHARED, DEMO_SIMILAR } from '../fixtures/demo';
import { FIXED_CATEGORY_TREE } from '../../src/db/category-tree';
import { formatEuroCents } from '../../src/server/money';
import { DATE, aria, expectSmoke, PRICE } from '../support/smoke';

const path = (slug: string) => `/producto/${slug}`;

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
/** A string as an ARIA-template regex source: escaped, and a space or U+00A0 matches either (a price holds one). */
const source = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`).replace(/[  ]/g, String.raw`\s`);
/** A message with markup tags, as the text a visitor reads: the tags only wrap their words. */
const MARK = '§';
const marked = (chunks: string) => `${MARK}${chunks}${MARK}`;
/** The spread sentence cut at its amount: the words before, the amount (a strong node), the words after. */
const spreadParts = (cents: number) => {
  const [before, amount, after] = t.markup('spread', { saving: formatEuroCents(cents), amount: marked }).split(MARK);
  return { before: before.trim(), amount: source(amount), after: after.trim() };
};
/** The "Desde" fact cut at its price: the price (a strong node), then the shop's words. */
const fromParts = (priceCents: number, shopName: string) => {
  const [, price, rest] = t.markup('factFromValue', { amount: formatEuroCents(priceCents), shopName, price: marked }).split(MARK);
  return { price: source(price), rest: rest.trim() };
};
/** A line that is dearer than the cheapest: its name, its price and the spoken difference. */
const dearerLine = (shopName: string, priceCents: number, lowestCents: number) =>
  `${source(shopName)} ${PRICE} ${source(t('differenceSpoken', { amount: formatEuroCents(priceCents - lowestCents) }))}`;

/** The note under the lines, whatever the age of the oldest price is: the page's own tiers, as regex sources. */
function noteSource(count: number): string {
  const age = [
    source(t('ageNow')),
    source(t('ageMinutes', { count: 7 })).replace('7', String.raw`\d+`),
    source(t('ageHours', { count: 7 })).replace('7', String.raw`\d+`),
    source(messages.Product.ageDate.split('{')[0]) + DATE,
  ].join('|');
  return source(t('note', { count, age: 'EDAD' })).replace('EDAD', `(?:${age})`);
}

/** The link of one shop line: the one /go anchor, with today's attributes (no target, no noreferrer). */
async function expectPlainGoAnchor(link: Locator, shopName: string) {
  await expect(link).toHaveAttribute('href', /^\/go\/\d+$/);
  await expect(link).toHaveAttribute('rel', 'sponsored nofollow');
  expect(await link.getAttribute('target')).toBeNull();
  await expect(link).toHaveAccessibleName(t('goToShop', { shopName }));
}

// #339 (0006 rule 11): the smoke test of the product page family. S19.13 (AC 58, D-12 A7): the one test visits two
// demo products in place, at a desktop window and then at a phone width with script. The shared-EAN product has
// two shops (the best line, the spread and "Desde"); Bosch OF-3897 has three shops and its one similar product
// below the description, and is the one the phone bar is read on.
test.describe('product smoke (#339)', () => {
  test('S3 smoke: the shared-EAN product answers 200, its main region matches and the console is clean', async ({
    page,
  }) => {
    const [first, second] = DEMO_SHARED.offers;
    const spread = spreadParts(second.priceCents - first.priceCents);
    const from = fromParts(first.priceCents, first.shopName);
    await expectSmoke(
      page,
      path(DEMO_SHARED.slug),
      aria`
        - note: ${JSON.stringify(messages.DemoNotice.body)}
        - navigation "${messages.Product.breadcrumbLabel}":
          - list:
            - listitem:
              - link "${messages.Product.breadcrumbHome}":
                - /url: /
            - listitem:
              - link "${DEMO_CATEGORY_NAMES[FIXED_CATEGORY_TREE.slug]}":
                - /url: /categoria/${FIXED_CATEGORY_TREE.slug}
            - listitem:
              - link "${DEMO_CATEGORY_NAMES[DEMO_SHARED.categorySlug]}":
                - /url: /categoria/${DEMO_SHARED.categorySlug}
            - listitem: ${JSON.stringify(DEMO_SHARED.title)}
        - text: ${DEMO_SHARED.brand}
        - heading "${DEMO_SHARED.title}" [level=1]
        - term: ${messages.Product.factFrom}
        - definition:
          - strong: /${from.price}/
          - text: ${JSON.stringify(from.rest)}
        - term: ${messages.Product.partNumber}
        - definition: ${DEMO_SHARED.partNumber}
        - term: ${messages.Product.ean}
        - definition: "${DEMO_SHARED.ean}"
        - region "${messages.Product.offersHeading}":
          - heading "${messages.Product.offersHeading}" [level=2]
          - text: ${t('shopCount', { count: 2 })}
          - paragraph:
            - text: ${JSON.stringify(spread.before)}
            - strong: /${spread.amount}/
            - text: ${JSON.stringify(spread.after)}
          - list:
            - listitem:
              - text: /${first.shopName} ${messages.Product.cheapestTag} ${PRICE}/
              - link "${t('goToShop', { shopName: first.shopName })}":
                - /url: /^\/go\/\d+$/
            - listitem:
              - text: /${dearerLine(second.shopName, second.priceCents, first.priceCents)}/
              - link "${t('goToShop', { shopName: second.shopName })}":
                - /url: /^\/go\/\d+$/
          - paragraph: /${noteSource(2)}/
        - heading "${messages.Product.descriptionHeading}" [level=2]
      `,
    );

    // The block's own parts, by the testids the other specs and the story keep: one row per line, the tag on the
    // cheapest only, the price a number the browser can read, and one plain /go anchor in each row.
    const rows = page.getByTestId('offer-row');
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('shops-count')).toHaveText(t('shopCount', { count: 2 }));
    await expect(page.getByTestId('best-price')).toHaveCount(1);
    await expect(rows.nth(0).getByTestId('best-price')).toHaveText(messages.Product.cheapestTag);
    await expect(rows.nth(1).getByTestId('best-price')).toHaveCount(0);
    await expect(rows.getByTestId('offer-shop')).toHaveText([first.shopName, second.shopName]);
    await expect(rows.nth(0).getByTestId('offer-price')).toHaveAttribute('value', String(first.priceCents));
    await expect(rows.nth(1).getByTestId('offer-price')).toHaveAttribute('value', String(second.priceCents));
    for (const [index, offer] of DEMO_SHARED.offers.entries()) {
      await expect(rows.nth(index).locator('a')).toHaveCount(1);
      await expectPlainGoAnchor(rows.nth(index).getByTestId('offer-go'), offer.shopName);
    }
    // The old summary ids are retired and not reused (06-design § Shared decisions).
    await expect(page.getByTestId('shop-line')).toHaveCount(0);
    await expect(page.getByTestId('shop-count')).toHaveCount(0);
    // The breadcrumb ends at the product: its title, the current page, not a link.
    const current = page.getByTestId('breadcrumb').locator('[aria-current="page"]');
    await expect(current).toHaveText(DEMO_SHARED.title);
    await expect(page.getByTestId('breadcrumb').getByRole('link')).toHaveCount(3);
    // The card draws the facts as a list on a wide window, and its compact disclosure is not drawn.
    await expect(page.getByTestId('product-facts-toggle')).toBeHidden();
    // No other product of the brand in its category, so no block at all: no heading, no empty list.
    await expect(page.getByRole('heading', { name: messages.Product.similarHeading })).toHaveCount(0);

    // US-20.7 (ACs 2, 3, 4, 16, 18), at the desktop window: the one h1 is the title block's, outside the card, and
    // larger than the best price; every shop button's label is one line and the buttons share one width. Elements
    // are compared with each other, never with a pixel figure (fonts differ between machines).
    await expect(page.locator('main h1')).toHaveCount(1);
    await expect(page.getByTestId('product-card').locator('h1')).toHaveCount(0);
    await expect(page.getByTestId('product-title').locator('h1')).toHaveText(DEMO_SHARED.title);
    const sizes = await page.evaluate(() => ({
      title: parseFloat(getComputedStyle(document.querySelector('main h1')!).fontSize),
      price: parseFloat(getComputedStyle(document.querySelector('[data-testid="best-price"]')!.closest('div')!.querySelector('[data-testid="offer-price"]')!).fontSize),
    }));
    expect(sizes.title).toBeGreaterThan(sizes.price);
    const buttons = await page.getByTestId('offer-go').evaluateAll((links) =>
      links.map((link) => {
        const label = link.firstElementChild as HTMLElement;
        return {
          width: link.getBoundingClientRect().width,
          labelHeight: label.getBoundingClientRect().height,
          lineHeight: parseFloat(getComputedStyle(label).lineHeight),
        };
      }),
    );
    expect(buttons).toHaveLength(DEMO_SHARED.offers.length);
    for (const button of buttons) {
      expect(Math.abs(button.width - buttons[0].width)).toBeLessThan(1);
      expect(button.labelHeight).toBeLessThan(button.lineHeight * 1.5);
    }

    const neighbour = DEMO_SIMILAR.neighbour;
    // The row: the reference, "Desde" with the lowest price, and the chip counting shops (not offers).
    const neighbourText = source(
      [
        messages.Category.specRef.replace('{partNumber}', DEMO_BOSCH.partNumber),
        `${messages.Category.priceFrom} ${formatEuroCents(neighbour.lowestPriceCents)}`,
        t('shopCount', { count: neighbour.shopCount }),
      ].join(' '),
    );
    const [best, middle, dearest] = DEMO_SIMILAR.offers;
    const similarSpread = spreadParts(DEMO_SIMILAR.savingCents);
    await expectSmoke(
      page,
      path(DEMO_SIMILAR.slug),
      aria`
        - heading "${DEMO_SIMILAR.title}" [level=1]
        - region "${messages.Product.offersHeading}":
          - heading "${messages.Product.offersHeading}" [level=2]
          - text: ${t('shopCount', { count: DEMO_SIMILAR.shopCount })}
          - paragraph:
            - text: ${JSON.stringify(similarSpread.before)}
            - strong: /${similarSpread.amount}/
            - text: ${JSON.stringify(similarSpread.after)}
          - list:
            - listitem:
              - text: /${best.shopName} ${messages.Product.cheapestTag} ${PRICE}/
            - listitem:
              - text: /${dearerLine(middle.shopName, middle.priceCents, best.priceCents)}/
            - listitem:
              - text: /${dearerLine(dearest.shopName, dearest.priceCents, best.priceCents)}/
        - heading "${messages.Product.descriptionHeading}" [level=2]
        - region "${messages.Product.similarHeading}":
          - heading "${messages.Product.similarHeading}" [level=2]
          - list "${messages.Product.similarHeading}":
            - listitem:
              - text: ${DEMO_SIMILAR.brand}
              - heading "${neighbour.title}" [level=3]:
                - link "${neighbour.title}":
                  - /url: /producto/${neighbour.slug}
              - text: /${neighbourText}/
      `,
    );
    await expect(page.getByTestId('offer-row')).toHaveCount(DEMO_SIMILAR.shopCount);
    await expect(page.getByTestId('best-price')).toHaveCount(1);
    await expect(page.getByTestId('shop-line')).toHaveCount(0);
    await expect(page.getByTestId('shop-count')).toHaveCount(0);
    // One row for the one similar product, and a link to it only, never a link to a shop.
    await expect(page.getByRole('region', { name: messages.Product.similarHeading }).getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('region', { name: messages.Product.similarHeading }).locator('a[href^="/go/"]')).toHaveCount(0);

    // The phone, with script (AC 36 to 43): the same product at 390 px. The card's facts sit behind its one
    // disclosure; the bar is in no one's way while the first best line is in view, and takes its place once
    // that line has gone above the window, with the very link of the line, and leaves when it is back.
    await page.setViewportSize({ width: 390, height: 844 });
    await expectSmoke(
      page,
      path(DEMO_SIMILAR.slug),
      aria`
        - heading "${DEMO_SIMILAR.title}" [level=1]
        - region "${messages.Product.offersHeading}":
          - heading "${messages.Product.offersHeading}" [level=2]
      `,
    );
    await expect(page.getByTestId('product-facts-toggle')).toBeVisible();
    // US-20.7 ACs 22, 23: on a phone no breadcrumb crumb is led by a separator (each chevron ends the crumb before
    // it), and the current crumb is not drawn but is still in the page as the current page.
    const crumbs = await page.getByTestId('breadcrumb').locator('li').evaluateAll((items) =>
      items.map((item) => ({
        before: getComputedStyle(item, '::before').content,
        width: item.getBoundingClientRect().width,
        current: item.querySelector('[aria-current="page"]') !== null,
      })),
    );
    expect(crumbs.length).toBeGreaterThan(1);
    for (const crumb of crumbs) expect(crumb.before).toBe('none');
    expect(crumbs.filter((crumb) => crumb.current)).toHaveLength(1);
    expect(crumbs.find((crumb) => crumb.current)?.width).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('breadcrumb').locator('[aria-current="page"]')).toHaveText(DEMO_SIMILAR.title);
    const line = page.locator(`#${BEST_LINE_ID}`);
    await expect(line).toHaveCount(1);
    const lineHref = await line.getByTestId('offer-go').getAttribute('href');
    const bar = page.getByTestId('best-price-bar');
    await expect(bar).toHaveCount(1);
    await expect(bar).toHaveAttribute('data-shown', 'false');
    await expect(bar).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar).toHaveAttribute('data-shown', 'true');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText(t('barCaption', { shopName: best.shopName }));
    await expect(bar).toContainText(new RegExp(source(formatEuroCents(best.priceCents))));
    const barLink = page.getByTestId('best-price-bar-go');
    await expect(barLink).toHaveAttribute('href', lineHref ?? '');
    await expectPlainGoAnchor(barLink, best.shopName);
    await line.scrollIntoViewIfNeeded();
    await expect(bar).toHaveAttribute('data-shown', 'false');
    await expect(bar).toBeHidden();
  });
});
