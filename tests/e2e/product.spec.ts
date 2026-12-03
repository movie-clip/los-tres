import { expect, test } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { DEMO_BOSCH, DEMO_CATEGORY_NAMES, DEMO_SHARED, DEMO_SIMILAR } from '../fixtures/demo';
import { FIXED_CATEGORY_TREE } from '../../src/db/category-tree';
import { formatEuroCents } from '../../src/server/money';
import { DATE, aria, expectSmoke, PRICE } from '../support/smoke';

const path = (slug: string) => `/producto/${slug}`;

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
/** A string as an ARIA-template regex source: escaped, and a space or U+00A0 matches either (a price holds one). */
const source = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`).replace(/[  ]/g, String.raw`\s`);

// #339 (0006 rule 11): the smoke test of the product page family. S17.3 (AC 51, D-34): the one test now visits two
// demo products, the shared-EAN one (two shops: the saving line, and no similar block) and Bosch OF-3897 (three
// shops: the saving line, and its one similar product below the description).
test.describe('product smoke (#339)', () => {
  test('S3 smoke: the shared-EAN product answers 200, its main region matches and the console is clean', async ({
    page,
  }) => {
    const [first, second] = DEMO_SHARED.offers;
    const sharedSaving = source(
      t('savingLine', { count: 2, saving: formatEuroCents(second.priceCents - first.priceCents) }),
    );
    await expectSmoke(
      page,
      path(DEMO_SHARED.slug),
      aria`
        - note: ${JSON.stringify(messages.DemoNotice.body)}
        - navigation "${messages.Product.breadcrumbLabel}":
          - list:
            - listitem:
              - link "${DEMO_CATEGORY_NAMES[FIXED_CATEGORY_TREE.slug]}":
                - /url: /categoria/${FIXED_CATEGORY_TREE.slug}
            - listitem:
              - link "${DEMO_CATEGORY_NAMES[DEMO_SHARED.categorySlug]}":
                - /url: /categoria/${DEMO_SHARED.categorySlug}
        - heading "${DEMO_SHARED.title}" [level=1]
        - term: ${messages.Product.partNumber}
        - definition: ${DEMO_SHARED.partNumber}
        - term: ${messages.Product.ean}
        - definition: "${DEMO_SHARED.ean}"
        - text: /${messages.Category.priceFrom} ${PRICE}/
        - paragraph: /${sharedSaving}/
        - paragraph: ${messages.Product.vatIncluded}
        - heading "${messages.Product.offersHeading}" [level=2]
        - list:
          - listitem:
            - text: /${first.shopName} ${messages.Product.bestPrice} ${PRICE} Actualizado el ${DATE}/
            - link "${messages.Product.goToShop.replace('{shopName}', first.shopName)}":
              - /url: /^\/go\/\d+$/
          - listitem:
            - text: /${second.shopName} ${PRICE} Actualizado el ${DATE}/
            - link "${messages.Product.goToShop.replace('{shopName}', second.shopName)}":
              - /url: /^\/go\/\d+$/
        - heading "${messages.Product.descriptionHeading}" [level=2]
      `,
    );
    // The line replaced the shops chip, and nothing else of the page is a count of shops (AC 1, 2).
    await expect(page.getByTestId('shop-line')).toHaveCount(1);
    await expect(page.getByTestId('shop-count')).toHaveCount(0);
    // No other product of the brand in its category, so no block at all: no heading, no empty list (AC 23, 27).
    await expect(page.getByRole('heading', { name: messages.Product.similarHeading })).toHaveCount(0);

    const neighbour = DEMO_SIMILAR.neighbour;
    // The row: the reference, "Desde" with the lowest price, and the chip counting shops (not offers).
    const neighbourText = source(
      [
        messages.Category.specRef.replace('{partNumber}', DEMO_BOSCH.partNumber),
        `${messages.Category.priceFrom} ${formatEuroCents(neighbour.lowestPriceCents)}`,
        t('shopCount', { count: neighbour.shopCount }),
      ].join(' '),
    );
    const similarSaving = source(t('savingLine', { count: DEMO_SIMILAR.shopCount, saving: formatEuroCents(DEMO_SIMILAR.savingCents) }));
    await expectSmoke(
      page,
      path(DEMO_SIMILAR.slug),
      aria`
        - heading "${DEMO_SIMILAR.title}" [level=1]
        - text: /${messages.Category.priceFrom} ${PRICE}/
        - paragraph: /${similarSaving}/
        - heading "${messages.Product.offersHeading}" [level=2]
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
    await expect(page.getByTestId('shop-line')).toHaveCount(1);
    await expect(page.getByTestId('shop-count')).toHaveCount(0);
    // One row for the one similar product, and a link to it only, never a link to a shop (AC 36).
    await expect(page.getByRole('region', { name: messages.Product.similarHeading }).getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('region', { name: messages.Product.similarHeading }).locator('a[href^="/go/"]')).toHaveCount(0);
  });
});
