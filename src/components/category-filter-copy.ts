import { countArgs, formatCount } from '@/i18n/count';
import { LOCALE } from '@/i18n/locale';
import type { CategoryBrand } from '@/server/catalogue/category-page';
import type { AttributeSelection } from '@/server/catalogue/category-query';
import type { CategoryAttributeFilter } from '@/server/catalogue/filter-groups';
import type { CategoryShop } from '@/server/catalogue/shop-strip';
import type { FilterAttributeKey } from '@/server/category-attributes';

import {
  splitOverflow,
  VISIBLE_BRAND_OPTIONS,
  VISIBLE_FILTER_OPTIONS_COLUMN,
  VISIBLE_FILTER_OPTIONS_SHEET,
  type CategoryFiltersView,
  type FilterGroupView,
  type FilterRemoveView,
} from './CategoryFilters';
import { chosenShops, toggledShops } from './shop-strip-copy';

/** The Category messages the panel reads, as the page's `getTranslations('Category')` gives them. */
export type FilterTranslator = (
  key:
    | 'filtersLabel'
    | 'filtersButtonCount'
    | 'filtersButtonLabel'
    | 'sheetClose'
    | 'brandGroupLabel'
    | 'brandGroupName'
    | 'brandChipLabel'
    | 'brandChipSelectedLabel'
    | 'brandMore'
    | 'shopGroupLabel'
    | 'shopChipLabel'
    | 'shopChipSelectedLabel'
    | 'shopMore'
    | `filterGroup.${FilterAttributeKey}`
    | `filterGroupName.${FilterAttributeKey}`
    | `filterDataName.${FilterAttributeKey}`
    | `filterMore.${FilterAttributeKey}`
    | 'filterNoOptions'
    | 'filterOptionLabel'
    | 'filterOptionSelectedLabel'
    | 'filterActiveLabel'
    | 'filterRemoveLabel'
    | 'filterRemoveAll'
    | 'filterLeftOutNote',
  values?: Record<string, string | number>,
) => string;

/**
 * The left-out note (S15.5, 04-ux § Copy): how many listed products the active
 * filters left out for holding no value, and which data they lack, each active
 * filter's `filterDataName` in group order joined with "o" (a product lacking any
 * one of them is counted). The page draws it only with a key and a count above 0.
 */
export function filterLeftOutText(
  t: FilterTranslator,
  activeKeys: readonly FilterAttributeKey[],
  count: number,
): string {
  const what = new Intl.ListFormat(LOCALE, { type: 'disjunction' }).format(
    activeKeys.map((key) => t(`filterDataName.${key}`)),
  );
  return t('filterLeftOutNote', { ...countArgs(count), what });
}

/**
 * The one view model of the panel (S17.1, S19.5), which FilterSheet, FilterColumn
 * and FilterStrip all render: the brand group, then the attribute groups, then
 * the Tienda group last when it draws (S19.12; #601 D-8).
 * Every string is finished here. Every href comes from the page, built with
 * categoryListingPath and withCar, so the other selections, the sort and the car
 * are kept and the page number is dropped. Every count, visible or in a name, is
 * written by `formatCount`/`countArgs` (grouped from four digits, S19.5 AC 34).
 * Null when no group draws: no panel, no strip, no wrapper (AC 3).
 */
export function filtersView(
  t: FilterTranslator,
  input: {
    /** The loader's brands: whole subtree, ordered, counts already narrowed by car and attributes. */
    brands: readonly CategoryBrand[];
    /** The loader's selected brand; null for no `marca` or a slug that names no brand (D-18). */
    selectedBrand: CategoryBrand | null;
    /** The loader's attribute filter; null unless the category has the engine-oil filter set. */
    attributes: CategoryAttributeFilter | null;
    /**
     * S19.12: the loader's shops in the Tienda group's order, and the listing with a given set of chosen
     * shops (brand, attributes, sort and car kept, page dropped). Omitted: no Tienda group and no shop counted.
     */
    shops?: { list: readonly CategoryShop[]; href: (slugs: readonly string[]) => string };
  },
  links: {
    /** Listing with this brand (null: no brand); attributes, sort and car kept, page dropped. */
    brandHref: (brandSlug: string | null) => string;
    /** Listing with this attribute selection; brand, sort and car kept, page dropped. */
    attributeHref: (selection: AttributeSelection) => string;
    /** Listing with no brand and no attribute; sort and car kept, page dropped: every "Borrar filtros". */
    removeAllHref: string;
  },
): CategoryFiltersView | null {
  const { brands, selectedBrand, attributes } = input;
  const { brandHref, attributeHref, removeAllHref } = links;
  const selectedBrandSlug = selectedBrand?.slug ?? null;

  // Zero-count brands are dropped, except the selected one, which keeps its option even at 0 (DD-5, D-19).
  const brandOptions = brands
    .filter((brand) => brand.productCount > 0 || brand.slug === selectedBrandSlug)
    .map((brand) => {
      const selected = brand.slug === selectedBrandSlug;
      const values = { brand: brand.label, ...countArgs(brand.productCount) };
      return {
        key: brand.slug,
        // The selected option clears the brand; the others select theirs.
        href: brandHref(selected ? null : brand.slug),
        label: brand.label,
        count: formatCount(brand.productCount),
        ariaLabel: selected ? t('brandChipSelectedLabel', values) : t('brandChipLabel', values),
        selected,
      };
    });
  // A choice needs two brands; a selected brand always draws its group, so it can be removed (A-1).
  const brandMore = t('brandMore', {
    count: splitOverflow(brandOptions, VISIBLE_BRAND_OPTIONS).more.length,
  });
  const brandGroup: FilterGroupView[] =
    brandOptions.length >= 2 || selectedBrand !== null
      ? [
          {
            key: 'brand',
            label: t('brandGroupLabel'),
            options: brandOptions,
            noOptions: null,
            visible: { sheet: VISIBLE_BRAND_OPTIONS, column: VISIBLE_BRAND_OPTIONS },
            moreLabels: { sheet: brandMore, column: brandMore },
          },
        ]
      : [];

  const attributeGroups = (attributes?.groups ?? []).map((group): FilterGroupView => {
    const groupName = t(`filterGroupName.${group.key}`);
    // The count of the options behind the control in that render, by the one-item rule.
    const moreLabel = (visible: number) =>
      t(`filterMore.${group.key}`, { count: splitOverflow(group.options, visible).more.length });
    return {
      key: group.key,
      label: t(`filterGroup.${group.key}`),
      options: group.options.map((option) => {
        const values = { value: option.label, group: groupName, ...countArgs(option.count) };
        return {
          key: option.value,
          href: attributeHref(option.selection),
          label: option.label,
          count: formatCount(option.count),
          ariaLabel: option.selected
            ? t('filterOptionSelectedLabel', values)
            : t('filterOptionLabel', values),
          selected: option.selected,
        };
      }),
      // D-1: nothing selected and nothing to choose.
      noOptions:
        group.options.length === 0 && group.selected === null ? t('filterNoOptions') : null,
      visible: { sheet: VISIBLE_FILTER_OPTIONS_SHEET, column: VISIBLE_FILTER_OPTIONS_COLUMN },
      moreLabels: {
        sheet: moreLabel(VISIBLE_FILTER_OPTIONS_SHEET),
        column: moreLabel(VISIBLE_FILTER_OPTIONS_COLUMN),
      },
    };
  });

  // The Tienda group (S19.12, D10): with two shops of the list or more, or a chosen shop. Every shop is a chip,
  // a chosen one at 0 included so it can be removed; each chip toggles its shop (D11). Six in both renders.
  const shopList = input.shops?.list ?? [];
  const chosenCount = chosenShops(shopList).length;
  const listedShops = shopList.filter((shop) => shop.productCount > 0).length;
  const shopOptions = shopList.map((shop) => {
    const values = { shop: shop.name, ...countArgs(shop.productCount) };
    return {
      key: shop.slug,
      href: input.shops === undefined ? '' : input.shops.href(toggledShops(shopList, shop.slug)),
      label: shop.name,
      count: formatCount(shop.productCount),
      ariaLabel: shop.chosen ? t('shopChipSelectedLabel', values) : t('shopChipLabel', values),
      selected: shop.chosen,
    };
  });
  const shopMore = t('shopMore', { count: splitOverflow(shopOptions, VISIBLE_BRAND_OPTIONS).more.length });
  const shopGroup: FilterGroupView[] =
    listedShops >= 2 || chosenCount > 0
      ? [
          {
            key: 'shop',
            label: t('shopGroupLabel'),
            options: shopOptions,
            noOptions: null,
            visible: { sheet: VISIBLE_BRAND_OPTIONS, column: VISIBLE_BRAND_OPTIONS },
            moreLabels: { sheet: shopMore, column: shopMore },
          },
        ]
      : [];

  const groups = [...brandGroup, ...attributeGroups, ...shopGroup];
  if (groups.length === 0) return null;

  // One remove chip per selection: brand first, then the attribute groups in group order. A chosen shop has none:
  // its card, its chip and the bar undo it (S19.12 AC 7, F-1).
  const brandChip: FilterRemoveView[] =
    selectedBrand === null
      ? []
      : [
          {
            key: 'brand',
            href: brandHref(null),
            label: selectedBrand.label,
            ariaLabel: t('filterRemoveLabel', {
              group: t('brandGroupName'),
              value: selectedBrand.label,
            }),
          },
        ];
  const attributeChips = (attributes?.groups ?? []).flatMap((group): FilterRemoveView[] =>
    group.selected === null
      ? []
      : [
          {
            key: group.key,
            href: attributeHref(group.cleared),
            label: group.selected.label,
            ariaLabel: t('filterRemoveLabel', {
              group: t(`filterGroupName.${group.key}`),
              value: group.selected.label,
            }),
          },
        ],
  );
  const removeChips = [...brandChip, ...attributeChips];
  // Each chosen shop is one selection (S19.12 AC 7, D12).
  const selectedCount = (selectedBrand === null ? 0 : 1) + (attributes?.activeKeys.length ?? 0) + chosenCount;

  // Every "Borrar filtros" is the same link and the same words (D-3 A3).
  const clear = { href: removeAllHref, label: t('filterRemoveAll') };

  return {
    heading: t('filtersLabel'),
    groups,
    active:
      removeChips.length === 0 ? null : { label: t('filterActiveLabel'), chips: removeChips },
    // The strip's from two selections; the column's and the sheet's from one (AC 20, 21).
    removeAll: selectedCount >= 2 ? clear : null,
    clearAll: selectedCount >= 1 ? clear : null,
    button:
      selectedCount === 0
        ? { text: t('filtersLabel'), label: null }
        : {
            text: t('filtersButtonCount', { count: selectedCount }),
            label: t('filtersButtonLabel', { count: selectedCount }),
          },
    close: t('sheetClose'),
  };
}
