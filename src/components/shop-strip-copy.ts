import { countArgs, formatCount } from '@/i18n/count';
import { LOCALE } from '@/i18n/locale';
import type { CategoryShop } from '@/server/catalogue/shop-strip';

import type { ShopBarView } from './ShopBar';
import type { ShopCardView, ShopStripView } from './ShopStrip';

/** The Category messages the strip and the bar read, as the page's `getTranslations('Category')` gives them. */
export type ShopStripTranslator = (
  key:
    | 'shopStripTitleOil'
    | 'shopStripTitle'
    | 'shopStripHint'
    | 'shopCardProducts'
    | 'shopCardWins'
    | 'shopCardLabel'
    | 'shopCardSelectedLabel'
    | 'shopBar'
    | 'shopBarRest'
    | 'shopBarClear',
  values?: Record<string, string | number>,
) => string;

/** How many chosen shops the bar names before it says "y N más" (AC 25, F-4). */
const BAR_NAMES = 4;

/** The chosen slugs of the list, in its order. */
export function chosenShops(shops: readonly CategoryShop[]): string[] {
  return shops.filter((shop) => shop.chosen).map((shop) => shop.slug);
}

/**
 * The chosen shops after a press on one shop (05-design D11): added when it is not chosen, removed when it is.
 * A chosen shop at 0 stays in the set. Sorted by code unit, the order the listing builder writes.
 */
export function toggledShops(shops: readonly CategoryShop[], slug: string): string[] {
  const chosen = chosenShops(shops);
  return (chosen.includes(slug) ? chosen.filter((other) => other !== slug) : [...chosen, slug]).sort();
}

/**
 * The strip (S19.12, 03-ux § 3, § 6): one card per shop of the list (productCount above 0), in the reader's
 * order, drawn only with two cards or more (AC 12, D10). Every string is finished here and every count is
 * written by `formatCount`/`countArgs` (AC 46). `oil` is whether the category's filter set is engine oil,
 * which the page reads from the loader; `initials` is the card lines' tile rule, which the page passes;
 * `shopsHref` is the listing with these chosen shops, the other selections, the sort and the car kept and the
 * page dropped.
 */
export function shopStripView(
  t: ShopStripTranslator,
  shops: readonly CategoryShop[],
  options: { oil: boolean; initials: (name: string) => string; shopsHref: (slugs: readonly string[]) => string },
): ShopStripView | null {
  const listed = shops.filter((shop) => shop.productCount > 0);
  if (listed.length < 2) return null;
  const cards = listed.map((shop): ShopCardView => {
    const products = t('shopCardProducts', countArgs(shop.productCount));
    const values = { shop: shop.name, products, wins: shop.cheapestCount, winsText: formatCount(shop.cheapestCount) };
    return {
      key: shop.slug,
      href: options.shopsHref(toggledShops(shops, shop.slug)),
      name: shop.name,
      initials: options.initials(shop.name),
      products,
      wins:
        shop.cheapestTag === null
          ? null
          : { text: t('shopCardWins', { countText: formatCount(shop.cheapestCount) }), top: shop.cheapestTag === 'top' },
      ariaLabel: shop.chosen ? t('shopCardSelectedLabel', values) : t('shopCardLabel', values),
      chosen: shop.chosen,
    };
  });
  return {
    title: t(options.oil ? 'shopStripTitleOil' : 'shopStripTitle', countArgs(listed.length)),
    hint: t('shopStripHint'),
    cards,
  };
}

/**
 * The bar above the list (AC 25, D10): drawn iff a shop is chosen. It names the chosen shops in the list's
 * order, up to four, else the first three and "N más", joined by the Spanish list format; "Ver todas las
 * tiendas" goes to `clearHref`, the listing without any shop and with the rest kept.
 */
export function shopBarView(t: ShopStripTranslator, shops: readonly CategoryShop[], clearHref: string): ShopBarView | null {
  const names = shops.filter((shop) => shop.chosen).map((shop) => shop.name);
  if (names.length === 0) return null;
  const items =
    names.length <= BAR_NAMES
      ? names
      : [...names.slice(0, BAR_NAMES - 1), t('shopBarRest', { count: formatCount(names.length - (BAR_NAMES - 1)) })];
  return {
    text: t('shopBar', { shops: new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(items) }),
    clear: { href: clearHref, label: t('shopBarClear') },
  };
}
