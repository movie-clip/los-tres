import { LOCALE } from '@/i18n/locale';
import type { AttributeSelection } from '@/server/catalogue/category-query';
import type { CategoryAttributeFilter } from '@/server/catalogue/filter-groups';
import type { FilterAttributeKey } from '@/server/category-attributes';

import { splitOverflow } from './BrandChips';
import {
  VISIBLE_FILTER_OPTIONS_BAR,
  VISIBLE_FILTER_OPTIONS_COLUMN,
  type CategoryFiltersView,
  type FilterGroupView,
} from './CategoryFilters';

/** The Category messages the filters read, as the page's `getTranslations('Category')` gives them. */
export type FilterTranslator = (
  key:
    | 'filtersLabel'
    | 'filtersSelected'
    | `filterGroup.${FilterAttributeKey}`
    | `filterGroupName.${FilterAttributeKey}`
    | `filterDataName.${FilterAttributeKey}`
    | `filterAll.${FilterAttributeKey}`
    | `filterMore.${FilterAttributeKey}`
    | 'filterNoOptions'
    | 'filterOptionLabel'
    | 'filterOptionSelectedLabel'
    | 'filterActiveLabel'
    | 'filterRemoveLabel'
    | 'filterRemoveAll'
    | 'filterRemoveAllLabel'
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
  return t('filterLeftOutNote', { count, what });
}

/**
 * The one view model of the filters, which FilterBar and FilterColumn both render
 * (05-design § Page renders). Every string is finished here. Every href comes
 * from the page, built with categoryListingPath and withCar, so the brand, the
 * sort and the car are kept and the page number is dropped: `href` for a
 * selection, `removeAllHref` for no attribute selection at all. `formatCount`
 * formats a visible count (four digits keep their separator).
 */
export function filtersView(
  t: FilterTranslator,
  filter: CategoryAttributeFilter,
  links: {
    href: (selection: AttributeSelection) => string;
    removeAllHref: string;
    formatCount: (count: number) => string;
  },
): CategoryFiltersView {
  const { href, removeAllHref, formatCount } = links;
  const groups = filter.groups.map((group): FilterGroupView => {
    const groupName = t(`filterGroupName.${group.key}`);
    // The count of the options behind the control in that render, by the one-item rule.
    const moreLabel = (visible: number) =>
      t(`filterMore.${group.key}`, { count: splitOverflow(group.options, visible).more.length });
    return {
      key: group.key,
      label: t(`filterGroup.${group.key}`),
      all: {
        href: href(group.cleared),
        label: t(`filterAll.${group.key}`),
        selected: group.selected === null,
      },
      options: group.options.map((option) => {
        const values = { value: option.label, group: groupName, count: option.count };
        return {
          key: option.value,
          href: href(option.selection),
          label: option.label,
          count: formatCount(option.count),
          ariaLabel: option.selected
            ? t('filterOptionSelectedLabel', values)
            : t('filterOptionLabel', values),
          selected: option.selected,
        };
      }),
      // D-1: nothing selected and nothing to choose; the "all" chip alone would link here.
      noOptions:
        group.options.length === 0 && group.selected === null ? t('filterNoOptions') : null,
      moreLabels: {
        bar: moreLabel(VISIBLE_FILTER_OPTIONS_BAR),
        column: moreLabel(VISIBLE_FILTER_OPTIONS_COLUMN),
      },
    };
  });

  // One remove chip per selection, in group order; a selection always has its drawn group.
  const removeChips = filter.groups.flatMap((group) =>
    group.selected === null
      ? []
      : [
          {
            key: group.key,
            href: href(group.cleared),
            label: group.selected.label,
            ariaLabel: t('filterRemoveLabel', {
              group: t(`filterGroupName.${group.key}`),
              value: group.selected.label,
            }),
          },
        ],
  );
  const selectedCount = filter.activeKeys.length;

  return {
    heading: t('filtersLabel'),
    selectedText: selectedCount === 0 ? null : t('filtersSelected', { count: selectedCount }),
    groups,
    active:
      removeChips.length === 0 ? null : { label: t('filterActiveLabel'), chips: removeChips },
    removeAll:
      selectedCount >= 2
        ? {
            href: removeAllHref,
            label: t('filterRemoveAll'),
            ariaLabel: t('filterRemoveAllLabel'),
          }
        : null,
  };
}
