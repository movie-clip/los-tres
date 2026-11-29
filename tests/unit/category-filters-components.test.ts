import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import {
  FilterBar,
  FilterColumn,
  FilterNote,
  VISIBLE_FILTER_OPTIONS_BAR,
  VISIBLE_FILTER_OPTIONS_COLUMN,
} from '@/components/CategoryFilters';
import { filtersView, type FilterTranslator } from '@/components/category-filter-copy';
import type { CarContext } from '@/server/car/state';
import type { CategoryProductCard, PublicCategoryPage } from '@/server/catalogue/category-page';
import {
  NO_ATTRIBUTE_SELECTION,
  categoryPageArgs,
  parseCategoryListingQuery,
  type AttributeSelection,
} from '@/server/catalogue/category-query';
import { buildFilterGroups, type AttributeFacets } from '@/server/catalogue/filter-groups';
import { categoryListingPath } from '@/server/catalogue/paths';

// S15.5: the filter components as markup (ACs 1 to 3, 40 to 42, 46, 47, 60) and the category page that
// composes them (ACs 3, 5, 6, 8, 19 to 24, 26, 27, 44, 45, 47, 49, 50, 52, D-11). The loader is mocked, the page
// is rendered (the pattern of fit-change-car-link.test.ts) and the copy is the real es-ES message file, so a
// renamed key fails here. What the loader returns for a selection is tests/integration/category-filters.test.ts;
// what a page does with it is proved here by reading the hrefs it writes, never by building them again.

const { carHolder, categoryHolder, searchHolder, loaderCalls, searchCalls } = vi.hoisted(() => ({
  carHolder: { current: null as unknown },
  categoryHolder: { current: null as unknown },
  searchHolder: { current: null as unknown },
  loaderCalls: [] as unknown[][],
  searchCalls: [] as unknown[][],
}));

vi.mock('next-intl/server', async () => {
  const { createTranslator: create } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      create({ locale: 'es-ES', messages: all, namespace } as Parameters<typeof create>[0]),
  };
});
vi.mock('@/server/car/context', async () => {
  const state = await import('@/server/car/state');
  return {
    getCarContext: async () => carHolder.current,
    openedWithCoche: state.openedWithCoche,
    selectedSlug: state.selectedSlug,
  };
});
vi.mock('@/server/catalogue/category-page', () => ({
  getPublicCategoryPage: async (...args: unknown[]) => {
    loaderCalls.push(args);
    return categoryHolder.current;
  },
}));
vi.mock('@/server/catalogue/category-tree', () => ({ getPublicSubcategories: async () => [] }));
vi.mock('@/server/catalogue/search-page', () => ({
  getPublicSearchPage: async (...args: unknown[]) => {
    searchCalls.push(args);
    return searchHolder.current;
  },
}));

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' }) as unknown as FilterTranslator;
const ENTRY = VEHICLE_CATALOGUE[0];
const SLUG = ENTRY.slug;
const OIL = 'aceite-de-motor';

const select = (over: Partial<AttributeSelection>): AttributeSelection => ({ ...NO_ATTRIBUTE_SELECTION, ...over });

const FACETS: AttributeFacets = {
  viscosity: [
    { value: '5W-30', count: 3 },
    { value: '10W-40', count: 1 },
  ],
  volume: [
    { value: 4000, count: 2 },
    { value: 4500, count: 1 },
  ],
  acea: [
    { value: 'A3/B4', count: 1 },
    { value: 'C3', count: 3 },
  ],
  leftOutCount: 12,
};

function viewOf(selection: AttributeSelection, facets: AttributeFacets = FACETS) {
  const href = (next: AttributeSelection) => categoryListingPath(OIL, { attributes: next });
  return filtersView(t, buildFilterGroups(facets, selection), {
    href,
    removeAllHref: href(NO_ATTRIBUTE_SELECTION),
    formatCount: (count) => String(count),
  });
}

// ---------------------------------------------------------------------------
// Reading markup: tags by test id, an attribute of a tag, a slice between markers.
// ---------------------------------------------------------------------------

const decode = (value: string) => value.replaceAll('&amp;', '&');
const openingTags = (html: string): string[] => [...html.matchAll(/<[a-zA-Z][^>]*>/g)].map((match) => match[0]);
const tagsOf = (html: string, testId: string): string[] =>
  openingTags(html).filter((tag) => tag.includes(`data-testid="${testId}"`));
const attr = (tag: string, name: string): string | null => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return found === null ? null : decode(found[1]);
};
const hrefsOf = (html: string, testId: string): string[] =>
  tagsOf(html, testId).map((tag) => attr(tag, 'href') ?? '?');
const count = (html: string, needle: string): number => html.split(needle).length - 1;
const text = (html: string) => decode(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());

/** The parameter names of a href, in order, and its value for a name. */
const namesOf = (href: string): string[] => [...new URL(href, 'http://h.invalid').searchParams.keys()];
const param = (href: string, name: string): string | null => new URL(href, 'http://h.invalid').searchParams.get(name);

// ---------------------------------------------------------------------------
// The components
// ---------------------------------------------------------------------------

describe('FilterBar (below 64rem)', () => {
  it('is a closed native details holding the summary "Filtros", with no count chip and no strip without a selection', () => {
    const html = renderToStaticMarkup(createElement(FilterBar, { view: viewOf(NO_ATTRIBUTE_SELECTION) }));
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    const summary = text(html.slice(html.indexOf('data-testid="filter-bar-summary"'), html.indexOf('</summary>')));
    expect(summary).toContain(messages.Category.filtersLabel);
    expect(summary).not.toMatch(/seleccionad/);
    const details = openingTags(html).find((tag) => tag.startsWith('<details'));
    expect(details).toBeDefined();
    expect(details).not.toMatch(/\sopen[=\s>]/);
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<button');
  });

  it('shows the count chip, the strip and the remove chips with a selection, and the bar stays closed', () => {
    const html = renderToStaticMarkup(
      createElement(FilterBar, { view: viewOf(select({ viscosity: '5W-30', acea: 'C3' })) }),
    );
    expect(html).toContain('2 seleccionados');
    expect(tagsOf(html, 'filter-active')).toHaveLength(1);
    expect(tagsOf(html, 'filter-active-remove')).toHaveLength(2);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
    const details = openingTags(html).find((tag) => tag.startsWith('<details'));
    expect(details).not.toMatch(/\sopen[=\s>]/);
  });

  it('leaves out "Quitar todos" with one selection but keeps its one remove chip', () => {
    const html = renderToStaticMarkup(createElement(FilterBar, { view: viewOf(select({ volumeMl: 4000 })) }));
    expect(html).toContain('1 seleccionado');
    expect(tagsOf(html, 'filter-active-remove')).toHaveLength(1);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
  });

  it('names a remove chip by its group and value, and a remove-all by its own label', () => {
    const html = renderToStaticMarkup(
      createElement(FilterBar, { view: viewOf(select({ viscosity: '5W-30', volumeMl: 4000 })) }),
    );
    const [first] = tagsOf(html, 'filter-active-remove');
    expect(attr(first, 'aria-label')).toBe('Quitar filtro: viscosidad SAE 5W-30');
    const [removeAll] = tagsOf(html, 'filter-remove-all');
    expect(attr(removeAll, 'aria-label')).toBe(messages.Category.filterRemoveAllLabel);
  });
});

describe('FilterColumn (from 64rem)', () => {
  it('is an aside named by its h2 "Filtros"', () => {
    const html = renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION) }));
    const [aside] = tagsOf(html, 'filter-column');
    expect(aside.startsWith('<aside')).toBe(true);
    const labelledBy = attr(aside, 'aria-labelledby');
    expect(labelledBy).not.toBeNull();
    const h2 = openingTags(html).find((tag) => tag.startsWith('<h2'));
    expect(attr(h2 ?? '', 'id')).toBe(labelledBy);
    expect(text(html.slice(html.indexOf('<h2'), html.indexOf('</h2>')))).toBe(messages.Category.filtersLabel);
  });

  it('has the count chip and "Quitar todos" only as the selection asks, and no strip (the strip is the bar)', () => {
    const none = renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION) }));
    expect(none).not.toMatch(/seleccionad/);
    expect(tagsOf(none, 'filter-remove-all')).toHaveLength(0);

    const one = renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(select({ viscosity: '5W-30' })) }));
    expect(one).toContain('1 seleccionado');
    expect(tagsOf(one, 'filter-remove-all')).toHaveLength(0);

    const two = renderToStaticMarkup(
      createElement(FilterColumn, { view: viewOf(select({ viscosity: '5W-30', acea: 'C3' })) }),
    );
    expect(two).toContain('2 seleccionados');
    expect(tagsOf(two, 'filter-remove-all')).toHaveLength(1);
    expect(tagsOf(two, 'filter-active')).toHaveLength(0);
    expect(tagsOf(two, 'filter-active-remove')).toHaveLength(0);
  });
});

describe('a filter group (AC 1, AC 40, AC 60)', () => {
  const html = renderToStaticMarkup(
    createElement(FilterColumn, { view: viewOf(select({ viscosity: '5W-30' })) }),
  );
  const groups = html.split('data-testid="filter-group"').slice(1);

  it('draws one group per drawn attribute, in order, each with its data-group', () => {
    expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['viscosity', 'volume', 'acea']);
  });

  it('is a list named by its visible label', () => {
    for (const group of groups) {
      const label = openingTags(group).find((tag) => tag.startsWith('<span') && tag.includes('id="'));
      const list = openingTags(group).find((tag) => tag.startsWith('<ul'));
      expect(attr(label ?? '', 'id')).toBe(attr(list ?? '', 'aria-labelledby'));
    }
  });

  it('starts with the "all" chip, current only in a group that holds no selection', () => {
    const alls = groups.map((group) => tagsOf(group, 'filter-option-all')[0]);
    expect(alls.map((tag) => attr(tag, 'aria-current'))).toEqual([null, 'true', 'true']);
    // First in the list: the all chip precedes every option of its group.
    for (const group of groups) {
      expect(group.indexOf('filter-option-all')).toBeLessThan(group.indexOf('data-testid="filter-option"'));
    }
  });

  it('draws each option as a plain link with an accessible name that begins with its value (AC 60)', () => {
    const options = tagsOf(html, 'filter-option');
    expect(options).toHaveLength(6);
    for (const tag of options) {
      expect(tag.startsWith('<a ')).toBe(true);
      expect(attr(tag, 'href')).toMatch(/^\/categoria\/aceite-de-motor/);
      expect(attr(tag, 'aria-label')).toMatch(/^.+, [^,:]+: \d+ productos?(\.|$)/);
    }
  });

  it('marks the selected option by more than colour: aria-current and a check, hidden from assistive technology', () => {
    const [viscosity] = groups;
    const selected = openingTags(viscosity).filter((tag) => attr(tag, 'aria-current') === 'true' && tag.includes('filter-option"'));
    expect(selected).toHaveLength(1);
    expect(attr(selected[0], 'aria-label')).toContain('Seleccionado, pulsa para quitar el filtro');
    // The check span sits inside the selected link and is aria-hidden; an unselected option has none.
    const optionHtml = viscosity.slice(viscosity.indexOf('data-testid="filter-option"'));
    const firstOption = optionHtml.slice(0, optionHtml.indexOf('</a>'));
    expect(firstOption).toContain('aria-hidden="true"');
    const secondOption = optionHtml.slice(optionHtml.indexOf('</a>'));
    const secondOnly = secondOption.slice(0, secondOption.indexOf('</a>', 4) + 4);
    expect(secondOnly).not.toContain('aria-hidden="true"');
    // An unselected option carries no aria-current.
    const unselected = openingTags(viscosity).filter((tag) => tag.includes('filter-option"') && attr(tag, 'aria-current') === null);
    expect(unselected.length).toBeGreaterThan(0);
  });

  it('writes the volume values as written and the visible count after the value', () => {
    const volume = groups[1];
    expect(text(volume)).toContain('4 l');
    expect(text(volume)).toContain('4,5 l');
    expect(text(volume).indexOf('4 l')).toBeLessThan(text(volume).indexOf('4,5 l'));
    expect(text(volume)).not.toMatch(/4000|4500/);
  });
});

describe('the overflow of a group (AC 42)', () => {
  const TWELVE = [
    '0W-16', '0W-20', '0W-30', '0W-40', '5W-20', '5W-30', '5W-40', '5W-50', '10W-30', '10W-40', '10W-50', '15W-40',
  ];
  const many = (n: number): AttributeFacets => ({
    ...FACETS,
    viscosity: TWELVE.slice(0, n).map((value) => ({ value, count: 1 })),
  });
  const viscosityGroup = (html: string) => html.split('data-testid="filter-group"')[1];
  const beforeMore = (group: string) => group.slice(0, group.indexOf('data-testid="filter-more"'));

  it('shows 8 options in the bar and 6 in the column, the rest behind one details', () => {
    expect(VISIBLE_FILTER_OPTIONS_BAR).toBe(8);
    expect(VISIBLE_FILTER_OPTIONS_COLUMN).toBe(6);
    const bar = viscosityGroup(renderToStaticMarkup(createElement(FilterBar, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(12)) })));
    const column = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(12)) })));
    expect(count(bar, 'data-testid="filter-more"')).toBe(1);
    expect(count(column, 'data-testid="filter-more"')).toBe(1);
    expect(count(beforeMore(bar), 'data-testid="filter-option"')).toBe(8);
    expect(count(beforeMore(column), 'data-testid="filter-option"')).toBe(6);
    // Every option stays reachable: the shown ones and the ones behind the control add up to all of them.
    expect(count(bar, 'data-testid="filter-option"')).toBe(12);
    expect(count(column, 'data-testid="filter-option"')).toBe(12);
    expect(text(bar)).toContain('Más viscosidades (4)');
    expect(text(column)).toContain('Más viscosidades (6)');
  });

  it('draws no control with as many options as fit in each render', () => {
    const eight = renderToStaticMarkup(createElement(FilterBar, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(8)) }));
    const six = renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(6)) }));
    expect(count(eight, 'filter-more')).toBe(0);
    expect(count(six, 'filter-more')).toBe(0);
  });

  // D-6: an overflow that would hide exactly one option draws it in the row, so no control ever reads "(1)".
  it('draws all options and no control for the one that would be hidden: 9 in the bar, 7 in the column (D-6)', () => {
    const bar = renderToStaticMarkup(createElement(FilterBar, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(VISIBLE_FILTER_OPTIONS_BAR + 1)) }));
    const column = renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(VISIBLE_FILTER_OPTIONS_COLUMN + 1)) }));
    expect(count(bar, 'data-testid="filter-more"')).toBe(0);
    expect(count(column, 'data-testid="filter-more"')).toBe(0);
    expect(count(viscosityGroup(bar), 'data-testid="filter-option"')).toBe(9);
    expect(count(viscosityGroup(column), 'data-testid="filter-option"')).toBe(7);
    expect(text(bar)).not.toContain('Más viscosidades');
    expect(text(column)).not.toContain('Más viscosidades');
  });

  it('draws the control from two hidden options: 10 in the bar, 8 in the column, each with a count of 2 (D-6)', () => {
    const bar = viscosityGroup(renderToStaticMarkup(createElement(FilterBar, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(10)) })));
    const column = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(8)) })));
    expect(count(bar, 'data-testid="filter-more"')).toBe(1);
    expect(count(column, 'data-testid="filter-more"')).toBe(1);
    expect(count(beforeMore(bar), 'data-testid="filter-option"')).toBe(8);
    expect(count(beforeMore(column), 'data-testid="filter-option"')).toBe(6);
    expect(count(bar, 'data-testid="filter-option"')).toBe(10);
    expect(count(column, 'data-testid="filter-option"')).toBe(8);
    expect(text(bar)).toContain('Más viscosidades (2)');
    expect(text(column)).toContain('Más viscosidades (2)');
  });

  it('applies the rule per render: 9 options draw all in the bar and 6 plus a control in the column, 7 draw all in both', () => {
    const bar9 = viscosityGroup(renderToStaticMarkup(createElement(FilterBar, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(9)) })));
    const column9 = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(9)) })));
    expect(count(bar9, 'data-testid="filter-more"')).toBe(0);
    expect(count(beforeMore(column9), 'data-testid="filter-option"')).toBe(6);
    expect(text(column9)).toContain('Más viscosidades (3)');

    const bar7 = viscosityGroup(renderToStaticMarkup(createElement(FilterBar, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(7)) })));
    const column7 = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(7)) })));
    expect(count(bar7, 'data-testid="filter-more"')).toBe(0);
    expect(count(column7, 'data-testid="filter-more"')).toBe(0);
    expect(count(column7, 'data-testid="filter-option"')).toBe(7);
  });

  it('keeps a selected option in the row, with nothing to open, when the rule folded it in (D-6)', () => {
    const column = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(select({ viscosity: '5W-30' }), many(7)) })));
    expect(count(column, 'data-testid="filter-more"')).toBe(0);
    expect(count(column, 'aria-current="true"')).toBe(1);
  });

  it('is closed on load, and open on load when the selected option is behind it', () => {
    const closed = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(select({ viscosity: '0W-16' }), many(12)) })));
    const closedTag = tagsOf(closed, 'filter-more')[0];
    expect(closedTag).not.toMatch(/\sopen[=\s>]/);

    const open = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(select({ viscosity: '15W-40' }), many(12)) })));
    expect(tagsOf(open, 'filter-more')[0]).toMatch(/\sopen[=\s>]/);
  });

  it('draws the options behind the control as the same links', () => {
    const column = viscosityGroup(renderToStaticMarkup(createElement(FilterColumn, { view: viewOf(NO_ATTRIBUTE_SELECTION, many(12)) })));
    const behind = column.slice(column.indexOf('data-testid="filter-more"'));
    expect(hrefsOf(behind, 'filter-option')).toHaveLength(6);
    expect(hrefsOf(behind, 'filter-option').every((href) => href.startsWith('/categoria/aceite-de-motor?viscosidad='))).toBe(true);
  });
});

// D-1 (2026-11-29): a group drawn under AC 35 that is left with no option and no selection keeps its place and
// shows one line of text instead of a lone "Cualquier ..." chip that would link to the page it is on.
describe('a group with no option and no selection (D-1, AC 35)', () => {
  const EMPTY_ACEA: AttributeFacets = {
    ...FACETS,
    acea: [
      { value: 'A3/B4', count: 0 },
      { value: 'C3', count: 0 },
    ],
  };
  const NOTHING_LEFT: AttributeFacets = {
    viscosity: [{ value: '5W-30', count: 0 }, { value: '10W-40', count: 0 }],
    volume: [{ value: 4000, count: 0 }, { value: 4500, count: 0 }],
    acea: [{ value: 'A3/B4', count: 0 }, { value: 'C3', count: 0 }],
    leftOutCount: 0,
  };
  const draw = (variant: 'bar' | 'column', view: ReturnType<typeof viewOf>) =>
    renderToStaticMarkup(createElement(variant === 'bar' ? FilterBar : FilterColumn, { view }));
  // Each group cut at its own closing div (a group holds no div), so the bar's strip is not read as part of the last one.
  const groupsOf = (html: string) =>
    html
      .split('data-testid="filter-group"')
      .slice(1)
      .map((group) => group.slice(0, group.indexOf('</div>')));

  describe.each(['bar', 'column'] as const)('in the %s', (variant) => {
    const html = draw(variant, viewOf(select({ viscosity: '5W-30' }), EMPTY_ACEA));
    const [viscosity, volume, acea] = groupsOf(html);

    it('still draws the group, in its place, with its label', () => {
      expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['viscosity', 'volume', 'acea']);
      expect(text(acea)).toContain(messages.Category.filterGroup.acea);
    });

    it('draws the one line in place of the list: no ul, no "Cualquier ...", no option, no link', () => {
      expect(tagsOf(html, 'filter-group-empty')).toHaveLength(1);
      expect(tagsOf(acea, 'filter-group-empty')[0].startsWith('<p')).toBe(true);
      expect(text(acea)).toContain(messages.Category.filterNoOptions);
      expect(acea).not.toContain('<ul');
      expect(acea).not.toContain('<a ');
      expect(acea).not.toContain('<details');
      expect(tagsOf(acea, 'filter-option-all')).toHaveLength(0);
      expect(tagsOf(acea, 'filter-option')).toHaveLength(0);
    });

    it('makes the line plain text: no aria-current, no tabindex, no role', () => {
      const [line] = tagsOf(acea, 'filter-group-empty');
      expect(attr(line, 'aria-current')).toBeNull();
      expect(attr(line, 'tabindex')).toBeNull();
      expect(attr(line, 'role')).toBeNull();
    });

    it('leaves the groups that still have options as they were', () => {
      for (const group of [viscosity, volume]) {
        expect(group).toContain('<ul');
        expect(tagsOf(group, 'filter-option-all')).toHaveLength(1);
        expect(tagsOf(group, 'filter-group-empty')).toHaveLength(0);
      }
    });
  });

  it('draws a line in each group left with nothing, and keeps the chips of the one that holds the selection', () => {
    // The ACEA selection keeps its own group (C3 at 0, A-4); the other two hold no option and no selection.
    const html = draw('column', viewOf(select({ acea: 'C3' }), NOTHING_LEFT));
    const groups = groupsOf(html);
    expect(groups).toHaveLength(3);
    expect(tagsOf(html, 'filter-group-empty')).toHaveLength(2);
    expect(tagsOf(groups[0], 'filter-group-empty')).toHaveLength(1);
    expect(tagsOf(groups[1], 'filter-group-empty')).toHaveLength(1);
    expect(tagsOf(groups[2], 'filter-group-empty')).toHaveLength(0);
  });

  it('keeps the chips of a group that holds a selection, the selected option at 0 included (AC 34, A-4)', () => {
    const html = draw('bar', viewOf(select({ acea: 'C3' }), EMPTY_ACEA));
    const acea = groupsOf(html)[2];
    expect(tagsOf(acea, 'filter-group-empty')).toHaveLength(0);
    // "Cualquier norma" is a real link that clears the selection, not the current choice.
    const [all] = tagsOf(acea, 'filter-option-all');
    expect(attr(all, 'href')).toBe('/categoria/aceite-de-motor');
    expect(attr(all, 'aria-current')).toBeNull();
    const options = tagsOf(acea, 'filter-option');
    expect(options).toHaveLength(1);
    expect(attr(options[0], 'aria-current')).toBe('true');
    expect(text(acea)).toContain('C3');
  });

  it('draws no line in a group that has options, with or without a selection', () => {
    for (const selection of [NO_ATTRIBUTE_SELECTION, select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' })]) {
      for (const variant of ['bar', 'column'] as const) {
        expect(tagsOf(draw(variant, viewOf(selection)), 'filter-group-empty'), variant).toHaveLength(0);
      }
    }
  });

  it('draws the line in the bar and in the column of the page', async () => {
    const html = await renderPage(
      oilPage({ selection: select({ viscosity: '5W-30' }), facets: EMPTY_ACEA }),
      { viscosidad: '5w-30' },
    );
    const { bar, column } = parts(html);
    for (const part of [bar, column]) {
      expect(tagsOf(part, 'filter-group-empty')).toHaveLength(1);
      expect(text(part)).toContain(messages.Category.filterNoOptions);
    }
  });
});

describe('the bar and the column on one page', () => {
  it('share no id, so the two renders never collide', () => {
    const view = viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }));
    const html = renderToStaticMarkup(createElement('div', null, createElement(FilterBar, { view }), createElement(FilterColumn, { view })));
    const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
    expect(ids.length).toBeGreaterThan(3);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('draw the same groups and the same option links', () => {
    const view = viewOf(select({ acea: 'C3' }));
    const bar = renderToStaticMarkup(createElement(FilterBar, { view }));
    const column = renderToStaticMarkup(createElement(FilterColumn, { view }));
    expect(hrefsOf(bar, 'filter-option')).toEqual(hrefsOf(column, 'filter-option'));
    expect(hrefsOf(bar, 'filter-option-all')).toEqual(hrefsOf(column, 'filter-option-all'));
  });
});

describe('FilterNote', () => {
  it('is a paragraph with the note role and its text, escaped', () => {
    const html = renderToStaticMarkup(createElement(FilterNote, { text: '12 productos <b>&' }));
    const [tag] = tagsOf(html, 'filter-note');
    expect(tag.startsWith('<p')).toBe(true);
    expect(attr(tag, 'role')).toBe('note');
    expect(html).toContain('12 productos &lt;b&gt;&amp;');
  });
});

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

function selectedCar(): CarContext {
  return {
    state: 'selected',
    vehicle: { id: 1, slug: SLUG, makeSlug: ENTRY.makeSlug, modelSlug: ENTRY.modelSlug, name: `${ENTRY.make} ${ENTRY.model}` },
    path: null,
  };
}
const NO_CAR: CarContext = { state: 'none', path: null };

const BRAND_CASTROL = { slug: 'castrol', label: 'Castrol', productCount: 3 };
const BRAND_MOBIL = { slug: 'mobil', label: 'Mobil', productCount: 2 };

const card = (slug: string, fitGroup: CategoryProductCard['fitGroup'] = null): CategoryProductCard => ({
  slug,
  title: `Aceite ${slug}`,
  brand: 'Castrol',
  lowestPriceCents: 1999,
  offerCount: 2,
  categorySlug: OIL,
  partNumber: null,
  fitGroup,
});

/** A page of `aceite-de-motor` as the loader returns it; every field is a default a test overrides. */
function oilPage(
  over: Partial<PublicCategoryPage> & { selection?: AttributeSelection; facets?: AttributeFacets } = {},
): PublicCategoryPage {
  const { selection = NO_ATTRIBUTE_SELECTION, facets = FACETS, ...rest } = over;
  return {
    slug: OIL,
    name: 'Aceite de motor',
    ancestors: [{ slug: 'mantenimiento-del-coche', name: 'Mantenimiento del coche' }],
    page: 1,
    pageCount: 1,
    productCount: 3,
    categoryProductCount: 8,
    state: 'results',
    fit: null,
    products: [card('uno'), card('dos'), card('tres')],
    brands: [BRAND_CASTROL, BRAND_MOBIL],
    selectedBrand: null,
    sort: 'price-asc',
    demoOnly: false,
    indexable: true,
    attributeFilter: buildFilterGroups(facets, selection),
    ...rest,
  };
}

async function renderPage(
  category: PublicCategoryPage | null,
  query: Record<string, string | string[]> = {},
  car: CarContext = NO_CAR,
  slug: string = category?.slug ?? OIL,
): Promise<string> {
  carHolder.current = car;
  categoryHolder.current = category;
  const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
  return renderToStaticMarkup(
    await CategoryPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) }),
  );
}

/** The page cut into its bar, its column and the results beside it. */
function parts(html: string) {
  const bar = html.slice(html.indexOf('data-testid="filter-bar"'), html.indexOf('<aside'));
  const asideAt = html.indexOf('<aside');
  const column = html.slice(asideAt, html.indexOf('</aside>', asideAt));
  const results = html.slice(html.indexOf('</aside>', asideAt));
  return { bar, column, results };
}

/** Every internal link and every hidden form field of the page. */
function everyHref(html: string): string[] {
  return openingTags(html)
    .map((tag) => attr(tag, 'href'))
    .filter((href): href is string => href !== null && href.startsWith('/'));
}

beforeEach(() => {
  loaderCalls.length = 0;
  searchCalls.length = 0;
});

describe('the page with groups drawn and no selection (AC 1, AC 8, AC 47)', () => {
  it('draws the bar, the column and the groups twice, and no note, strip or remove-all', async () => {
    const html = await renderPage(oilPage());
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(html, 'filter-group')).toHaveLength(6);
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
  });

  it('puts the column beside the results and the bar before them, the brands and the sort in the results', async () => {
    const html = await renderPage(oilPage());
    const { bar, column, results } = parts(html);
    expect(tagsOf(bar, 'filter-group')).toHaveLength(3);
    expect(tagsOf(column, 'filter-group')).toHaveLength(3);
    for (const testId of ['category-panel', 'category-sort', 'brand-chips']) {
      expect(count(results, `data-testid="${testId}"`), testId).toBeGreaterThan(0);
      expect(count(column, `data-testid="${testId}"`), testId).toBe(0);
    }
  });

  it('passes the parsed selection to the loader as its last three arguments, nulls explicit', async () => {
    await renderPage(oilPage(), { viscosidad: '5w-30', volumen: '4500', acea: 'a3-b4', pagina: '2' });
    expect(loaderCalls).toHaveLength(1);
    expect(loaderCalls[0]).toEqual(
      categoryPageArgs(OIL, parseCategoryListingQuery({ viscosidad: '5w-30', volumen: '4500', acea: 'a3-b4', pagina: '2' }), null),
    );
    expect(loaderCalls[0].slice(5)).toEqual(['5W-30', 4500, 'A3/B4']);
  });
});

describe('the page with no group drawn is the page as it was (AC 2, AC 3, AC 8)', () => {
  const noGroup = { groups: [], selection: NO_ATTRIBUTE_SELECTION, activeKeys: [], leftOutCount: 0 };

  it('draws no bar, no column and no wrapper, and its markup equals the page of a category with no filter', async () => {
    const withEmptyFilter = await renderPage(oilPage({ attributeFilter: noGroup }));
    const withNone = await renderPage(oilPage({ attributeFilter: null }));
    expect(withEmptyFilter).toBe(withNone);
    for (const testId of ['filter-bar', 'filter-column', 'filter-group', 'filter-note']) {
      expect(count(withEmptyFilter, `data-testid="${testId}"`), testId).toBe(0);
    }
    expect(withEmptyFilter).not.toMatch(/class="_withFilters_/);
    expect(withEmptyFilter).not.toMatch(/class="_results_/);
    // The panel is still there, full width.
    expect(count(withEmptyFilter, 'data-testid="category-panel"')).toBe(1);
  });
});

describe('a category without filters ignores the parameters in its URL (AC 5, AC 6)', () => {
  const OTHER = {
    ...oilPage({ attributeFilter: null }),
    slug: 'filtros-de-aire',
    name: 'Filtros de aire',
    page: 2,
    pageCount: 3,
    selectedBrand: BRAND_CASTROL,
  };
  const QUERY = { viscosidad: '5w-30', volumen: '4500', acea: 'a3-b4', marca: 'castrol', pagina: '2', orden: 'nombre' };

  it('writes no link, no form field and no filter with them, whatever the URL says', async () => {
    const html = await renderPage({ ...OTHER, sort: 'name' }, QUERY, selectedCar());
    const hidden = openingTags(html).filter((tag) => tag.startsWith('<input'));
    const names = [...everyHref(html).flatMap(namesOf), ...hidden.map((tag) => attr(tag, 'name') ?? '')];
    expect(names.length).toBeGreaterThan(4);
    for (const name of names) expect(['viscosidad', 'volumen', 'acea'], name).not.toContain(name);
    expect(count(html, 'data-testid="filter-bar"')).toBe(0);
    expect(count(html, 'data-testid="filter-column"')).toBe(0);
    expect(count(html, 'data-testid="filter-note"')).toBe(0);
  });

  it('keeps the links it always wrote: the brand, the sort, the page and the car', async () => {
    const html = await renderPage({ ...OTHER, sort: 'name' }, QUERY, selectedCar());
    const prev = hrefsOf(html, 'pagination-prev');
    const next = hrefsOf(html, 'pagination-next');
    expect(prev).toEqual([`/categoria/filtros-de-aire?marca=castrol&orden=nombre&coche=${SLUG}`]);
    expect(next).toEqual([`/categoria/filtros-de-aire?marca=castrol&orden=nombre&pagina=3&coche=${SLUG}`]);
  });
});

describe('a selection keeps itself and the rest in every link of the page (AC 19 to 24)', () => {
  const SELECTION = select({ viscosity: '5W-30', volumeMl: 4000 });
  const PAGE = oilPage({
    selection: SELECTION,
    page: 2,
    pageCount: 3,
    productCount: 60,
    sort: 'name',
    selectedBrand: BRAND_CASTROL,
  });
  const QUERY = { marca: 'castrol', viscosidad: '5w-30', volumen: '4000', orden: 'nombre', pagina: '2' };
  const FIXED = `marca=castrol`;

  it('writes every option link without pagina, with the brand, the sort and the car kept, coche last once (AC 19, AC 24)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { bar, column } = parts(html);
    for (const scope of [bar, column]) {
      const links = [...hrefsOf(scope, 'filter-option'), ...hrefsOf(scope, 'filter-option-all')];
      expect(links.length).toBeGreaterThan(6);
      for (const href of links) {
        const names = namesOf(href);
        expect(names, href).not.toContain('pagina');
        expect(param(href, 'marca'), href).toBe('castrol');
        expect(param(href, 'orden'), href).toBe('nombre');
        expect(names.at(-1), href).toBe('coche');
        expect(names.filter((name) => name === 'coche'), href).toHaveLength(1);
        expect(param(href, 'coche')).toBe(SLUG);
      }
    }
  });

  it('writes the selected option as a removal of that selection only (AC 20)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { column } = parts(html);
    const selected = tagsOf(column, 'filter-option').filter((tag) => attr(tag, 'aria-current') === 'true');
    const hrefs = selected.map((tag) => attr(tag, 'href') ?? '');
    expect(hrefs).toEqual([
      // The viscosity chip clears viscosity and keeps the volume; the volume chip does the reverse.
      `/categoria/aceite-de-motor?${FIXED}&volumen=4000&orden=nombre&coche=${SLUG}`,
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&orden=nombre&coche=${SLUG}`,
    ]);
  });

  it('writes an unselected option as that value set and the other selection kept', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { column } = parts(html);
    const aceaLinks = tagsOf(column.slice(column.indexOf('data-group="acea"')), 'filter-option').map((tag) => attr(tag, 'href'));
    expect(aceaLinks).toEqual([
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&volumen=4000&acea=a3-b4&orden=nombre&coche=${SLUG}`,
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&volumen=4000&acea=c3&orden=nombre&coche=${SLUG}`,
    ]);
  });

  it('keeps every selection, the brand, the sort and the car in the pagination, with the page for page 2 and 3 only (AC 21)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const base = `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&volumen=4000&orden=nombre`;
    // Page 1 is the clean path: no pagina.
    expect(hrefsOf(html, 'pagination-prev')).toEqual([`${base}&coche=${SLUG}`]);
    expect(hrefsOf(html, 'pagination-next')).toEqual([`${base}&pagina=3&coche=${SLUG}`]);
  });

  it('keeps every selection, the sort and the car in each brand chip and drops the page (AC 22)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const chips = new Set([...hrefsOf(html, 'brand-chip'), ...hrefsOf(html, 'brand-chip-all')]);
    expect([...chips].sort()).toEqual(
      [
        // The selected chip toggles its brand off; the other sets its own; "all" has none.
        `/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4000&orden=nombre&coche=${SLUG}`,
        `/categoria/aceite-de-motor?marca=mobil&viscosidad=5w-30&volumen=4000&orden=nombre&coche=${SLUG}`,
      ].sort(),
    );
    for (const href of chips) expect(namesOf(href)).not.toContain('pagina');
  });

  it('keeps every selection and the brand in the sort form as hidden fields, then the car, and never the page (AC 23)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const form = html.slice(html.indexOf('data-testid="category-sort"'), html.indexOf('</form>', html.indexOf('data-testid="category-sort"')));
    const hidden = openingTags(form)
      .filter((tag) => tag.startsWith('<input') && attr(tag, 'type') === 'hidden')
      .map((tag) => [attr(tag, 'name'), attr(tag, 'value')]);
    expect(hidden).toEqual([
      ['marca', 'castrol'],
      ['viscosidad', '5w-30'],
      ['volumen', '4000'],
      ['coche', SLUG],
    ]);
    // The form's action is the bare category path: the browser builds the query from the fields.
    expect(attr(openingTags(html).find((tag) => tag.startsWith('<form') && tag.includes('category-sort')) ?? '', 'action')).toBe('/categoria/aceite-de-motor');
  });

  it('writes the remove chips of the strip and "Quitar todos" as the link without that selection or any (AC 26)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { bar } = parts(html);
    expect(hrefsOf(bar, 'filter-active-remove')).toEqual([
      `/categoria/aceite-de-motor?${FIXED}&volumen=4000&orden=nombre&coche=${SLUG}`,
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&orden=nombre&coche=${SLUG}`,
    ]);
    expect(hrefsOf(bar, 'filter-remove-all')).toEqual([`/categoria/aceite-de-motor?${FIXED}&orden=nombre&coche=${SLUG}`]);
  });

  it('writes no link and no field with a parameter of a group that holds no selection (AC 24)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const links = everyHref(html).filter((href) => href.startsWith('/categoria/aceite-de-motor?'));
    const filterLinks = links.filter((href) => !href.includes('acea='));
    expect(filterLinks.length).toBeGreaterThan(0);
    // The only links that carry acea are the ACEA options, which set it.
    const withAcea = links.filter((href) => href.includes('acea='));
    expect(withAcea).toHaveLength(2 * 2);
    const hidden = openingTags(html).filter((tag) => tag.startsWith('<input')).map((tag) => attr(tag, 'name'));
    expect(hidden).not.toContain('acea');
  });
});

describe('the left-out note (AC 46, AC 47, AC 49, AC 52)', () => {
  const noteOf = (html: string) => {
    const at = html.indexOf('data-testid="filter-note"');
    return text(html.slice(html.indexOf('>', at) + 1, html.indexOf('</p>', at)));
  };

  it('is drawn once with a selection and a left-out product, outside the bar and the column, under the panel', async () => {
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }) }), { viscosidad: '5w-30' });
    expect(tagsOf(html, 'filter-note')).toHaveLength(1);
    const { bar, column, results } = parts(html);
    expect(count(bar, 'filter-note')).toBe(0);
    expect(count(column, 'filter-note')).toBe(0);
    expect(results.indexOf('data-testid="category-panel"')).toBeLessThan(results.indexOf('data-testid="filter-note"'));
    expect(results.indexOf('data-testid="filter-note"')).toBeLessThan(results.indexOf('data-testid="category-card"'));
    expect(noteOf(html)).toBe('12 productos no aparecen porque no indican la viscosidad SAE.');
  });

  it('names every active filter in group order, and says "producto no aparece" for one', async () => {
    const two = await renderPage(
      oilPage({ selection: select({ viscosity: '5W-30', volumeMl: 4000 }), facets: { ...FACETS, leftOutCount: 1 } }),
    );
    expect(noteOf(two)).toBe('1 producto no aparece porque no indica la viscosidad SAE o el volumen.');
  });

  it('is absent with a selection when no product was left out (AC 47)', async () => {
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }), facets: { ...FACETS, leftOutCount: 0 } }));
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
  });

  it('is absent with no selection, even when the facets say products lack a value (AC 47)', async () => {
    const html = await renderPage(oilPage({ selection: NO_ATTRIBUTE_SELECTION, facets: { ...FACETS, leftOutCount: 40 } }));
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
  });

  it('is drawn in the no-match state beside the neutral empty copy, which names no brand (AC 49, AC 50)', async () => {
    const empty = oilPage({
      selection: select({ viscosity: '15W-40' }),
      state: 'no-match',
      productCount: 0,
      products: [],
      selectedBrand: BRAND_CASTROL,
      sort: 'price-desc',
    });
    const html = await renderPage(empty, { marca: 'castrol', viscosidad: '15w-40', orden: 'precio-desc' }, selectedCar());
    expect(tagsOf(html, 'filter-note')).toHaveLength(1);
    const card = html.slice(html.indexOf('data-testid="category-empty"'), html.indexOf('</section>', html.indexOf('data-testid="category-empty"')));
    expect(text(card)).toContain(messages.Category.filterNoMatchHeading);
    expect(text(card)).toContain(messages.Category.filterNoMatchBody);
    expect(text(card)).not.toMatch(/marca/i);
    expect(text(card)).not.toContain('Castrol');
    // The way out drops the brand and every selection, keeping the sort and the car (AC 27).
    expect(hrefsOf(card, 'category-empty-action')).toEqual([`/categoria/aceite-de-motor?orden=precio-desc&coche=${SLUG}`]);
    expect(text(card)).toContain(messages.Category.filterNoMatchAction);
  });

  it('keeps the brand-only empty copy for a brand with no attribute selection (AC 50)', async () => {
    const empty = oilPage({ state: 'no-match', productCount: 0, products: [], selectedBrand: BRAND_CASTROL });
    const html = await renderPage(empty, { marca: 'castrol' });
    expect(text(html)).toContain(messages.Category.noMatchHeading);
    expect(text(html)).not.toContain(messages.Category.filterNoMatchHeading);
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
  });

  it('beside a car, states both the car counts line and the attribute note, each as itself (AC 52)', async () => {
    const withCar = oilPage({
      selection: select({ viscosity: '5W-30' }),
      fit: { fitsCount: 2, unknownCount: 1, leftOutCount: 4 },
      products: [card('uno', 'fits'), card('dos', 'fits'), card('tres', 'unknown')],
    });
    const html = await renderPage(withCar, { viscosidad: '5w-30' }, selectedCar());
    const at = html.indexOf('data-testid="category-summary"');
    const summary = text(html.slice(html.indexOf('>', at) + 1, html.indexOf('</p>', at)));
    expect(summary).toContain('2 compatibles');
    expect(summary).toContain('4 no compatibles ocultos');
    expect(summary).not.toContain('no aparecen');
    expect(noteOf(html)).toBe('12 productos no aparecen porque no indican la viscosidad SAE.');
    expect(noteOf(html)).not.toContain('oculto');
  });

  it('is not drawn when the category is empty', async () => {
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }), state: 'empty-category', productCount: 0, products: [], brands: [] }));
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
    expect(tagsOf(html, 'filter-bar')).toHaveLength(0);
  });
});

describe('brand chips under a selection (AC 26, AC 44, AC 45, A-3, A-4)', () => {
  const chipLabels = (html: string) => [...new Set(tagsOf(html, 'brand-chip').map((tag) => attr(tag, 'aria-label')))];

  it('drops a brand whose count is zero under the selection, and keeps the group while another brand remains', async () => {
    const brands = [
      { slug: 'castrol', label: 'Castrol', productCount: 2 },
      { slug: 'mobil', label: 'Mobil', productCount: 1 },
      { slug: 'shell', label: 'Shell', productCount: 0 },
    ];
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }), brands }), { viscosidad: '5w-30' });
    expect(chipLabels(html).join(' ')).toContain('Castrol');
    expect(chipLabels(html).join(' ')).toContain('Mobil');
    expect(chipLabels(html).join(' ')).not.toContain('Shell');
  });

  it('keeps the selected brand at zero so it can be removed, and keeps the group with that one chip (A-4)', async () => {
    const brands = [
      { slug: 'castrol', label: 'Castrol', productCount: 0 },
      { slug: 'mobil', label: 'Mobil', productCount: 0 },
    ];
    const castrol = brands[0];
    const html = await renderPage(
      oilPage({ selection: select({ viscosity: '5W-30' }), brands, selectedBrand: castrol, state: 'no-match', productCount: 0, products: [] }),
      { marca: 'castrol', viscosidad: '5w-30' },
    );
    expect(count(html, 'data-testid="brand-chips"')).toBe(1);
    const chips = tagsOf(html, 'brand-chip');
    expect(chips.length).toBeGreaterThan(0);
    expect(new Set(chips.map((tag) => attr(tag, 'aria-label'))).size).toBe(1);
    expect(attr(chips[0], 'aria-label')).toContain('Seleccionada');
    // Its link removes the brand and keeps the selection.
    expect(attr(chips[0], 'href')).toBe('/categoria/aceite-de-motor?viscosidad=5w-30');
  });

  it('draws no brand group for one brand with no selection, as before (AC 45)', async () => {
    const html = await renderPage(oilPage({ brands: [BRAND_CASTROL] }));
    expect(count(html, 'data-testid="brand-chips"')).toBe(0);
  });

  it('does not keep a lone selected brand without an attribute selection, as before (AC 45)', async () => {
    const html = await renderPage(oilPage({ brands: [BRAND_CASTROL], selectedBrand: BRAND_CASTROL }), { marca: 'castrol' });
    expect(count(html, 'data-testid="brand-chips"')).toBe(0);
  });
});

// D-2 and D-7 (2026-11-29): the brand lists never show "Más marcas (1)"; the one brand that would be behind it is
// drawn in the row. The page builds both lists with the shared split, so this reads the real page.
describe('the brand lists fold a single hidden brand into the row (D-2, D-7)', () => {
  const brandsOf = (n: number) =>
    Array.from({ length: n }, (_, index) => ({ slug: `marca-${index + 1}`, label: `Marca ${index + 1}`, productCount: 5 }));
  const lists = async (n: number, selectLast = false) => {
    const brands = brandsOf(n);
    const html = await renderPage(oilPage({ brands, selectedBrand: selectLast ? brands[n - 1] : null }));
    const narrowAt = html.indexOf('data-testid="brand-chips-narrow"');
    const wideAt = html.indexOf('data-testid="brand-chips-wide"');
    expect(narrowAt).toBeGreaterThan(-1);
    expect(wideAt).toBeGreaterThan(-1);
    return narrowAt < wideAt
      ? { narrow: html.slice(narrowAt, wideAt), wide: html.slice(wideAt) }
      : { narrow: html.slice(narrowAt), wide: html.slice(wideAt, narrowAt) };
  };
  const chipsIn = (html: string) => count(html, 'data-testid="brand-chip"');
  const rowOf = (html: string) => chipsIn(html.includes('<details') ? html.slice(0, html.indexOf('<details')) : html);

  it('draws 3 brands as 3 chips in the narrow row with no control (the narrow row holds 2)', async () => {
    const { narrow } = await lists(3);
    expect(rowOf(narrow)).toBe(3);
    expect(chipsIn(narrow)).toBe(3);
    expect(narrow).not.toContain('<details');
    expect(narrow).not.toContain('Más marcas');
  });

  it('still uses the control from 4 brands in the narrow list, with a count of 2', async () => {
    const { narrow } = await lists(4);
    expect(rowOf(narrow)).toBe(2);
    expect(chipsIn(narrow)).toBe(4);
    expect(text(narrow)).toContain('Más marcas (2)');
  });

  it('draws 9 brands as 9 chips in the wide row with no control (the wide row holds 8)', async () => {
    const { wide } = await lists(9);
    expect(rowOf(wide)).toBe(9);
    expect(chipsIn(wide)).toBe(9);
    expect(wide).not.toContain('<details');
    expect(wide).not.toContain('Más marcas');
  });

  it('still uses the control from 10 brands in the wide list, with a count of 2', async () => {
    const { wide } = await lists(10);
    expect(rowOf(wide)).toBe(8);
    expect(text(wide)).toContain('Más marcas (2)');
  });

  it('applies the rule per list: 9 brands are 2 and "Más marcas (7)" narrow, all 9 wide', async () => {
    const { narrow, wide } = await lists(9);
    expect(rowOf(narrow)).toBe(2);
    expect(text(narrow)).toContain('Más marcas (7)');
    expect(rowOf(wide)).toBe(9);
  });

  it('shows the folded-in brand as the selected chip, in the row, with nothing to open', async () => {
    const { narrow } = await lists(3, true);
    expect(narrow).not.toContain('<details');
    const selected = tagsOf(narrow, 'brand-chip').filter((tag) => attr(tag, 'aria-current') === 'true');
    expect(selected).toHaveLength(1);
    expect(attr(selected[0], 'aria-label')).toContain('Marca 3');
  });
});

describe('the all-left-out state under a selection (D-11)', () => {
  it('offers "Quitar los filtros" first and the car change second', async () => {
    const category = oilPage({
      selection: select({ viscosity: '5W-30' }),
      state: 'all-left-out',
      productCount: 0,
      products: [],
      fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 },
    });
    const html = await renderPage(category, { viscosidad: '5w-30' }, selectedCar());
    const section = html.slice(html.indexOf('data-testid="category-empty"'), html.indexOf('</section>', html.indexOf('data-testid="category-empty"')));
    const anchors = openingTags(section).filter((tag) => tag.startsWith('<a '));
    expect(anchors.map((tag) => attr(tag, 'data-testid'))).toEqual(['category-empty-action', 'fit-change-car']);
    expect(attr(anchors[0], 'href')).toBe(`/categoria/aceite-de-motor?coche=${SLUG}`);
    expect(text(section)).toContain(messages.Category.filterNoMatchAction);
  });
});

describe('the search page draws no filter and carries none of the parameters (AC 7, D-2)', () => {
  const QUERY = { q: 'aceite', pagina: '2', viscosidad: '5w-30', volumen: '4500', acea: 'a3-b4' };

  async function renderSearch(): Promise<string> {
    carHolder.current = selectedCar();
    searchHolder.current = {
      state: 'results',
      term: 'aceite',
      page: 2,
      pageCount: 3,
      productCount: 60,
      products: [card('uno', 'fits')],
      demoOnly: false,
      fit: { fitsCount: 30, unknownCount: 30, leftOutCount: 0, exactNoFitCount: 0 },
    };
    const { default: SearchPage } = await import('@/app/(public)/buscar/page');
    return renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve(QUERY) }));
  }

  it('reads its term, page and car only: the loader is called with them and nothing else', async () => {
    await renderSearch();
    expect(searchCalls).toHaveLength(1);
    expect(searchCalls[0]).toEqual(['aceite', 2, 1]);
  });

  it('draws no bar, no column, no group and no note', async () => {
    const html = await renderSearch();
    for (const testId of ['filter-bar', 'filter-column', 'filter-group', 'filter-note']) {
      expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
    }
  });

  it('writes no link and no form field with a parameter of a filter, so the search form and its pages never carry one', async () => {
    const html = await renderSearch();
    const fields = openingTags(html)
      .filter((tag) => tag.startsWith('<input'))
      .map((tag) => attr(tag, 'name') ?? '');
    const names = [...everyHref(html).flatMap(namesOf), ...fields];
    expect(names).toContain('q');
    expect(names).toContain('coche');
    for (const name of names) expect(['viscosidad', 'volumen', 'acea'], name).not.toContain(name);
  });
});
