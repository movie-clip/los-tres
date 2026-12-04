import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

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
  FilterStrip,
  VISIBLE_BRAND_OPTIONS,
  VISIBLE_FILTER_OPTIONS_BAR,
  VISIBLE_FILTER_OPTIONS_COLUMN,
  type CategoryFiltersView,
} from '@/components/CategoryFilters';
import { filtersView, type FilterTranslator } from '@/components/category-filter-copy';
import type { CarContext } from '@/server/car/state';
import type { CategoryBrand, CategoryProductCard, PublicCategoryPage } from '@/server/catalogue/category-page';
import {
  NO_ATTRIBUTE_SELECTION,
  categoryPageArgs,
  parseCategoryListingQuery,
  type AttributeSelection,
} from '@/server/catalogue/category-query';
import { buildFilterGroups, type AttributeFacets } from '@/server/catalogue/filter-groups';
import { categoryListingPath } from '@/server/catalogue/paths';
import { propValues } from '../support/element-props';

// S15.5 and S17.1: the filter components as markup (ACs 1 to 3, 6, 10 to 13, 17 to 22, 36, 38, 40 to 42, 46, 47,
// 60) and the category page that composes them (ACs 3, 4, 5, 6, 8, 15 to 16, 20 to 30, 39, 44, 45, 47, 49, 50, 52,
// D-3, D-11, D-18, D-19). The loader is mocked, the page is rendered (the pattern of fit-change-car-link.test.ts)
// and the copy is the real es-ES message file, so a renamed key fails here. What the loader returns for a selection
// is tests/integration/category-filters.test.ts; what a page does with it is proved here by reading the hrefs it
// writes, never by building them again.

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

const BRAND_CASTROL: CategoryBrand = { slug: 'castrol', label: 'Castrol', productCount: 3 };
const BRAND_MOBIL: CategoryBrand = { slug: 'mobil', label: 'Mobil', productCount: 2 };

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

/** The brand-group inputs of a view: the loader's brands and its selected brand. */
type BrandWorld = { brands?: CategoryBrand[]; selectedBrand?: CategoryBrand | null };

/** A drawn view as the page builds it, the links through the real listing builder; a view that is null is a case fault. */
function viewOf(
  selection: AttributeSelection,
  facets: AttributeFacets = FACETS,
  { brands = [BRAND_CASTROL, BRAND_MOBIL], selectedBrand = null }: BrandWorld = {},
): CategoryFiltersView {
  const selectedSlug = selectedBrand?.slug ?? null;
  const built = filtersView(
    t,
    { brands, selectedBrand, attributes: buildFilterGroups(facets, selection) },
    {
      brandHref: (slug) => categoryListingPath(OIL, { brand: slug, attributes: selection }),
      attributeHref: (next) => categoryListingPath(OIL, { brand: selectedSlug, attributes: next }),
      removeAllHref: categoryListingPath(OIL, {}),
      formatCount: (count) => String(count),
    },
  );
  if (built === null) throw new Error('the panel was not drawn');
  return built;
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

/**
 * Each group of a render cut at its own closing div (a group holds no div), so the bar's body or the column's
 * next sibling is not read as part of the last group. Keyed by the group's data-group.
 */
const groupsOf = (html: string): Record<string, string> =>
  Object.fromEntries(
    html
      .split('data-testid="filter-group"')
      .slice(1)
      .map((group) => [attr(`<div ${group.slice(0, group.indexOf('>') + 1)}`, 'data-group') ?? '?', group.slice(0, group.indexOf('</div>'))]),
  );
const groupHtml = (html: string, key: string): string => {
  const found = groupsOf(html)[key];
  if (found === undefined) throw new Error(`no ${key} group in the markup`);
  return found;
};

type Variant = 'bar' | 'column';
const draw = (variant: Variant, view: CategoryFiltersView) =>
  renderToStaticMarkup(createElement(variant === 'bar' ? FilterBar : FilterColumn, { view }));
const drawStrip = (view: CategoryFiltersView) => renderToStaticMarkup(createElement(FilterStrip, { view }));

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8').replaceAll('\r\n', '\n');
/** The source without its comments, so a word in prose is not a use of it. */
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// ---------------------------------------------------------------------------
// The components
// ---------------------------------------------------------------------------

describe('FilterBar (below 64rem)', () => {
  it('is a closed native details holding the summary "Filtros", with no count chip without a selection (AC 6)', () => {
    const html = draw('bar', viewOf(NO_ATTRIBUTE_SELECTION));
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    const summary = text(html.slice(html.indexOf('data-testid="filter-bar-summary"'), html.indexOf('</summary>')));
    expect(summary).toContain(messages.Category.filtersLabel);
    expect(summary).not.toMatch(/seleccionad/);
    const details = openingTags(html).find((tag) => tag.startsWith('<details'));
    expect(details).toBeDefined();
    expect(details).not.toMatch(/\sopen[=\s>]/);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<button');
  });

  it('shows the count chip with a selection, the brand counted, and the bar stays closed (AC 6)', () => {
    const one = draw('bar', viewOf(select({ volumeMl: 4000 })));
    expect(one).toContain('1 seleccionado');
    const brandAlone = draw('bar', viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: BRAND_CASTROL }));
    expect(brandAlone).toContain('1 seleccionado');
    const html = draw('bar', viewOf(select({ viscosity: '5W-30', acea: 'C3' }), FACETS, { selectedBrand: BRAND_CASTROL }));
    expect(html).toContain('3 seleccionados');
    const details = openingTags(html).find((tag) => tag.startsWith('<details'));
    expect(details).not.toMatch(/\sopen[=\s>]/);
  });

  it('holds the groups and nothing of the strip: no strip, no remove chip, no "Quitar todos", with or without a selection (AC 21)', () => {
    for (const view of [
      viewOf(NO_ATTRIBUTE_SELECTION),
      viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL }),
    ]) {
      const html = draw('bar', view);
      expect(tagsOf(html, 'filter-active')).toHaveLength(0);
      expect(tagsOf(html, 'filter-active-remove')).toHaveLength(0);
      expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
    }
  });

  it('draws the brand group first, then the attribute groups, inside the details (AC 1, 8)', () => {
    const html = draw('bar', viewOf(NO_ATTRIBUTE_SELECTION));
    expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    expect(html.indexOf('<details')).toBeLessThan(html.indexOf('data-testid="filter-group"'));
    expect(html.indexOf('data-testid="filter-group"')).toBeGreaterThan(html.indexOf('</summary>'));
  });
});

describe('FilterColumn (from 64rem)', () => {
  it('is an aside named by its h2 "Filtros" (AC 10)', () => {
    const html = draw('column', viewOf(NO_ATTRIBUTE_SELECTION));
    const [aside] = tagsOf(html, 'filter-column');
    expect(aside.startsWith('<aside')).toBe(true);
    const labelledBy = attr(aside, 'aria-labelledby');
    expect(labelledBy).not.toBeNull();
    const h2 = openingTags(html).find((tag) => tag.startsWith('<h2'));
    expect(attr(h2 ?? '', 'id')).toBe(labelledBy);
    expect(text(html.slice(html.indexOf('<h2'), html.indexOf('</h2>')))).toBe(messages.Category.filtersLabel);
  });

  it('has the count chip only as the selection asks, the brand counted (AC 10)', () => {
    expect(draw('column', viewOf(NO_ATTRIBUTE_SELECTION))).not.toMatch(/seleccionad/);
    expect(draw('column', viewOf(select({ viscosity: '5W-30' })))).toContain('1 seleccionado');
    expect(draw('column', viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: BRAND_MOBIL }))).toContain('1 seleccionado');
    expect(
      draw('column', viewOf(select({ viscosity: '5W-30', acea: 'C3' }), FACETS, { selectedBrand: BRAND_MOBIL })),
    ).toContain('3 seleccionados');
  });

  it('carries no "Quitar todos" and no strip, whatever the selection: clearing every filter is the strip\'s (AC 12)', () => {
    for (const view of [
      viewOf(NO_ATTRIBUTE_SELECTION),
      viewOf(select({ viscosity: '5W-30' })),
      viewOf(select({ viscosity: '5W-30', acea: 'C3' })),
      viewOf(select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }), FACETS, { selectedBrand: BRAND_CASTROL }),
    ]) {
      const html = draw('column', view);
      expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
      expect(tagsOf(html, 'filter-active')).toHaveLength(0);
      expect(tagsOf(html, 'filter-active-remove')).toHaveLength(0);
      expect(html).not.toContain(messages.Category.filterRemoveAll);
    }
  });

  it('draws the brand group first, then the attribute groups, every group open (AC 1, 10)', () => {
    const html = draw('column', viewOf(NO_ATTRIBUTE_SELECTION));
    expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    expect(openingTags(html).filter((tag) => tag.startsWith('<details') && !tag.includes('filter-more'))).toHaveLength(0);
  });
});

describe('FilterStrip (above the results card, at every width)', () => {
  it('renders nothing with no selection: no strip, no label, no blank band (AC 22)', () => {
    expect(drawStrip(viewOf(NO_ATTRIBUTE_SELECTION))).toBe('');
    expect(drawStrip(viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: null }))).toBe('');
  });

  it('is one element under filter-active, with the label "Quitar:" naming the list of remove chips (AC 20)', () => {
    const html = drawStrip(viewOf(select({ viscosity: '5W-30' })));
    expect(tagsOf(html, 'filter-active')).toHaveLength(1);
    expect(text(html.slice(0, html.indexOf('<ul')))).toBe(messages.Category.filterActiveLabel);
    const label = openingTags(html).find((tag) => tag.startsWith('<span') && tag.includes('id="'));
    const list = openingTags(html).find((tag) => tag.startsWith('<ul'));
    expect(attr(label ?? '', 'id')).toBe(attr(list ?? '', 'aria-labelledby'));
  });

  it('draws one remove chip per selection, brand first, then viscosity, volume and ACEA (AC 20)', () => {
    const html = drawStrip(
      viewOf(select({ acea: 'C3', volumeMl: 4000, viscosity: '5W-30' }), FACETS, { selectedBrand: BRAND_CASTROL }),
    );
    const chips = html.split('data-testid="filter-active-remove"').slice(1);
    expect(chips.map((chip) => text(chip.slice(chip.indexOf('>') + 1, chip.indexOf('</a>'))))).toEqual(['Castrol', '5W-30', '4 L', 'C3']);
  });

  it('draws each remove chip as a plain link named by its group, the brand included, with a cross hidden from assistive technology (AC 23, 34)', () => {
    const html = drawStrip(viewOf(select({ viscosity: '5W-30' }), FACETS, { selectedBrand: BRAND_CASTROL }));
    const tags = tagsOf(html, 'filter-active-remove');
    expect(tags.map((tag) => attr(tag, 'aria-label'))).toEqual([
      'Quitar filtro: marca Castrol',
      'Quitar filtro: viscosidad SAE 5W-30',
    ]);
    for (const tag of tags) expect(tag.startsWith('<a ')).toBe(true);
    const anchors = html.split('data-testid="filter-active-remove"').slice(1).map((chip) => chip.slice(0, chip.indexOf('</a>')));
    for (const anchor of anchors) expect(anchor).toContain('aria-hidden="true"');
  });

  it('has no "Quitar todos" for none and for one selection, brand or attribute (AC 25, D-3)', () => {
    expect(tagsOf(drawStrip(viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: BRAND_CASTROL })), 'filter-remove-all')).toHaveLength(0);
    expect(tagsOf(drawStrip(viewOf(select({ volumeMl: 4000 }))), 'filter-remove-all')).toHaveLength(0);
    expect(tagsOf(drawStrip(viewOf(select({ volumeMl: 4000 }))), 'filter-active-remove')).toHaveLength(1);
  });

  it('ends with the text link "Quitar todos" from two selections, named "Quitar todos los filtros" (AC 24, D-3)', () => {
    for (const view of [
      viewOf(select({ viscosity: '5W-30' }), FACETS, { selectedBrand: BRAND_CASTROL }),
      viewOf(select({ viscosity: '5W-30', volumeMl: 4000 })),
    ]) {
      const html = drawStrip(view);
      const [removeAll] = tagsOf(html, 'filter-remove-all');
      expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
      expect(removeAll.startsWith('<a ')).toBe(true);
      expect(attr(removeAll, 'aria-label')).toBe(messages.Category.filterRemoveAllLabel);
      expect(attr(removeAll, 'href')).toBe('/categoria/aceite-de-motor');
      // After the list of chips, as the last thing in the strip.
      expect(html.indexOf('data-testid="filter-remove-all"')).toBeGreaterThan(html.lastIndexOf('</ul>'));
      const after = html.slice(html.indexOf('data-testid="filter-remove-all"'));
      expect(text(after.slice(after.indexOf('>') + 1, after.indexOf('</a>')))).toBe(messages.Category.filterRemoveAll);
    }
  });

  it('is links only: no button, no script, no form, no field (AC 9, 38)', () => {
    const html = drawStrip(viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL }));
    expect(html).not.toMatch(/<button\b|<script\b|<form\b|<input\b|<select\b/);
  });
});

describe('a filter group (AC 1, 13, 14, 40, 60)', () => {
  const html = draw('column', viewOf(select({ viscosity: '5W-30' })));
  const groups = groupsOf(html);

  it('draws one group per drawn group, the brand first, each with its data-group', () => {
    expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea']);
  });

  it('is a list named by its visible label', () => {
    for (const group of Object.values(groups)) {
      const label = openingTags(group).find((tag) => tag.startsWith('<span') && tag.includes('id="'));
      const list = openingTags(group).find((tag) => tag.startsWith('<ul'));
      expect(attr(label ?? '', 'id')).toBe(attr(list ?? '', 'aria-labelledby'));
    }
    expect(text(groups.brand)).toContain(messages.Category.brandGroupLabel);
  });

  it('starts with an option and has no "all" option, in any group, at either width (AC 14, D-6)', () => {
    for (const variant of ['bar', 'column'] as const) {
      const rendered = draw(variant, viewOf(select({ viscosity: '5W-30' })));
      expect(rendered, variant).not.toContain('filter-option-all');
      expect(text(rendered), variant).not.toMatch(/Todas las marcas|Cualquier/);
      for (const [key, group] of Object.entries(groupsOf(rendered))) {
        // The first link of every group is an option: a value, or the brand.
        expect(group.indexOf('data-testid="filter-option"'), `${variant} ${key}`).toBeGreaterThan(-1);
        const firstLink = openingTags(group).find((tag) => tag.startsWith('<a '));
        expect(firstLink, `${variant} ${key}`).toContain('data-testid="filter-option"');
      }
    }
  });

  it('draws each option as a plain link with an accessible name that begins with its value (AC 13, 60)', () => {
    expect(Object.fromEntries(Object.entries(groups).map(([key, group]) => [key, tagsOf(group, 'filter-option').length]))).toEqual({
      brand: 2,
      viscosity: 2,
      volume: 2,
      acea: 2,
    });
    for (const [key, group] of Object.entries(groups)) {
      for (const tag of tagsOf(group, 'filter-option')) {
        expect(tag.startsWith('<a '), key).toBe(true);
        expect(attr(tag, 'href'), key).toMatch(/^\/categoria\/aceite-de-motor/);
        // The attribute name is "value, group: n productos"; the brand's is "Brand: n productos".
        const pattern = key === 'brand' ? /^[^,:]+: \d+ productos?(\.|$)/ : /^.+, [^,:]+: \d+ productos?(\.|$)/;
        expect(attr(tag, 'aria-label'), key).toMatch(pattern);
      }
    }
  });

  it('marks the selected option by more than colour: aria-current and a check, hidden from assistive technology (AC 13, 34)', () => {
    const viscosity = groups.viscosity;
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

  it('marks a selected brand the same way: aria-current, a check, and a name that says it is selected (AC 13)', () => {
    const brand = groupHtml(draw('column', viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: BRAND_CASTROL })), 'brand');
    const options = brand.split('data-testid="filter-option"').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf('</a>')));
    expect(options).toHaveLength(2);
    expect(options[0]).toContain('aria-hidden="true"');
    expect(options[1]).not.toContain('aria-hidden="true"');
    const tags = tagsOf(brand, 'filter-option');
    expect(attr(tags[0], 'aria-current')).toBe('true');
    expect(attr(tags[0], 'aria-label')).toContain('Seleccionada, pulsa para quitar el filtro');
    expect(attr(tags[1], 'aria-current')).toBeNull();
  });

  it('shows the brand name and its count as two parts of one chip (AC 36)', () => {
    const chip = groups.brand.slice(groups.brand.indexOf('data-testid="filter-option"'));
    const anchor = chip.slice(0, chip.indexOf('</a>'));
    expect(anchor).toMatch(/<span class="[^"]*">Castrol<\/span><span class="[^"]*">3<\/span>/);
  });

  it('writes the volume values as written and the visible count after the value', () => {
    const volume = groups.volume;
    expect(text(volume)).toContain('4 L');
    expect(text(volume)).toContain('4,5 L');
    expect(text(volume).indexOf('4 L')).toBeLessThan(text(volume).indexOf('4,5 L'));
    expect(text(volume)).not.toMatch(/4000|4500/);
  });
});

describe('the overflow of an attribute group (US-15.5 AC 42, AC 17)', () => {
  const TWELVE = [
    '0W-16', '0W-20', '0W-30', '0W-40', '5W-20', '5W-30', '5W-40', '5W-50', '10W-30', '10W-40', '10W-50', '15W-40',
  ];
  const many = (n: number): AttributeFacets => ({
    ...FACETS,
    viscosity: TWELVE.slice(0, n).map((value) => ({ value, count: 1 })),
  });
  const viscosityGroup = (variant: Variant, selection: AttributeSelection, n: number) =>
    groupHtml(draw(variant, viewOf(selection, many(n))), 'viscosity');
  const beforeMore = (group: string) => group.slice(0, group.indexOf('data-testid="filter-more"'));

  it('shows 8 options in the bar and 6 in the column, the rest behind one details', () => {
    expect(VISIBLE_FILTER_OPTIONS_BAR).toBe(8);
    expect(VISIBLE_FILTER_OPTIONS_COLUMN).toBe(6);
    const bar = viscosityGroup('bar', NO_ATTRIBUTE_SELECTION, 12);
    const column = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 12);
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
    expect(count(viscosityGroup('bar', NO_ATTRIBUTE_SELECTION, 8), 'filter-more')).toBe(0);
    expect(count(viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 6), 'filter-more')).toBe(0);
  });

  // D-6: an overflow that would hide exactly one option draws it in the row, so no control ever reads "(1)".
  it('draws all options and no control for the one that would be hidden: 9 in the bar, 7 in the column (D-6)', () => {
    const bar = viscosityGroup('bar', NO_ATTRIBUTE_SELECTION, VISIBLE_FILTER_OPTIONS_BAR + 1);
    const column = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, VISIBLE_FILTER_OPTIONS_COLUMN + 1);
    expect(count(bar, 'data-testid="filter-more"')).toBe(0);
    expect(count(column, 'data-testid="filter-more"')).toBe(0);
    expect(count(bar, 'data-testid="filter-option"')).toBe(9);
    expect(count(column, 'data-testid="filter-option"')).toBe(7);
    expect(text(bar)).not.toContain('Más viscosidades');
    expect(text(column)).not.toContain('Más viscosidades');
  });

  it('draws the control from two hidden options: 10 in the bar, 8 in the column, each with a count of 2 (D-6)', () => {
    const bar = viscosityGroup('bar', NO_ATTRIBUTE_SELECTION, 10);
    const column = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 8);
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
    const bar9 = viscosityGroup('bar', NO_ATTRIBUTE_SELECTION, 9);
    const column9 = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 9);
    expect(count(bar9, 'data-testid="filter-more"')).toBe(0);
    expect(count(beforeMore(column9), 'data-testid="filter-option"')).toBe(6);
    expect(text(column9)).toContain('Más viscosidades (3)');

    const bar7 = viscosityGroup('bar', NO_ATTRIBUTE_SELECTION, 7);
    const column7 = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 7);
    expect(count(bar7, 'data-testid="filter-more"')).toBe(0);
    expect(count(column7, 'data-testid="filter-more"')).toBe(0);
    expect(count(column7, 'data-testid="filter-option"')).toBe(7);
  });

  it('keeps a selected option in the row, with nothing to open, when the rule folded it in (D-6)', () => {
    const column = viscosityGroup('column', select({ viscosity: '5W-30' }), 7);
    expect(count(column, 'data-testid="filter-more"')).toBe(0);
    expect(count(column, 'aria-current="true"')).toBe(1);
  });

  it('is closed on load, and open on load when the selected option is behind it (AC 19)', () => {
    const closed = viscosityGroup('column', select({ viscosity: '0W-16' }), 12);
    expect(tagsOf(closed, 'filter-more')[0]).not.toMatch(/\sopen[=\s>]/);

    const open = viscosityGroup('column', select({ viscosity: '15W-40' }), 12);
    expect(tagsOf(open, 'filter-more')[0]).toMatch(/\sopen[=\s>]/);
  });

  it('draws the options behind the control as the same links', () => {
    const column = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 12);
    const behind = column.slice(column.indexOf('data-testid="filter-more"'));
    expect(hrefsOf(behind, 'filter-option')).toHaveLength(6);
    expect(hrefsOf(behind, 'filter-option').every((href) => href.startsWith('/categoria/aceite-de-motor?viscosidad='))).toBe(true);
  });
});

// A-2, AC 17 to 19, 36: the brand group is split by the same rule as the others, at six in both renders.
describe('the overflow of the brand group: six options in both renders (AC 17, 18, 19, 36)', () => {
  const brandsOf = (n: number): CategoryBrand[] =>
    Array.from({ length: n }, (_, index) => ({ slug: `marca-${index + 1}`, label: `Marca ${index + 1}`, productCount: 5 }));
  const brandGroup = (variant: Variant, n: number, selected: number | null = null) => {
    const brands = brandsOf(n);
    return groupHtml(
      draw(variant, viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { brands, selectedBrand: selected === null ? null : brands[selected - 1] })),
      'brand',
    );
  };
  const optionsIn = (html: string) => count(html, 'data-testid="filter-option"');
  const rowOf = (html: string) => optionsIn(html.includes('<details') ? html.slice(0, html.indexOf('<details')) : html);

  it('pins six options in the row, the same constant for both renders', () => {
    expect(VISIBLE_BRAND_OPTIONS).toBe(6);
  });

  it.each(['bar', 'column'] as const)('draws 6 brands as 6 options and no control in the %s', (variant) => {
    const group = brandGroup(variant, 6);
    expect(optionsIn(group)).toBe(6);
    expect(group).not.toContain('<details');
    expect(group).not.toContain('Más marcas');
  });

  it.each(['bar', 'column'] as const)('draws 7 brands as 7 options in the row, no control: the one-item rule with six, in the %s', (variant) => {
    const group = brandGroup(variant, 7);
    expect(rowOf(group)).toBe(7);
    expect(optionsIn(group)).toBe(7);
    expect(group).not.toContain('<details');
    expect(group).not.toContain('Más marcas');
  });

  it.each(['bar', 'column'] as const)('draws 8 brands as 6 in the row and "Más marcas (2)" behind a closed control in the %s', (variant) => {
    const group = brandGroup(variant, 8);
    expect(rowOf(group)).toBe(6);
    expect(optionsIn(group)).toBe(8);
    expect(text(group)).toContain('Más marcas (2)');
    expect(tagsOf(group, 'filter-more')).toHaveLength(1);
    expect(tagsOf(group, 'filter-more')[0]).not.toMatch(/\sopen[=\s>]/);
  });

  it.each(['bar', 'column'] as const)('draws 15 brands, the root of the demo, as 6 and "Más marcas (9)" in the %s', (variant) => {
    const group = brandGroup(variant, 15);
    expect(rowOf(group)).toBe(6);
    expect(optionsIn(group)).toBe(15);
    expect(text(group)).toContain('Más marcas (9)');
  });

  it('draws the same row and the same count in the bar and in the column, never "(1)" (A-2)', () => {
    for (let n = 2; n <= 20; n += 1) {
      const bar = brandGroup('bar', n);
      const column = brandGroup('column', n);
      expect(rowOf(bar), `${n} brands`).toBe(rowOf(column));
      expect(text(bar), `${n} brands`).toBe(text(column));
      expect(text(bar), `${n} brands`).not.toContain('Más marcas (1)');
    }
  });

  it.each(['bar', 'column'] as const)('keeps the options behind the control as the same brand links, each once, in the %s', (variant) => {
    const group = brandGroup(variant, 12);
    const hrefs = hrefsOf(group, 'filter-option');
    expect(hrefs).toHaveLength(12);
    expect(new Set(hrefs).size).toBe(12);
    expect(hrefs.every((href) => href.startsWith('/categoria/aceite-de-motor?marca=marca-'))).toBe(true);
    expect(hrefsOf(group.slice(group.indexOf('data-testid="filter-more"')), 'filter-option')).toHaveLength(6);
  });

  it.each(['bar', 'column'] as const)('opens the control when the selected brand is behind it, and marks it once, in the %s (AC 19)', (variant) => {
    const group = brandGroup(variant, 15, 15);
    expect(tagsOf(group, 'filter-more')[0]).toMatch(/\sopen[=\s>]/);
    expect(count(group, 'aria-current="true"')).toBe(1);
  });

  it.each(['bar', 'column'] as const)('leaves the control closed when the selected brand is in the row, in the %s', (variant) => {
    const group = brandGroup(variant, 15, 2);
    expect(tagsOf(group, 'filter-more')[0]).not.toMatch(/\sopen[=\s>]/);
    expect(count(group, 'aria-current="true"')).toBe(1);
  });

  it.each(['bar', 'column'] as const)('shows the folded-in seventh brand as the selected option in the row, with nothing to open, in the %s', (variant) => {
    const group = brandGroup(variant, 7, 7);
    expect(group).not.toContain('<details');
    const selected = tagsOf(group, 'filter-option').filter((tag) => attr(tag, 'aria-current') === 'true');
    expect(selected).toHaveLength(1);
    expect(attr(selected[0], 'aria-label')).toContain('Marca 7');
  });

  it('keeps a brand name of 30 characters whole in its own span, the count in a span of its own (AC 36)', () => {
    const long = 'Fabricante de lubricantes SA X';
    expect(long).toHaveLength(30);
    const group = groupHtml(
      draw('column', viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { brands: [{ slug: 'larga', label: long, productCount: 4 }, BRAND_MOBIL] })),
      'brand',
    );
    const anchor = group.slice(group.indexOf('data-testid="filter-option"'));
    expect(anchor.slice(0, anchor.indexOf('</a>'))).toMatch(new RegExp(`<span class="[^"]*">${long}</span><span class="[^"]*">4</span>`));
    expect(group).not.toContain('…');
  });

  it('escapes a brand label as text', () => {
    const group = groupHtml(
      draw('column', viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { brands: [{ slug: 'x', label: '<b>x</b>', productCount: 1 }, BRAND_MOBIL] })),
      'brand',
    );
    expect(group).not.toContain('<b>');
    expect(group).toContain('&lt;b&gt;');
  });
});

// D-1 (2026-11-29): a group drawn under AC 35 that is left with no option and no selection keeps its place and
// shows one line of text instead of an option that would link to the page it is on.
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

  describe.each(['bar', 'column'] as const)('in the %s', (variant) => {
    const html = draw(variant, viewOf(select({ viscosity: '5W-30' }), EMPTY_ACEA));
    const { brand, viscosity, volume, acea } = groupsOf(html);

    it('still draws the group, in its place, with its label', () => {
      expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea']);
      expect(text(acea)).toContain(messages.Category.filterGroup.acea);
    });

    it('draws the one line in place of the list: no ul, no option, no link', () => {
      expect(tagsOf(html, 'filter-group-empty')).toHaveLength(1);
      expect(tagsOf(acea, 'filter-group-empty')[0].startsWith('<p')).toBe(true);
      expect(text(acea)).toContain(messages.Category.filterNoOptions);
      expect(acea).not.toContain('<ul');
      expect(acea).not.toContain('<a ');
      expect(acea).not.toContain('<details');
      expect(tagsOf(acea, 'filter-option')).toHaveLength(0);
    });

    it('makes the line plain text: no aria-current, no tabindex, no role', () => {
      const [line] = tagsOf(acea, 'filter-group-empty');
      expect(attr(line, 'aria-current')).toBeNull();
      expect(attr(line, 'tabindex')).toBeNull();
      expect(attr(line, 'role')).toBeNull();
    });

    it('leaves the groups that still have options as they were, the brand group included', () => {
      for (const group of [brand, viscosity, volume]) {
        expect(group).toContain('<ul');
        expect(tagsOf(group, 'filter-group-empty')).toHaveLength(0);
      }
    });
  });

  it('draws a line in each group left with nothing, and keeps the options of the one that holds the selection', () => {
    // The ACEA selection keeps its own group (C3 at 0, A-4); the other two hold no option and no selection.
    const html = draw('column', viewOf(select({ acea: 'C3' }), NOTHING_LEFT));
    const groups = groupsOf(html);
    expect(Object.keys(groups)).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    expect(tagsOf(html, 'filter-group-empty')).toHaveLength(2);
    expect(tagsOf(groups.viscosity, 'filter-group-empty')).toHaveLength(1);
    expect(tagsOf(groups.volume, 'filter-group-empty')).toHaveLength(1);
    expect(tagsOf(groups.acea, 'filter-group-empty')).toHaveLength(0);
    // The brand group has options of its own and never draws the line.
    expect(tagsOf(groups.brand, 'filter-group-empty')).toHaveLength(0);
  });

  it('keeps the options of a group that holds a selection, the selected option at 0 included (AC 34, A-4)', () => {
    const acea = groupHtml(draw('bar', viewOf(select({ acea: 'C3' }), EMPTY_ACEA)), 'acea');
    expect(tagsOf(acea, 'filter-group-empty')).toHaveLength(0);
    // The selected option is a real link that clears the selection, and it is the current choice.
    const options = tagsOf(acea, 'filter-option');
    expect(options).toHaveLength(1);
    expect(attr(options[0], 'aria-current')).toBe('true');
    expect(attr(options[0], 'href')).toBe('/categoria/aceite-de-motor');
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

describe('the bar, the column and the strip on one page', () => {
  it('share no id, so the renders never collide', () => {
    const view = viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL });
    const html = renderToStaticMarkup(
      createElement('div', null, createElement(FilterBar, { view }), createElement(FilterColumn, { view }), createElement(FilterStrip, { view })),
    );
    const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('draw the same groups and the same option links', () => {
    const view = viewOf(select({ acea: 'C3' }), FACETS, { selectedBrand: BRAND_MOBIL });
    const bar = draw('bar', view);
    const column = draw('column', view);
    expect(hrefsOf(bar, 'filter-option')).toEqual(hrefsOf(column, 'filter-option'));
    expect(tagsOf(bar, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(
      tagsOf(column, 'filter-group').map((tag) => attr(tag, 'data-group')),
    );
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
// The stylesheet facts the markup cannot show (AC 10, 11, 31, 36). Layout and look are ux-review's; these are the
// rules a refactor could drop without any markup test noticing.
// ---------------------------------------------------------------------------

describe('the panel stylesheet (AC 10, 11, 31, 36)', () => {
  const css = read('src/components/CategoryFilters.module.css');
  const media = /@media \(min-width: 64rem\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  const ruleBody = (source: string, selector: string) =>
    new RegExp(`(?:^|\\n)[ ]*${selector.replaceAll('.', '\\.')} \\{([^}]*)\\}`).exec(source)?.[1] ?? '';

  it('has one breakpoint, 64rem, and no other media query (AC 31)', () => {
    expect([...css.matchAll(/@media[^{]*\{/g)].map((match) => match[0])).toEqual(['@media (min-width: 64rem) {']);
  });

  it('draws the column from 64rem only and the bar below it: the bar is hidden in the 64rem block, the column hidden outside it (AC 11)', () => {
    expect(media).not.toBe('');
    expect(ruleBody(media, '.bar')).toMatch(/display:\s*none/);
    expect(ruleBody(css.replace(media, ''), '.column')).toMatch(/display:\s*none/);
    expect(ruleBody(media, '.column')).toMatch(/display:\s*block/);
  });

  it('gives every option, remove chip and bar summary the tap-target height (AC 32)', () => {
    expect(/(?:^|\n)\.chip,\n\.summary \{([^}]*)\}/.exec(css)?.[1]).toMatch(/min-height:\s*var\(--tap-target\)/);
  });

  it('lets a long name wrap inside its chip instead of pushing the count out (AC 36)', () => {
    const name = ruleBody(css, '.name');
    expect(name).toMatch(/min-width:\s*0/);
    expect(name).toMatch(/overflow-wrap:\s*anywhere/);
    expect(name).not.toMatch(/text-overflow|white-space:\s*nowrap/);
  });
});

// ---------------------------------------------------------------------------
// No script (AC 9, 38)
// ---------------------------------------------------------------------------

describe('the panel needs no script (AC 9, 38)', () => {
  it.each([
    'src/components/CategoryFilters.tsx',
    'src/components/category-filter-copy.ts',
    'src/components/CategoryResultsPanel.tsx',
    'src/app/(public)/categoria/[slug]/page.tsx',
  ])('%s is not a client module and holds no state or effect hook', (file) => {
    const source = read(file);
    expect(source).not.toMatch(/^\s*['"]use client['"]/m);
    expect(source).not.toMatch(/\buse(State|Effect|LayoutEffect|Reducer|Transition|Optimistic|ActionState)\b/);
    expect(source).not.toMatch(/\bonChange\b|\bonClick\b/);
  });

  // S17.1b (AC 18, 29): the sort control left the list above because it is the one script on the category controls.
  // The pin keeps forbidding script everywhere else, and states what the one script may be and may not do.
  it('keeps the sort control the one client module among the category controls (AC 18)', () => {
    const controls = readdirSync(path.join(process.cwd(), 'src/components')).filter((name) => /^(Category|category-|sort-).+\.tsx?$/.test(name));
    expect(controls.length, 'the scan must not go vacuous').toBeGreaterThanOrEqual(6);
    const clientModules = controls.filter((name) => /^\s*['"]use client['"]/m.test(read(`src/components/${name}`)));
    expect(clientModules).toEqual(['CategorySort.tsx']);
  });

  it('keeps the sort control a client module that decides its own commits (AC 1, 13)', () => {
    const source = read('src/components/CategorySort.tsx');
    expect(source).toMatch(/^\s*['"]use client['"]/m);
    expect(source).toMatch(/\bonChange\b/);
    expect(source).toMatch(/\bonKeyDown\b/);
  });

  it('makes the one request through the form itself, so the browser builds the address (AC 1 to 5, 20)', () => {
    const source = stripComments(read('src/components/CategorySort.tsx'));
    expect(source).toMatch(/\.form\?\.requestSubmit\(\)/);
    // Not the form's other ways out: a hand-built address, a request of its own, or a soft navigation.
    expect(source).not.toMatch(/\.submit\(|next\/(form|navigation)|\bnew URL\b|\bURLSearchParams\b|\.assign\(|\.replace\(/);
  });

  it.each(['src/components/CategorySort.tsx', 'src/components/sort-commit.ts'])(
    '%s stores nothing, logs nothing and makes no request of its own (AC 19, 20)',
    (file) => {
      const source = stripComments(read(file));
      expect(source).not.toMatch(
        /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bcookie\b|\bfetch\b|\bXMLHttpRequest\b|\bsendBeacon\b|\bWebSocket\b|\bconsole\b|\blocation\b|\bhistory\b|\brouter\b/i,
      );
    },
  );

  it('keeps the commit rules in a plain module: not a client module, no import, no React (AC 1, 6, 13)', () => {
    const source = stripComments(read('src/components/sort-commit.ts'));
    expect(source).not.toMatch(/^\s*['"]use client['"]/m);
    expect(source).not.toMatch(/^\s*import\b|\brequire\(|\bdocument\b|\bwindow\b/m);
  });

  it.each([
    'src/components/CategoryFilters.tsx',
    'src/components/category-filter-copy.ts',
    'src/components/CategoryResultsPanel.tsx',
  ])('%s imports neither the sort control nor its rules: the panel stays server code (AC 18)', (file) => {
    expect(read(file)).not.toMatch(/\bCategorySort\b|\bsort-commit\b/);
  });

  it('draws the bar, the column and the strip with links and native disclosures only: no button, field, form, radio or script', () => {
    const view = viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL });
    for (const html of [draw('bar', view), draw('column', view), drawStrip(view)]) {
      expect(html).not.toMatch(/<button\b|<input\b|<select\b|<form\b|<script\b|type="radio"|type="checkbox"/);
      expect(html).not.toContain(' onchange=');
      expect(text(html)).not.toMatch(/Aplicar/);
    }
  });

  it('reaches every control as a link: each option, remove chip and "Quitar todos" is an anchor with an href', () => {
    const view = viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL });
    const html = draw('column', view) + drawStrip(view);
    for (const testId of ['filter-option', 'filter-active-remove', 'filter-remove-all']) {
      const tags = tagsOf(html, testId);
      expect(tags.length, testId).toBeGreaterThan(0);
      for (const tag of tags) {
        expect(tag.startsWith('<a '), testId).toBe(true);
        expect(attr(tag, 'href'), testId).toMatch(/^\/categoria\//);
      }
    }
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

const card = (slug: string, fitGroup: CategoryProductCard['fitGroup'] = null): CategoryProductCard => ({
  slug,
  title: `Aceite ${slug}`,
  brand: 'Castrol',
  lowestPriceCents: 1999,
  offerCount: 2,
  shopCount: 2,
  categorySlug: OIL,
  partNumber: null,
  fitGroup,
  // An oil row holding none of the three: no tag and no per-litre line (S17.2 AC 5).
  oil: { viscosity: null, volumeMl: null, acea: null, pricePerLitreCents: null },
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
    withoutVolumeCount: 0,
    ...rest,
  };
}

/** The element tree the page returns, before it is rendered: the props it hands to its client components. */
async function pageElement(
  category: PublicCategoryPage | null,
  query: Record<string, string | string[]> = {},
  car: CarContext = NO_CAR,
  slug: string = category?.slug ?? OIL,
) {
  carHolder.current = car;
  categoryHolder.current = category;
  const { default: CategoryPage } = await import('@/app/(public)/categoria/[slug]/page');
  return await CategoryPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) });
}

async function renderPage(
  category: PublicCategoryPage | null,
  query: Record<string, string | string[]> = {},
  car: CarContext = NO_CAR,
  slug: string = category?.slug ?? OIL,
): Promise<string> {
  return renderToStaticMarkup(await pageElement(category, query, car, slug));
}

/**
 * The page cut into its bar, its column and the results beside it. The strip is in the results, never in the bar
 * or the column (AC 21).
 */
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

describe('the page with the panel drawn and no selection (AC 1, 4, 8, 22, 47)', () => {
  it('draws the bar, the column and the groups twice, and no note, strip or remove-all', async () => {
    const html = await renderPage(oilPage());
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(html, 'filter-group')).toHaveLength(8);
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
  });

  it('draws the brand group first in the bar and in the column, then the three attribute groups (AC 1)', async () => {
    const { bar, column } = parts(await renderPage(oilPage()));
    for (const part of [bar, column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    }
  });

  it('puts the column beside the results and the bar before them, the sort in the results (AC 4)', async () => {
    const html = await renderPage(oilPage());
    const { bar, column, results } = parts(html);
    expect(html.indexOf('data-testid="filter-bar"')).toBeLessThan(html.indexOf('<aside'));
    for (const testId of ['category-panel', 'category-sort']) {
      expect(count(results, `data-testid="${testId}"`), testId).toBeGreaterThan(0);
      expect(count(column, `data-testid="${testId}"`), testId).toBe(0);
      expect(count(bar, `data-testid="${testId}"`), testId).toBe(0);
    }
  });

  it('keeps every brand option in the panel and none in the results card: the card holds the count and the sort only (AC 4)', async () => {
    const html = await renderPage(oilPage());
    const panelAt = html.indexOf('data-testid="category-panel"');
    const card = html.slice(panelAt, html.indexOf('</section>', panelAt));
    expect(card).toContain('data-testid="category-summary"');
    expect(card).toContain('data-testid="category-sort"');
    expect(card).not.toMatch(/filter-option|filter-group|<hr\b|<a /);
    for (const testId of ['brand-chips', 'brand-chips-wide', 'brand-chips-narrow', 'brand-chip', 'brand-chip-all', 'brand-more', 'filter-option-all']) {
      expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
    }
    expect(text(html)).not.toMatch(/Todas las marcas|Cualquier/);
    // The brand names are written in the bar and in the column, once each.
    expect(hrefsOf(parts(html).column, 'filter-option').filter((href) => href.includes('marca='))).toHaveLength(2);
  });

  it('draws the group wrapper whenever the panel draws (D-5)', async () => {
    const html = await renderPage(oilPage());
    expect(html).toMatch(/class="_withFilters_/);
    expect(html).toMatch(/class="_results_/);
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

describe('the one-brand page draws no panel; a selected brand draws it (AC 2, 3, 28, 51; A-1)', () => {
  const noGroup = { groups: [], selection: NO_ATTRIBUTE_SELECTION, activeKeys: [], leftOutCount: 0 };
  const PANEL_IDS = ['filter-bar', 'filter-column', 'filter-group', 'filter-active', 'filter-remove-all', 'filter-note'];

  it('draws no bar, no column, no strip and no wrapper for one brand and no attribute group (AC 3)', async () => {
    const html = await renderPage(oilPage({ attributeFilter: noGroup, brands: [BRAND_CASTROL] }));
    for (const testId of PANEL_IDS) expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
    expect(html).not.toMatch(/class="_withFilters_/);
    expect(html).not.toMatch(/class="_results_/);
    // The count and the sort row is still there, full width.
    expect(count(html, 'data-testid="category-panel"')).toBe(1);
    expect(count(html, 'data-testid="category-sort"')).toBe(1);
  });

  it('is the same markup for an empty attribute filter and for none, and for no brand at all (AC 3)', async () => {
    const one = await renderPage(oilPage({ attributeFilter: noGroup, brands: [BRAND_CASTROL] }));
    expect(await renderPage(oilPage({ attributeFilter: null, brands: [BRAND_CASTROL] }))).toBe(one);
    const none = await renderPage(oilPage({ attributeFilter: null, brands: [] }));
    for (const testId of PANEL_IDS) expect(count(none, `data-testid="${testId}"`), testId).toBe(0);
  });

  it('draws no panel when the one other brand holds no product: a brand at 0 is not a choice (AC 2)', async () => {
    const html = await renderPage(
      oilPage({ attributeFilter: null, brands: [BRAND_CASTROL, { slug: 'shell', label: 'Shell', productCount: 0 }] }),
    );
    for (const testId of PANEL_IDS) expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
  });

  it('draws the panel for the same one brand once it is selected: Marca alone, selected, with its strip chip (AC 28, A-1)', async () => {
    const html = await renderPage(
      oilPage({ attributeFilter: null, brands: [BRAND_CASTROL], selectedBrand: BRAND_CASTROL }),
      { marca: 'castrol' },
    );
    const { bar, column, results } = parts(html);
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    for (const part of [bar, column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand']);
      const options = tagsOf(part, 'filter-option');
      expect(options).toHaveLength(1);
      expect(attr(options[0], 'aria-current')).toBe('true');
      // Pressing it removes the brand: the bare listing.
      expect(attr(options[0], 'href')).toBe('/categoria/aceite-de-motor');
      expect(text(part)).toContain('1 seleccionado');
    }
    expect(hrefsOf(results, 'filter-active-remove')).toEqual(['/categoria/aceite-de-motor']);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
  });

  it('draws no panel and no strip for a category with no public product, brands or not (AC 5)', async () => {
    const html = await renderPage(
      oilPage({ state: 'empty-category', productCount: 0, products: [], selectedBrand: BRAND_CASTROL, selection: select({ viscosity: '5W-30' }) }),
      { marca: 'castrol', viscosidad: '5w-30' },
    );
    for (const testId of [...PANEL_IDS, 'category-sort', 'category-panel']) {
      expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
    }
    expect(count(html, 'data-testid="category-empty"')).toBe(1);
  });
});

describe('a category without attribute filters draws the brand group alone and ignores the parameters (AC 5, 6, 45)', () => {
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
    expect(count(html, 'data-testid="filter-note"')).toBe(0);
  });

  it('draws the panel with the brand group alone, and no attribute group, in both renders (AC 45)', async () => {
    const html = await renderPage({ ...OTHER, sort: 'name' }, QUERY, selectedCar());
    const { bar, column } = parts(html);
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    for (const part of [bar, column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand']);
    }
  });

  it('keeps the links it always wrote: the brand, the sort, the page and the car', async () => {
    const html = await renderPage({ ...OTHER, sort: 'name' }, QUERY, selectedCar());
    const prev = hrefsOf(html, 'pagination-prev');
    const next = hrefsOf(html, 'pagination-next');
    expect(prev).toEqual([`/categoria/filtros-de-aire?marca=castrol&orden=nombre&coche=${SLUG}`]);
    expect(next).toEqual([`/categoria/filtros-de-aire?marca=castrol&orden=nombre&pagina=3&coche=${SLUG}`]);
  });

  it('writes the brand options and the one strip chip on the category itself, with the sort and the car kept (AC 39)', async () => {
    const html = await renderPage({ ...OTHER, sort: 'name' }, QUERY, selectedCar());
    const { column, results } = parts(html);
    expect(hrefsOf(column, 'filter-option')).toEqual([
      `/categoria/filtros-de-aire?orden=nombre&coche=${SLUG}`,
      `/categoria/filtros-de-aire?marca=mobil&orden=nombre&coche=${SLUG}`,
    ]);
    expect(hrefsOf(results, 'filter-active-remove')).toEqual([`/categoria/filtros-de-aire?orden=nombre&coche=${SLUG}`]);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
  });
});

describe('a selection keeps itself and the rest in every link of the page (AC 15, 16, 20 to 24, 39)', () => {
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
  const CAR_END = `orden=nombre&coche=${SLUG}`;

  /** The option links of the attribute groups of one render, the brand group left out. */
  const attributeLinks = (scope: string) =>
    Object.entries(groupsOf(scope))
      .filter(([key]) => key !== 'brand')
      .flatMap(([, group]) => hrefsOf(group, 'filter-option'));

  it('writes every attribute option link without pagina, with the brand, the sort and the car kept, coche last once (AC 16, AC 39)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { bar, column } = parts(html);
    for (const scope of [bar, column]) {
      const links = attributeLinks(scope);
      expect(links.length).toBe(6);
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

  it('writes the brand options: the selected one removes the brand, the other replaces it, both keeping the selections, the sort and the car (AC 15, 16)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { bar, column } = parts(html);
    for (const scope of [bar, column]) {
      expect(hrefsOf(groupHtml(scope, 'brand'), 'filter-option')).toEqual([
        // Castrol is selected: its link clears the brand and keeps the viscosity and the volume.
        `/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4000&${CAR_END}`,
        `/categoria/aceite-de-motor?marca=mobil&viscosidad=5w-30&volumen=4000&${CAR_END}`,
      ]);
    }
  });

  it('writes each brand link with no pagina, coche last and once (AC 16, 39)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    for (const href of hrefsOf(groupHtml(parts(html).column, 'brand'), 'filter-option')) {
      const names = namesOf(href);
      expect(names, href).not.toContain('pagina');
      expect(names.at(-1), href).toBe('coche');
      expect(names.filter((name) => name === 'coche'), href).toHaveLength(1);
    }
  });

  it('writes the selected option of each group as a removal of that selection only (AC 15)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { column } = parts(html);
    const selected = tagsOf(column, 'filter-option').filter((tag) => attr(tag, 'aria-current') === 'true');
    const hrefs = selected.map((tag) => attr(tag, 'href') ?? '');
    expect(hrefs).toEqual([
      // The brand chip clears the brand, the viscosity chip clears viscosity and the volume chip clears volume.
      `/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4000&${CAR_END}`,
      `/categoria/aceite-de-motor?${FIXED}&volumen=4000&${CAR_END}`,
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&${CAR_END}`,
    ]);
  });

  it('writes an unselected option as that value set and the other selections kept (AC 16)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { column } = parts(html);
    const aceaLinks = hrefsOf(groupHtml(column, 'acea'), 'filter-option');
    expect(aceaLinks).toEqual([
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&volumen=4000&acea=a3-b4&${CAR_END}`,
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&volumen=4000&acea=c3&${CAR_END}`,
    ]);
  });

  it('keeps every selection, the brand, the sort and the car in the pagination, with the page for page 2 and 3 only (AC 21)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const base = `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&volumen=4000&orden=nombre`;
    // Page 1 is the clean path: no pagina.
    expect(hrefsOf(html, 'pagination-prev')).toEqual([`${base}&coche=${SLUG}`]);
    expect(hrefsOf(html, 'pagination-next')).toEqual([`${base}&pagina=3&coche=${SLUG}`]);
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

  it('writes the remove chips of the strip as the link without that selection only, brand first (AC 20, 23)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { results } = parts(html);
    expect(hrefsOf(results, 'filter-active-remove')).toEqual([
      `/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4000&${CAR_END}`,
      `/categoria/aceite-de-motor?${FIXED}&volumen=4000&${CAR_END}`,
      `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&${CAR_END}`,
    ]);
  });

  it('writes "Quitar todos" as the listing with no brand and no attribute, keeping the sort and the car, dropping the page (AC 24, D-3)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    expect(hrefsOf(parts(html).results, 'filter-remove-all')).toEqual([`/categoria/aceite-de-motor?${CAR_END}`]);
  });

  it('writes "Quitar todos" as the bare listing with the default sort and no car, and with the sort alone (AC 24, 39)', async () => {
    const bare = await renderPage({ ...PAGE, sort: 'price-asc' }, { marca: 'castrol', viscosidad: '5w-30' });
    expect(hrefsOf(parts(bare).results, 'filter-remove-all')).toEqual(['/categoria/aceite-de-motor']);
    const sorted = await renderPage(PAGE, QUERY);
    expect(hrefsOf(parts(sorted).results, 'filter-remove-all')).toEqual(['/categoria/aceite-de-motor?orden=nombre']);
  });

  it('puts coche on none of the links of the panel and the strip without a car (AC 39)', async () => {
    const html = await renderPage(PAGE, QUERY);
    const { bar, column, results } = parts(html);
    const panelLinks = [
      ...hrefsOf(bar, 'filter-option'),
      ...hrefsOf(column, 'filter-option'),
      ...hrefsOf(results, 'filter-active-remove'),
      ...hrefsOf(results, 'filter-remove-all'),
    ];
    expect(panelLinks.length).toBeGreaterThan(10);
    for (const href of panelLinks) expect(namesOf(href), href).not.toContain('coche');
  });

  it('writes no link and no field with a parameter of a group that holds no selection (AC 39)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const links = everyHref(html).filter((href) => href.startsWith('/categoria/aceite-de-motor?'));
    const filterLinks = links.filter((href) => !href.includes('acea='));
    expect(filterLinks.length).toBeGreaterThan(0);
    // The only links that carry acea are the ACEA options, which set it: two options, drawn twice.
    const withAcea = links.filter((href) => href.includes('acea='));
    expect(withAcea).toHaveLength(2 * 2);
    const hidden = openingTags(html).filter((tag) => tag.startsWith('<input')).map((tag) => attr(tag, 'name'));
    expect(hidden).not.toContain('acea');
  });
});

describe('the strip and the panel on the page (AC 20 to 22, 26, 30, D-3, D-18)', () => {
  const stripChips = (html: string) => tagsOf(parts(html).results, 'filter-active-remove').map((tag) => attr(tag, 'aria-label'));

  it('is absent with no selection, and no blank band stands where it would be (AC 22)', async () => {
    const html = await renderPage(oilPage());
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(html).not.toContain(messages.Category.filterActiveLabel);
    expect(html).not.toMatch(/class="_strip_/);
  });

  it('is the first child of the results column, outside the bar and the column, at every width (AC 20, 21)', async () => {
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }) }), { viscosidad: '5w-30' });
    const { bar, column, results } = parts(html);
    expect(count(bar, 'filter-active')).toBe(0);
    expect(count(column, 'filter-active')).toBe(0);
    expect(tagsOf(results, 'filter-active')).toHaveLength(1);
    expect(html).toMatch(/<div class="_results_[^"]*"><div class="_strip_[^"]*" data-testid="filter-active">/);
    // Not inside the bar's details: opening it never hides the strip.
    expect(bar).not.toContain('Quitar');
  });

  it('draws one chip for one selection and no "Quitar todos"; the brand alone and an attribute alone both (AC 25, D-3)', async () => {
    const brandOnly = await renderPage(oilPage({ selectedBrand: BRAND_CASTROL }), { marca: 'castrol' });
    expect(stripChips(brandOnly)).toEqual(['Quitar filtro: marca Castrol']);
    expect(tagsOf(brandOnly, 'filter-remove-all')).toHaveLength(0);
    const attributeOnly = await renderPage(oilPage({ selection: select({ acea: 'C3' }) }), { acea: 'c3' });
    expect(stripChips(attributeOnly)).toEqual(['Quitar filtro: norma ACEA C3']);
    expect(tagsOf(attributeOnly, 'filter-remove-all')).toHaveLength(0);
  });

  it('draws "Quitar todos" from two selections, the brand and one attribute being two (AC 24, D-3)', async () => {
    const html = await renderPage(
      oilPage({ selectedBrand: BRAND_CASTROL, selection: select({ acea: 'C3' }) }),
      { marca: 'castrol', acea: 'c3' },
    );
    expect(stripChips(html)).toEqual(['Quitar filtro: marca Castrol', 'Quitar filtro: norma ACEA C3']);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
    const [removeAll] = tagsOf(html, 'filter-remove-all');
    expect(attr(removeAll, 'aria-label')).toBe('Quitar todos los filtros');
  });

  it('counts a marca that names no brand as no selection: no chip, no count, nothing selected, no "Quitar todos" (D-18)', async () => {
    // The loader answers selectedBrand null for a slug that matches no brand; the page counts what the loader says.
    const html = await renderPage(oilPage({ selectedBrand: null }), { marca: 'no-existe' });
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
    expect(html).not.toMatch(/seleccionad/);
    expect(html).not.toContain('aria-current="true"');
    // And no link of the panel carries the unknown slug.
    expect(html).not.toContain('no-existe');
  });

  it('counts only the attribute selection beside an unknown marca (D-18)', async () => {
    const html = await renderPage(
      oilPage({ selectedBrand: null, selection: select({ viscosity: '5W-30' }) }),
      { marca: 'no-existe', viscosidad: '5w-30' },
    );
    expect(stripChips(html)).toEqual(['Quitar filtro: viscosidad SAE 5W-30']);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
    const { bar, column } = parts(html);
    expect(bar).toContain('1 seleccionado');
    expect(column).toContain('1 seleccionado');
    expect(html).not.toContain('no-existe');
  });

  it('reads in this order: the panel, the strip, the sort, the left-out note, the list, the pagination, with no positive tabindex (AC 30)', async () => {
    const html = await renderPage(
      oilPage({ selectedBrand: BRAND_CASTROL, selection: select({ viscosity: '5W-30' }), pageCount: 3, productCount: 60 }),
      { marca: 'castrol', viscosidad: '5w-30' },
    );
    const at = (needle: string) => {
      const found = html.indexOf(needle);
      expect(found, needle).toBeGreaterThan(-1);
      return found;
    };
    const order = [
      at('data-testid="filter-bar"'),
      at('<aside'),
      at('data-testid="filter-active"'),
      at('data-testid="category-panel"'),
      at('data-testid="category-sort"'),
      at('data-testid="filter-note"'),
      at('data-testid="category-card"'),
      at('data-testid="pagination"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(openingTags(html).filter((tag) => /\stabindex="[1-9]/.test(tag))).toEqual([]);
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

  it('names the attribute filters only, never the brand', async () => {
    const html = await renderPage(
      oilPage({ selectedBrand: BRAND_CASTROL, selection: select({ viscosity: '5W-30' }) }),
      { marca: 'castrol', viscosidad: '5w-30' },
    );
    expect(noteOf(html)).toBe('12 productos no aparecen porque no indican la viscosidad SAE.');
    expect(noteOf(html)).not.toMatch(/marca|Castrol/i);
  });

  it('is absent with a selection when no product was left out (AC 47)', async () => {
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }), facets: { ...FACETS, leftOutCount: 0 } }));
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
  });

  it('is absent with no selection, even when the facets say products lack a value (AC 47)', async () => {
    const html = await renderPage(oilPage({ selection: NO_ATTRIBUTE_SELECTION, facets: { ...FACETS, leftOutCount: 40 } }));
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
  });

  it('is drawn in the no-match state beside the neutral empty copy, which names no brand, with the panel and the strip kept (AC 27, 49, 50)', async () => {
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
    // The panel and the strip stay, every selection still removable (AC 27).
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(2);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
  });

  it('keeps the brand-only empty copy for a brand with no attribute selection, and the panel with its strip (AC 27, 50)', async () => {
    const empty = oilPage({ state: 'no-match', productCount: 0, products: [], selectedBrand: BRAND_CASTROL });
    const html = await renderPage(empty, { marca: 'castrol' });
    expect(text(html)).toContain(messages.Category.noMatchHeading);
    expect(text(html)).not.toContain(messages.Category.filterNoMatchHeading);
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(1);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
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

describe('the brand group under a selection and under a car (AC 26, 28, 40, 44, A-1, D-18, D-19)', () => {
  const optionLabels = (html: string) => tagsOf(groupHtml(parts(html).column, 'brand'), 'filter-option').map((tag) => attr(tag, 'aria-label'));

  it('drops a brand whose count is zero under the selection, and keeps the group while another brand remains', async () => {
    const brands = [
      { slug: 'castrol', label: 'Castrol', productCount: 2 },
      { slug: 'mobil', label: 'Mobil', productCount: 1 },
      { slug: 'shell', label: 'Shell', productCount: 0 },
    ];
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }), brands }), { viscosidad: '5w-30' });
    expect(optionLabels(html).join(' ')).toContain('Castrol');
    expect(optionLabels(html).join(' ')).toContain('Mobil');
    expect(optionLabels(html).join(' ')).not.toContain('Shell');
  });

  it('keeps the selected brand at zero so it can be removed, in the bar and in the column, with its link removing it (A-1, D-19)', async () => {
    const brands = [
      { slug: 'castrol', label: 'Castrol', productCount: 0 },
      { slug: 'mobil', label: 'Mobil', productCount: 1 },
    ];
    const html = await renderPage(
      oilPage({ selection: select({ viscosity: '5W-30' }), brands, selectedBrand: brands[0], state: 'no-match', productCount: 0, products: [] }),
      { marca: 'castrol', viscosidad: '5w-30' },
    );
    const { bar, column } = parts(html);
    for (const part of [bar, column]) {
      const options = tagsOf(groupHtml(part, 'brand'), 'filter-option');
      expect(options.map((tag) => attr(tag, 'aria-label'))).toEqual([
        'Castrol: 0 productos. Seleccionada, pulsa para quitar el filtro',
        'Mobil: 1 producto',
      ]);
      expect(attr(options[0], 'aria-current')).toBe('true');
      // Its link removes the brand and keeps the selection.
      expect(attr(options[0], 'href')).toBe('/categoria/aceite-de-motor?viscosidad=5w-30');
    }
  });

  it('keeps the selected brand at zero beside a car, the car on its link (D-19)', async () => {
    const brands = [
      { slug: 'castrol', label: 'Castrol', productCount: 2 },
      { slug: 'shell', label: 'Shell', productCount: 0 },
    ];
    const html = await renderPage(
      oilPage({
        brands,
        selectedBrand: brands[1],
        state: 'all-left-out',
        productCount: 0,
        products: [],
        fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 },
      }),
      { marca: 'shell' },
      selectedCar(),
    );
    const options = tagsOf(groupHtml(parts(html).column, 'brand'), 'filter-option');
    expect(options.map((tag) => attr(tag, 'aria-label'))).toEqual([
      'Castrol: 2 productos',
      'Shell: 0 productos. Seleccionada, pulsa para quitar el filtro',
    ]);
    expect(attr(options[1], 'aria-current')).toBe('true');
    expect(attr(options[1], 'href')).toBe(`/categoria/aceite-de-motor?coche=${SLUG}`);
    expect(attr(options[0], 'href')).toBe(`/categoria/aceite-de-motor?marca=castrol&coche=${SLUG}`);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(1);
  });

  it('draws the brand group once per render, never a second list, and 6 plus "Más marcas (9)" for 15 brands (AC 17, 18)', async () => {
    const brands = Array.from({ length: 15 }, (_, index) => ({ slug: `marca-${index + 1}`, label: `Marca ${index + 1}`, productCount: 5 }));
    const html = await renderPage(oilPage({ brands }));
    const { bar, column } = parts(html);
    for (const part of [bar, column]) {
      expect(count(part, 'data-group="brand"')).toBe(1);
      const group = groupHtml(part, 'brand');
      expect(count(group.slice(0, group.indexOf('<details')), 'data-testid="filter-option"')).toBe(6);
      expect(text(group)).toContain('Más marcas (9)');
    }
  });

  it('shows a brand folded into the row as the selected option, with nothing to open (D-6)', async () => {
    const brands = Array.from({ length: 7 }, (_, index) => ({ slug: `marca-${index + 1}`, label: `Marca ${index + 1}`, productCount: 5 }));
    const html = await renderPage(oilPage({ brands, selectedBrand: brands[6] }), { marca: 'marca-7' });
    const { bar, column } = parts(html);
    for (const part of [bar, column]) {
      const group = groupHtml(part, 'brand');
      expect(group).not.toContain('<details');
      expect(count(group, 'aria-current="true"')).toBe(1);
    }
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

  it('keeps the panel and the strip drawn, the selection removable (AC 27)', async () => {
    const category = oilPage({
      selection: select({ viscosity: '5W-30' }),
      selectedBrand: BRAND_CASTROL,
      state: 'all-left-out',
      productCount: 0,
      products: [],
      fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 },
    });
    const html = await renderPage(category, { marca: 'castrol', viscosidad: '5w-30' }, selectedCar());
    expect(tagsOf(html, 'filter-bar')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(2);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
  });
});

describe('the search page draws no filter and carries none of the parameters (AC 7, 44, D-2)', () => {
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

  it('draws no bar, no column, no group, no strip, no "Quitar todos" and no note', async () => {
    const html = await renderSearch();
    for (const testId of ['filter-bar', 'filter-column', 'filter-group', 'filter-active', 'filter-remove-all', 'filter-note']) {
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

describe('the page hands the sort control its keyboard hint; the no-script page describes nothing (S17.1b, #460)', () => {
  it('passes Category.sortApplyHint to CategorySort, and its server markup has no hint and no aria-describedby on the select', async () => {
    const tree = await pageElement(oilPage());
    // CategorySort is the only component with this prop, so one value of exactly this text is the page passing it.
    expect(propValues(tree, 'applyHint')).toEqual([messages.Category.sortApplyHint]);

    // A static render is the control's server mode, before the script: nothing describes the select.
    const html = renderToStaticMarkup(tree);
    const select = openingTags(html).find((tag) => tag.startsWith('<select') && tag.includes('data-testid="category-sort-select"'));
    expect(select, 'the sort select is drawn').toBeDefined();
    expect(select).not.toContain('aria-describedby');
    expect(html).not.toContain('category-sort-hint');
    expect(html).not.toContain(messages.Category.sortApplyHint);
  });
});
