import type { CategoryShop } from '@/server/catalogue/shop-strip';

import type { CategoryFiltersView, FilterRemoveView } from './CategoryFilters';
import { chosenShops, toggledShops } from './shop-strip-copy';

/**
 * The search page's panel view with a remove chip per chosen shop, after the brand's, in slug order (S17.8 D-27).
 * The category page has none, because its shop bar names the shop; search has no bar. The key is `shop-<slug>`, since
 * a shop's slug may be "brand". `filtersView` gives no strip for a shop alone, so the strip is made here.
 * With no chosen shop the view is returned as it is.
 */
export function withShopRemoveChips(
  view: CategoryFiltersView,
  shops: readonly CategoryShop[],
  copy: {
    /** The search with these chosen shops; the brand, the sort and the car kept, the page dropped. */
    href: (slugs: readonly string[]) => string;
    /** The strip's label, "Quitar:". */
    activeLabel: string;
    /** A chip's accessible name, from the shop's name. */
    removeLabel: (shop: string) => string;
  },
): CategoryFiltersView {
  const names = new Map(shops.map((shop) => [shop.slug, shop.name]));
  const chips = chosenShops(shops)
    .sort()
    .map((slug): FilterRemoveView => {
      const name = names.get(slug) ?? slug;
      return {
        key: `shop-${slug}`,
        href: copy.href(toggledShops(shops, slug)),
        label: name,
        ariaLabel: copy.removeLabel(name),
      };
    });
  if (chips.length === 0) return view;
  return {
    ...view,
    active: { label: view.active?.label ?? copy.activeLabel, chips: [...(view.active?.chips ?? []), ...chips] },
  };
}
