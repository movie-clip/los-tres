import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import {
  FilterSheet,
  FilterSheetButton,
  FILTER_SHEET_ID,
  FilterColumn,
  FilterNote,
  FilterStrip,
  VISIBLE_BRAND_OPTIONS,
  VISIBLE_FILTER_OPTIONS_SHEET,
  VISIBLE_FILTER_OPTIONS_COLUMN,
  type CategoryFiltersView,
} from '@/components/CategoryFilters';
import { filtersView, type FilterTranslator } from '@/components/category-filter-copy';
import type { CarContext } from '@/server/car/state';
import type { CategoryBrand, CategoryProductCard, CategoryShop, PublicCategoryPage } from '@/server/catalogue/category-page';
import {
  NO_ATTRIBUTE_SELECTION,
  categoryPageArgs,
  parseCategoryListingQuery,
  type AttributeSelection,
} from '@/server/catalogue/category-query';
import { buildFilterGroups, type AttributeFacets } from '@/server/catalogue/filter-groups';
import { categoryFormFields, categoryListingPath } from '@/server/catalogue/paths';
import { parsePriceQuery, type CategoryPriceQuery } from '@/server/catalogue/price-range';
import type { PublicSearchPage } from '@/server/catalogue/search-page';

// S15.5 and S17.1: the filter components as markup (ACs 1 to 3, 6, 10 to 13, 17 to 22, 36, 38, 40 to 42, 46, 47,
// 60) and the category page that composes them (ACs 3, 4, 5, 6, 8, 15 to 16, 20 to 30, 39, 44, 45, 47, 49, 50, 52,
// D-3, D-11, D-18, D-19). The loader is mocked, the page is rendered (the pattern of fit-change-car-link.test.ts)
// and the copy is the real es-ES message file, so a renamed key fails here. What the loader returns for a selection
// is tests/integration/category-filters.test.ts; what a page does with it is proved here by reading the hrefs it
// writes, never by building them again.

const { carHolder, categoryHolder, searchHolder, childrenHolder, loaderCalls, searchCalls } = vi.hoisted(() => ({
  childrenHolder: { current: [] as { slug: string; name: string }[] },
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
vi.mock('@/server/catalogue/category-tree', () => ({ getPublicSubcategories: async () => childrenHolder.current }));
// S20.8: the search no-result and no-query pages read the capped public tree; null draws no panel.
const browseHolder = vi.hoisted(() => ({ current: null as import('@/server/catalogue/browse-panel').BrowsePanel | null }));
vi.mock('@/server/catalogue/browse-tree', () => ({ getBrowsePanel: async () => browseHolder.current }));
// Since S19.5 the page reads the header's car props for the fit line's action, which read the vehicle list.
vi.mock('@/server/car/vehicles', () => ({ readActiveVehicles: async () => [] }));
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
type BrandWorld = {
  brands?: CategoryBrand[];
  selectedBrand?: CategoryBrand | null;
  /** S17.7: the parsed price keys and the category's prices; omitted, no Precio group. */
  price?: { query: CategoryPriceQuery; bounds: { minCents: number; maxCents: number } | null };
};

/** A drawn view as the page builds it, the links through the real listing builder; a view that is null is a case fault. */
function viewOf(
  selection: AttributeSelection,
  facets: AttributeFacets = FACETS,
  { brands = [BRAND_CASTROL, BRAND_MOBIL], selectedBrand = null, price }: BrandWorld = {},
): CategoryFiltersView {
  const selectedSlug = selectedBrand?.slug ?? null;
  const built = filtersView(
    t,
    {
      brands,
      selectedBrand,
      attributes: buildFilterGroups(facets, selection),
      ...(price === undefined
        ? {}
        : {
            price: {
              ...price,
              range: price.query.range,
              action: `/categoria/${OIL}`,
              hidden: categoryFormFields({ brand: selectedSlug, attributes: selection }, null),
              removeHref: categoryListingPath(OIL, { brand: selectedSlug, attributes: selection }),
            },
          }),
    },
    {
      brandHref: (slug) => categoryListingPath(OIL, { brand: slug, attributes: selection }),
      attributeHref: (next) => categoryListingPath(OIL, { brand: selectedSlug, attributes: next }),
      removeAllHref: categoryListingPath(OIL, {}),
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
// HTML attribute names are case-insensitive, and React writes popoverTarget in its own case (S19.5).
const attr = (tag: string, name: string): string | null => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i').exec(tag);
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
 * Each group of a render cut at its own closing div (a group holds no div), so the sheet's body or the column's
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

type Variant = 'sheet' | 'column';
const draw = (variant: Variant, view: CategoryFiltersView) =>
  renderToStaticMarkup(createElement(variant === 'sheet' ? FilterSheet : FilterColumn, { view }));
const drawStrip = (view: CategoryFiltersView) => renderToStaticMarkup(createElement(FilterStrip, { view }));

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8').replaceAll('\r\n', '\n');
/** The source without its comments, so a word in prose is not a use of it. */
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// ---------------------------------------------------------------------------
// The components
// ---------------------------------------------------------------------------

// S19.5 TT-10 (AC 37, 38, 40, 54), US-17.9 (AC 11 to 13, 18): the phone sheet is a native dialog, a modal where the
// browser has commands and a popover where it has not, opened and closed by attributes alone.
describe('FilterSheet and FilterSheetButton (below 64rem)', () => {
  const drawButton = (view: CategoryFiltersView) => renderToStaticMarkup(createElement(FilterSheetButton, { view }));

  it('is a dialog with the popover attribute, closed by a press outside, with the sheet id, named by its h2 "Filtros", which takes the focus on opening (US-17.9 AC 12, 14)', () => {
    const html = draw('sheet', viewOf(NO_ATTRIBUTE_SELECTION));
    const [section] = tagsOf(html, 'filter-sheet');
    expect(section.startsWith('<dialog')).toBe(true);
    expect(attr(section, 'open')).toBeNull();
    expect(attr(section, 'popover')).toBe('auto');
    expect(attr(section, 'closedby')).toBe('any');
    expect(attr(section, 'id')).toBe(FILTER_SHEET_ID);
    const h2 = openingTags(html).find((tag) => tag.startsWith('<h2'));
    expect(attr(section, 'aria-labelledby')).toBe(attr(h2 ?? '', 'id'));
    expect(attr(h2 ?? '', 'tabindex')).toBe('-1');
    expect(attr(h2 ?? '', 'autofocus')).toBe('');
    expect(text(html.slice(html.indexOf('<h2'), html.indexOf('</h2>')))).toBe(messages.Category.filtersLabel);
  });

  it('opens from a plain button whose commandfor and popovertarget are the sheet id, as a modal, with no script and no handler (US-17.9 AC 11, 20)', () => {
    const html = drawButton(viewOf(NO_ATTRIBUTE_SELECTION));
    const [button] = tagsOf(html, 'filter-sheet-button');
    expect(button.startsWith('<button')).toBe(true);
    expect(attr(button, 'type')).toBe('button');
    expect(attr(button, 'commandfor')).toBe(FILTER_SHEET_ID);
    expect(attr(button, 'command')).toBe('show-modal');
    expect(attr(button, 'popovertarget')).toBe(FILTER_SHEET_ID);
    expect(attr(button, 'popovertargetaction')).toBeNull();
    expect(html).not.toMatch(/<script\b|\son[a-z]+=/);
  });

  it('closes by "Cerrar", a button aimed at the sheet with command close and popovertargetaction hide, in its head (US-17.9 AC 14, 18)', () => {
    const html = draw('sheet', viewOf(NO_ATTRIBUTE_SELECTION));
    const [close] = tagsOf(html, 'filter-sheet-close');
    expect(close.startsWith('<button')).toBe(true);
    expect(attr(close, 'type')).toBe('button');
    expect(attr(close, 'commandfor')).toBe(FILTER_SHEET_ID);
    expect(attr(close, 'command')).toBe('close');
    expect(attr(close, 'popovertarget')).toBe(FILTER_SHEET_ID);
    expect(attr(close, 'popovertargetaction')).toBe('hide');
    const after = html.slice(html.indexOf('data-testid="filter-sheet-close"'));
    expect(text(after.slice(after.indexOf('>') + 1, after.indexOf('</button>')))).toBe('Cerrar');
    expect(html.indexOf('</h2>')).toBeLessThan(html.indexOf('data-testid="filter-sheet-close"'));
    expect(html).not.toMatch(/<script\b|\son[a-z]+=/);
  });

  it('reads "Filtros" with no name of its own and no selection, "Filtros · n" named "Filtros, n seleccionados" with n (AC 37)', () => {
    const none = tagsOf(drawButton(viewOf(NO_ATTRIBUTE_SELECTION)), 'filter-sheet-button')[0];
    expect(attr(none, 'aria-label')).toBeNull();
    expect(text(drawButton(viewOf(NO_ATTRIBUTE_SELECTION)))).toBe('Filtros');
    const one = drawButton(viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: BRAND_CASTROL }));
    expect(text(one)).toBe('Filtros · 1');
    expect(attr(tagsOf(one, 'filter-sheet-button')[0], 'aria-label')).toBe('Filtros, 1 seleccionado');
    const three = drawButton(viewOf(select({ viscosity: '5W-30', acea: 'C3' }), FACETS, { selectedBrand: BRAND_CASTROL }));
    expect(text(three)).toBe('Filtros · 3');
    expect(attr(tagsOf(three, 'filter-sheet-button')[0], 'aria-label')).toBe('Filtros, 3 seleccionados');
  });

  it('draws "Borrar filtros" under its head from one selection, and none without (AC 20)', () => {
    expect(tagsOf(draw('sheet', viewOf(NO_ATTRIBUTE_SELECTION)), 'filter-clear-all')).toHaveLength(0);
    const html = draw('sheet', viewOf(select({ volumeMl: 4000 })));
    const [clear] = tagsOf(html, 'filter-clear-all');
    expect(clear.startsWith('<a ')).toBe(true);
    expect(attr(clear, 'href')).toBe('/categoria/aceite-de-motor');
    expect(html.indexOf('data-testid="filter-sheet-close"')).toBeLessThan(html.indexOf('data-testid="filter-clear-all"'));
    expect(html.indexOf('data-testid="filter-clear-all"')).toBeLessThan(html.indexOf('data-testid="filter-group"'));
    const after = html.slice(html.indexOf('data-testid="filter-clear-all"'));
    expect(text(after.slice(after.indexOf('>') + 1, after.indexOf('</a>')))).toBe('Borrar filtros');
  });

  it('holds the groups and nothing of the strip: no strip, no remove chip, no strip remove-all (AC 21)', () => {
    for (const view of [
      viewOf(NO_ATTRIBUTE_SELECTION),
      viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL }),
    ]) {
      const html = draw('sheet', view);
      expect(tagsOf(html, 'filter-active')).toHaveLength(0);
      expect(tagsOf(html, 'filter-active-remove')).toHaveLength(0);
      expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
    }
  });

  it('draws the brand group first, then the attribute groups, after the head, with no Tienda group (AC 1, 8; S19.12)', () => {
    const html = draw('sheet', viewOf(NO_ATTRIBUTE_SELECTION));
    expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    expect(html.indexOf('</h2>')).toBeLessThan(html.indexOf('data-testid="filter-group"'));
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

  it('has no count chip, whatever the selection (S19.5 row A-2)', () => {
    expect(draw('column', viewOf(NO_ATTRIBUTE_SELECTION))).not.toMatch(/seleccionad/);
    expect(
      draw('column', viewOf(select({ viscosity: '5W-30', acea: 'C3' }), FACETS, { selectedBrand: BRAND_MOBIL })),
    ).not.toMatch(/seleccionad/);
  });

  it('ends its head with "Borrar filtros" from one selection, the brand counted, and has none without (S19.5 TT-9, AC 20)', () => {
    expect(tagsOf(draw('column', viewOf(NO_ATTRIBUTE_SELECTION)), 'filter-clear-all')).toHaveLength(0);
    expect(draw('column', viewOf(NO_ATTRIBUTE_SELECTION))).not.toContain(messages.Category.filterRemoveAll);
    for (const view of [
      viewOf(select({ viscosity: '5W-30' })),
      viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: BRAND_MOBIL }),
      viewOf(select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }), FACETS, { selectedBrand: BRAND_CASTROL }),
    ]) {
      const html = draw('column', view);
      const [clear] = tagsOf(html, 'filter-clear-all');
      expect(tagsOf(html, 'filter-clear-all')).toHaveLength(1);
      expect(clear.startsWith('<a ')).toBe(true);
      expect(attr(clear, 'href')).toBe('/categoria/aceite-de-motor');
      // In the head, after the h2 and before the first group.
      expect(html.indexOf('</h2>')).toBeLessThan(html.indexOf('data-testid="filter-clear-all"'));
      expect(html.indexOf('data-testid="filter-clear-all"')).toBeLessThan(html.indexOf('data-testid="filter-group"'));
      const after = html.slice(html.indexOf('data-testid="filter-clear-all"'));
      expect(text(after.slice(after.indexOf('>') + 1, after.indexOf('</a>')))).toBe('Borrar filtros');
    }
  });

  it('carries no strip and no strip remove-all, whatever the selection (AC 12, S19.5 AC 21)', () => {
    for (const view of [
      viewOf(NO_ATTRIBUTE_SELECTION),
      viewOf(select({ viscosity: '5W-30', acea: 'C3' })),
      viewOf(select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }), FACETS, { selectedBrand: BRAND_CASTROL }),
    ]) {
      const html = draw('column', view);
      expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
      expect(tagsOf(html, 'filter-active')).toHaveLength(0);
      expect(tagsOf(html, 'filter-active-remove')).toHaveLength(0);
    }
  });

  it('draws the brand group first, then the attribute groups, every group open, with no Tienda group (AC 1, 10; S19.12)', () => {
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

  it('has no "Borrar filtros" for none and for one selection, brand or attribute (AC 25, D-3)', () => {
    expect(tagsOf(drawStrip(viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { selectedBrand: BRAND_CASTROL })), 'filter-remove-all')).toHaveLength(0);
    expect(tagsOf(drawStrip(viewOf(select({ volumeMl: 4000 }))), 'filter-remove-all')).toHaveLength(0);
    expect(tagsOf(drawStrip(viewOf(select({ volumeMl: 4000 }))), 'filter-active-remove')).toHaveLength(1);
  });

  it('ends with the text link "Borrar filtros" from two selections, named by its words (AC 24, D-3; S19.5 TT-9, AC 21)', () => {
    for (const view of [
      viewOf(select({ viscosity: '5W-30' }), FACETS, { selectedBrand: BRAND_CASTROL }),
      viewOf(select({ viscosity: '5W-30', volumeMl: 4000 })),
    ]) {
      const html = drawStrip(view);
      const [removeAll] = tagsOf(html, 'filter-remove-all');
      expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
      expect(removeAll.startsWith('<a ')).toBe(true);
      expect(attr(removeAll, 'aria-label')).toBeNull();
      expect(messages.Category.filterRemoveAll).toBe('Borrar filtros');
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

  it('draws one group per drawn group, the brand first with no Tienda group, each with its data-group', () => {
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
    for (const variant of ['sheet', 'column'] as const) {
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

  it('shows 8 options in the sheet and 6 in the column, the rest behind one details', () => {
    expect(VISIBLE_FILTER_OPTIONS_SHEET).toBe(8);
    expect(VISIBLE_FILTER_OPTIONS_COLUMN).toBe(6);
    const sheet = viscosityGroup('sheet', NO_ATTRIBUTE_SELECTION, 12);
    const column = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 12);
    expect(count(sheet, 'data-testid="filter-more"')).toBe(1);
    expect(count(column, 'data-testid="filter-more"')).toBe(1);
    expect(count(beforeMore(sheet), 'data-testid="filter-option"')).toBe(8);
    expect(count(beforeMore(column), 'data-testid="filter-option"')).toBe(6);
    // Every option stays reachable: the shown ones and the ones behind the control add up to all of them.
    expect(count(sheet, 'data-testid="filter-option"')).toBe(12);
    expect(count(column, 'data-testid="filter-option"')).toBe(12);
    expect(text(sheet)).toContain('Más viscosidades (4)');
    expect(text(column)).toContain('Más viscosidades (6)');
  });

  it('draws no control with as many options as fit in each render', () => {
    expect(count(viscosityGroup('sheet', NO_ATTRIBUTE_SELECTION, 8), 'filter-more')).toBe(0);
    expect(count(viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 6), 'filter-more')).toBe(0);
  });

  // D-6: an overflow that would hide exactly one option draws it in the row, so no control ever reads "(1)".
  it('draws all options and no control for the one that would be hidden: 9 in the sheet, 7 in the column (D-6)', () => {
    const sheet = viscosityGroup('sheet', NO_ATTRIBUTE_SELECTION, VISIBLE_FILTER_OPTIONS_SHEET + 1);
    const column = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, VISIBLE_FILTER_OPTIONS_COLUMN + 1);
    expect(count(sheet, 'data-testid="filter-more"')).toBe(0);
    expect(count(column, 'data-testid="filter-more"')).toBe(0);
    expect(count(sheet, 'data-testid="filter-option"')).toBe(9);
    expect(count(column, 'data-testid="filter-option"')).toBe(7);
    expect(text(sheet)).not.toContain('Más viscosidades');
    expect(text(column)).not.toContain('Más viscosidades');
  });

  it('draws the control from two hidden options: 10 in the sheet, 8 in the column, each with a count of 2 (D-6)', () => {
    const sheet = viscosityGroup('sheet', NO_ATTRIBUTE_SELECTION, 10);
    const column = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 8);
    expect(count(sheet, 'data-testid="filter-more"')).toBe(1);
    expect(count(column, 'data-testid="filter-more"')).toBe(1);
    expect(count(beforeMore(sheet), 'data-testid="filter-option"')).toBe(8);
    expect(count(beforeMore(column), 'data-testid="filter-option"')).toBe(6);
    expect(count(sheet, 'data-testid="filter-option"')).toBe(10);
    expect(count(column, 'data-testid="filter-option"')).toBe(8);
    expect(text(sheet)).toContain('Más viscosidades (2)');
    expect(text(column)).toContain('Más viscosidades (2)');
  });

  it('applies the rule per render: 9 options draw all in the sheet and 6 plus a control in the column, 7 draw all in both', () => {
    const sheet9 = viscosityGroup('sheet', NO_ATTRIBUTE_SELECTION, 9);
    const column9 = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 9);
    expect(count(sheet9, 'data-testid="filter-more"')).toBe(0);
    expect(count(beforeMore(column9), 'data-testid="filter-option"')).toBe(6);
    expect(text(column9)).toContain('Más viscosidades (3)');

    const sheet7 = viscosityGroup('sheet', NO_ATTRIBUTE_SELECTION, 7);
    const column7 = viscosityGroup('column', NO_ATTRIBUTE_SELECTION, 7);
    expect(count(sheet7, 'data-testid="filter-more"')).toBe(0);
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

  it.each(['sheet', 'column'] as const)('draws 6 brands as 6 options and no control in the %s', (variant) => {
    const group = brandGroup(variant, 6);
    expect(optionsIn(group)).toBe(6);
    expect(group).not.toContain('<details');
    expect(group).not.toContain('Más marcas');
  });

  it.each(['sheet', 'column'] as const)('draws 7 brands as 7 options in the row, no control: the one-item rule with six, in the %s', (variant) => {
    const group = brandGroup(variant, 7);
    expect(rowOf(group)).toBe(7);
    expect(optionsIn(group)).toBe(7);
    expect(group).not.toContain('<details');
    expect(group).not.toContain('Más marcas');
  });

  it.each(['sheet', 'column'] as const)('draws 8 brands as 6 in the row and "Más marcas (2)" behind a closed control in the %s', (variant) => {
    const group = brandGroup(variant, 8);
    expect(rowOf(group)).toBe(6);
    expect(optionsIn(group)).toBe(8);
    expect(text(group)).toContain('Más marcas (2)');
    expect(tagsOf(group, 'filter-more')).toHaveLength(1);
    expect(tagsOf(group, 'filter-more')[0]).not.toMatch(/\sopen[=\s>]/);
  });

  it.each(['sheet', 'column'] as const)('draws 15 brands, the root of the demo, as 6 and "Más marcas (9)" in the %s', (variant) => {
    const group = brandGroup(variant, 15);
    expect(rowOf(group)).toBe(6);
    expect(optionsIn(group)).toBe(15);
    expect(text(group)).toContain('Más marcas (9)');
  });

  it('draws the same row and the same count in the sheet and in the column, never "(1)" (A-2)', () => {
    for (let n = 2; n <= 20; n += 1) {
      const sheet = brandGroup('sheet', n);
      const column = brandGroup('column', n);
      expect(rowOf(sheet), `${n} brands`).toBe(rowOf(column));
      expect(text(sheet), `${n} brands`).toBe(text(column));
      expect(text(sheet), `${n} brands`).not.toContain('Más marcas (1)');
    }
  });

  it.each(['sheet', 'column'] as const)('keeps the options behind the control as the same brand links, each once, in the %s', (variant) => {
    const group = brandGroup(variant, 12);
    const hrefs = hrefsOf(group, 'filter-option');
    expect(hrefs).toHaveLength(12);
    expect(new Set(hrefs).size).toBe(12);
    expect(hrefs.every((href) => href.startsWith('/categoria/aceite-de-motor?marca=marca-'))).toBe(true);
    expect(hrefsOf(group.slice(group.indexOf('data-testid="filter-more"')), 'filter-option')).toHaveLength(6);
  });

  it.each(['sheet', 'column'] as const)('opens the control when the selected brand is behind it, and marks it once, in the %s (AC 19)', (variant) => {
    const group = brandGroup(variant, 15, 15);
    expect(tagsOf(group, 'filter-more')[0]).toMatch(/\sopen[=\s>]/);
    expect(count(group, 'aria-current="true"')).toBe(1);
  });

  it.each(['sheet', 'column'] as const)('leaves the control closed when the selected brand is in the row, in the %s', (variant) => {
    const group = brandGroup(variant, 15, 2);
    expect(tagsOf(group, 'filter-more')[0]).not.toMatch(/\sopen[=\s>]/);
    expect(count(group, 'aria-current="true"')).toBe(1);
  });

  it.each(['sheet', 'column'] as const)('shows the folded-in seventh brand as the selected option in the row, with nothing to open, in the %s', (variant) => {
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

  describe.each(['sheet', 'column'] as const)('in the %s', (variant) => {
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
    const acea = groupHtml(draw('sheet', viewOf(select({ acea: 'C3' }), EMPTY_ACEA)), 'acea');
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
      for (const variant of ['sheet', 'column'] as const) {
        expect(tagsOf(draw(variant, viewOf(selection)), 'filter-group-empty'), variant).toHaveLength(0);
      }
    }
  });

  it('draws the line in the sheet and in the column of the page', async () => {
    const html = await renderPage(
      oilPage({ selection: select({ viscosity: '5W-30' }), facets: EMPTY_ACEA }),
      { viscosidad: '5w-30' },
    );
    const { sheet, column } = parts(html);
    for (const part of [sheet, column]) {
      expect(tagsOf(part, 'filter-group-empty')).toHaveLength(1);
      expect(text(part)).toContain(messages.Category.filterNoOptions);
    }
  });
});

describe('the sheet, the column and the strip on one page', () => {
  it('share no id, so the renders never collide', () => {
    const view = viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL });
    const html = renderToStaticMarkup(
      createElement('div', null, createElement(FilterSheet, { view }), createElement(FilterColumn, { view }), createElement(FilterStrip, { view })),
    );
    const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('draw the same groups and the same option links', () => {
    const view = viewOf(select({ acea: 'C3' }), FACETS, { selectedBrand: BRAND_MOBIL });
    const sheet = draw('sheet', view);
    const column = draw('column', view);
    expect(hrefsOf(sheet, 'filter-option')).toEqual(hrefsOf(column, 'filter-option'));
    expect(tagsOf(sheet, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(
      tagsOf(column, 'filter-group').map((tag) => attr(tag, 'data-group')),
    );
  });
});

// ---------------------------------------------------------------------------
// The Precio group (S17.7 ACs 30, 31, 33 to 36, 39): a plain GET form, drawn twice, each copy whole on its own.
// ---------------------------------------------------------------------------

describe('the Precio group (S17.7)', () => {
  const priced = (desde: string, hasta: string) =>
    viewOf(select({ viscosity: '5W-30' }), FACETS, {
      selectedBrand: BRAND_CASTROL,
      price: { query: parsePriceQuery(desde, hasta), bounds: { minCents: 650, maxCents: 5490 } },
    });
  const formOf = (html: string) => html.slice(html.indexOf('<form'), html.indexOf('</form>'));
  const idsOf = (html: string) => [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
  /** The text of the element that carries this id. */
  const textOfId = (html: string, id: string) => {
    const rest = html.slice(html.indexOf(` id="${id}"`));
    const body = rest.slice(rest.indexOf('>') + 1);
    return text(body.slice(0, body.search(/<\/(?:p|span|label)>/)));
  };
  const fieldsOf = (html: string) => [...tagsOf(html, 'filter-price-from'), ...tagsOf(html, 'filter-price-to')];

  it.each(['sheet', 'column'] as const)('is the first group of the %s: one plain GET form to the page path, its hidden fields first (AC 30, 31, 34)', (variant) => {
    const html = draw(variant, priced('10', '20'));
    expect(tagsOf(html, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['price', 'brand', 'viscosity', 'volume', 'acea']);
    const forms = openingTags(html).filter((tag) => tag.startsWith('<form'));
    expect(forms).toHaveLength(1);
    expect(attr(forms[0], 'method')).toBe('get');
    expect(attr(forms[0], 'action')).toBe('/categoria/aceite-de-motor');
    // No name of its own, so it is no landmark beside the search.
    expect(forms[0]).not.toMatch(/aria-label|\sname=/);
    const sent = openingTags(formOf(html))
      .filter((tag) => tag.startsWith('<input'))
      .map((tag) => [attr(tag, 'type'), attr(tag, 'name'), attr(tag, 'value')]);
    expect(sent).toEqual([
      ['hidden', 'marca', 'castrol'],
      ['hidden', 'viscosidad', '5w-30'],
      ['text', 'precio_desde', '10'],
      ['text', 'precio_hasta', '20'],
    ]);
    const [apply] = tagsOf(html, 'filter-price-apply');
    expect(attr(apply, 'type')).toBe('submit');
    expect(html).not.toMatch(/<script\b|\son[a-z]+=/);
  });

  it('has fields the browser neither blocks nor re-words, with a decorative euro sign (AC 33)', () => {
    const html = formOf(draw('column', priced('', '')));
    for (const field of fieldsOf(html)) {
      expect(attr(field, 'inputmode')).toBe('decimal');
      expect(attr(field, 'autocomplete')).toBe('off');
      expect(attr(field, 'maxlength')).toBe('12');
      expect(field).not.toMatch(/\s(?:pattern|min|max|step|required|placeholder)\b/);
    }
    expect([...html.matchAll(/<span[^>]*>€<\/span>/g)].map((match) => attr(match[0], 'aria-hidden'))).toEqual(['true', 'true']);
  });

  it('names and describes each field inside its own copy, and the two copies share no id (AC 33, 39)', () => {
    const view = priced('abc', '20');
    // One React render, as on the page: two renders would repeat ids by construction.
    const both = renderToStaticMarkup(createElement('div', null, createElement(FilterSheet, { view }), createElement(FilterColumn, { view })));
    expect(new Set(idsOf(both)).size).toBe(idsOf(both).length);
    const cut = both.indexOf('<aside');
    for (const html of [both.slice(0, cut), both.slice(cut)]) {
      const own = idsOf(html);
      const group = openingTags(html).find((tag) => attr(tag, 'role') === 'group') ?? '';
      expect(textOfId(html, attr(group, 'aria-labelledby') ?? '')).toBe('Precio');
      const labels = [...html.matchAll(/<label[^>]*>[\s\S]*?<\/label>/g)].map((match) => [attr(match[0], 'for'), text(match[0])]);
      const fields = fieldsOf(html);
      expect(labels).toEqual([
        [attr(fields[0], 'id'), 'Desde en euros'],
        [attr(fields[1], 'id'), 'Hasta en euros'],
      ]);
      const described = fields.map((field) => (attr(field, 'aria-describedby') ?? '').split(' '));
      for (const id of described.flat()) expect(own).toContain(id);
      // The bad field is described by the line, then the hint; the good one by the hint alone (AC 36).
      expect(fields.map((field) => attr(field, 'aria-invalid'))).toEqual(['true', null]);
      expect(described.map((ids) => ids.map((id) => textOfId(html, id).slice(0, 12)))).toEqual([['«Desde» no e', 'En esta cate'], ['En esta cate']]);
    }
  });

  it('draws the error above the hint above the button, and neither line when there is none (AC 36)', () => {
    const bad = draw('column', priced('abc', '-5'));
    const order = ['filter-price-to', 'filter-price-error', 'filter-price-hint', 'filter-price-apply'].map((id) => bad.indexOf(`data-testid="${id}"`));
    expect(order.every((at) => at > -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const plain = draw('column', viewOf(NO_ATTRIBUTE_SELECTION, FACETS, { price: { query: parsePriceQuery('10', undefined), bounds: null } }));
    expect(plain).not.toMatch(/filter-price-error|filter-price-hint/);
    for (const field of fieldsOf(plain)) expect(attr(field, 'aria-describedby')).toBeNull();
  });

  it('marks its strip chip with data-key price (AC 46)', () => {
    expect(tagsOf(drawStrip(priced('10', '20')), 'filter-active-remove').map((tag) => attr(tag, 'data-key'))).toEqual(['brand', 'viscosity', 'price']);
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

  // US-17.9: the second query is the same 64rem boundary, below it, inside the no-popover fallback, where a closed
  // dialog needs a display to draw the inline card.
  it('has one breakpoint, 64rem, and no other media query: from 64rem, and below it in the no-popover fallback only (AC 31; US-17.9 AC 19)', () => {
    expect([...css.matchAll(/@media[^{]*\{/g)].map((match) => match[0])).toEqual(['@media (max-width: 63.99rem) {', '@media (min-width: 64rem) {']);
    const fallback = /@supports not selector\(:popover-open\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    // US-17.9 CR-1: the browser places a dialog absolute; the card goes back into the flow under the toolbar.
    const card = /@media \(max-width: 63\.99rem\) \{\s*\.sheet \{([^}]*)\}\s*\}/.exec(fallback)?.[1] ?? '';
    expect(card).toMatch(/display:\s*block;/);
    expect(card).toMatch(/position:\s*static;/);
    expect(card).toMatch(/width:\s*auto;/);
  });

  it('draws the column from 64rem only and the sheet below it: the button is hidden in the 64rem block, an open sheet and its "Cerrar" are not, the column hidden outside it (AC 11; S19.5 AC 37; US-17.9 AC 17)', () => {
    expect(media).not.toBe('');
    expect(ruleBody(media, '.sheetButton[popovertarget]'.replace('[', '\\[').replace(']', '\\]'))).toMatch(/display:\s*none/);
    expect(ruleBody(media, '.sheetClose[popovertarget]'.replace('[', '\\[').replace(']', '\\]'))).toMatch(/display:\s*inline-flex/);
    expect(media).not.toMatch(/\.sheet[,:\s{]/);
    expect(ruleBody(css.replace(media, ''), '.column')).toMatch(/display:\s*none/);
    expect(ruleBody(media, '.column')).toMatch(/display:\s*block/);
  });

  // S19.5 (D7a, 03-ux § Phone filter sheet): an author display on the closed sheet beats the browser's hiding of a
  // closed popover and draws it on load; every layout rule of the sheet sits under :popover-open.
  it('sets no display on the sheet outside :popover-open, [open], the 64rem block and the no-popover fallback (S19.5 D7a; US-17.9)', () => {
    const outside = css.replace(media, '').replace(/@supports not selector\(:popover-open\) \{[\s\S]*?\n\}/, '');
    const rules = [...outside.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((match) => ({ selectors: match[1].split(','), body: match[2] }));
    const sheetRules = rules.filter((rule) => rule.selectors.some((selector) => /\.sheet(?![\w-])(?!:popover-open|\[open\])/.test(selector.trim())));
    for (const rule of sheetRules) expect(rule.body, rule.selectors.join(',')).not.toMatch(/(^|[;\s])display:/);
    expect(css).toMatch(/\.sheet:popover-open,\n\.sheet\[open\] \{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.sheet::backdrop \{[^}]*background:\s*var\(--color-scrim\)/);
    expect(css).toMatch(/@supports not selector\(:popover-open\) \{/);
  });

  it('gives every option, remove chip and sheet summary the tap-target height (AC 32)', () => {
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
    'src/components/CategorySort.tsx',
    'src/components/CategoryToolbar.tsx',
    'src/app/(public)/categoria/[slug]/page.tsx',
  ])('%s is not a client module and holds no state or effect hook', (file) => {
    const source = read(file);
    expect(source).not.toMatch(/^\s*['"]use client['"]/m);
    expect(source).not.toMatch(/\buse(State|Effect|LayoutEffect|Reducer|Transition|Optimistic|ActionState)\b/);
    expect(source).not.toMatch(/\bonChange\b|\bonClick\b|\bonKeyDown\b/);
  });

  // S19.5 (AC 29, 55, D5, TT-8): the sort is plain links and no sort or filter control is a client module. The
  // page's only scripts are the fit line's car action and the scroll of the chosen sort segment.
  it('keeps the car action and the sort scroll the only client modules among the category controls (S19.5 AC 55)', () => {
    const controls = readdirSync(path.join(process.cwd(), 'src/components')).filter((name) => /^(Category|category-|sort-).+\.tsx?$/.test(name));
    expect(controls.length, 'the scan must not go vacuous').toBeGreaterThanOrEqual(6);
    const clientModules = controls.filter((name) => /^\s*['"]use client['"]/m.test(read(`src/components/${name}`)));
    expect(clientModules).toEqual(['CategoryCarAction.tsx', 'CategorySortScroll.tsx']);
  });

  // S19.7 (AC 9, 10): the compare tick, tray and view are the category page's other client pieces. They sit outside
  // the controls scan above (Compare*), each renders nothing before hydration, and the page itself holds no hook.
  it('keeps the compare client modules exactly the provider, the tick, the tray and the view (S19.7 AC 10)', () => {
    const compare = readdirSync(path.join(process.cwd(), 'src/components')).filter((name) => /^(Compare|compare-).+\.tsx?$/.test(name));
    const clientModules = compare.filter((name) => /^\s*['"]use client['"]/m.test(read(`src/components/${name}`)));
    expect(clientModules).toEqual(['CompareProvider.tsx', 'CompareTick.tsx', 'CompareTray.tsx', 'CompareView.tsx']);
    expect(compare.filter((name) => !clientModules.includes(name)).sort()).toEqual(['compare-copy.ts', 'compare-picks.ts', 'compare-view.ts']);
  });

  it('retires the scripted sort: no sort-commit module, and the sort is no form (S19.5 AC 29)', () => {
    const names = readdirSync(path.join(process.cwd(), 'src/components'));
    expect(names).not.toContain('sort-commit.ts');
    expect(names).not.toContain('CategoryResultsPanel.tsx');
    const source = stripComments(read('src/components/CategorySort.tsx'));
    expect(source).not.toMatch(/<form\b|<select\b|<button\b|requestSubmit/);
  });

  it.each(['src/components/CategorySortScroll.tsx', 'src/components/CategorySort.tsx'])(
    '%s stores nothing, logs nothing and makes no request of its own (AC 19, 20)',
    (file) => {
      const source = stripComments(read(file));
      expect(source).not.toMatch(
        /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bcookie\b|\bfetch\b|\bXMLHttpRequest\b|\bsendBeacon\b|\bWebSocket\b|\bconsole\b|\blocation\b|\bhistory\b|\brouter\b/i,
      );
    },
  );

  it.each([
    'src/components/CategoryFilters.tsx',
    'src/components/category-filter-copy.ts',
  ])('%s imports neither the sort switch nor its scroll script: the panel stays server code (AC 18)', (file) => {
    expect(read(file)).not.toMatch(/\bCategorySort\b|\bCategorySortScroll\b/);
  });

  it('draws the sheet, the column and the strip with links and native disclosures only: no field, form, radio or script, and no button but the popover ones', () => {
    const view = viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL });
    for (const html of [draw('sheet', view), draw('column', view), drawStrip(view)]) {
      expect(html).not.toMatch(/<input\b|<select\b|<form\b|<script\b|type="radio"|type="checkbox"/);
      expect(html).not.toContain(' onchange=');
      expect(text(html)).not.toMatch(/Aplicar/);
      // A button is a popover control of the sheet (S19.5 D7): it opens or closes the sheet and submits nothing.
      for (const button of openingTags(html).filter((tag) => tag.startsWith('<button'))) {
        expect(attr(button, 'type')).toBe('button');
        expect(attr(button, 'popovertarget')).toBe(FILTER_SHEET_ID);
      }
    }
    expect(openingTags(draw('column', view) + drawStrip(view)).filter((tag) => tag.startsWith('<button'))).toEqual([]);
  });

  it('reaches every control as a link: each option, remove chip and "Borrar filtros" is an anchor with an href', () => {
    const view = viewOf(select({ viscosity: '5W-30', volumeMl: 4000 }), FACETS, { selectedBrand: BRAND_CASTROL });
    const html = draw('column', view) + draw('sheet', view) + drawStrip(view);
    for (const testId of ['filter-option', 'filter-active-remove', 'filter-remove-all', 'filter-clear-all']) {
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
    vehicle: {
      id: 1,
      slug: SLUG,
      makeSlug: ENTRY.makeSlug,
      modelSlug: ENTRY.modelSlug,
      name: `${ENTRY.make} ${ENTRY.model}`,
      model: ENTRY.model,
      generation: ENTRY.generation,
      powerCv: ENTRY.powerCv,
    },
    path: null,
  };
}
const NO_CAR: CarContext = { state: 'none', path: null };

const card = (slug: string, fitGroup: CategoryProductCard['fitGroup'] = null): PublicCategoryPage['products'][number] => ({
  slug,
  title: `Aceite ${slug}`,
  brand: 'Castrol',
  lowestPriceCents: 1999,
  offerCount: 2,
  shopCount: 2,
  lines: [
    { offerId: 1, shopName: 'Tienda A', priceCents: 1999, isBestPrice: true },
    { offerId: 2, shopName: 'Tienda B', priceCents: 2499, isBestPrice: false },
  ],
  savingCents: 500,
  hiddenShopCount: 0,
  cheapestHidden: null,
  samePrice: false,
  categorySlug: OIL,
  partNumber: null,
  fitGroup,
  // An oil row holding none of the three: no tag and no per-litre line (S17.2 AC 5).
  oil: { viscosity: null, volumeMl: null, acea: null, pricePerLitreCents: null, isBestPerLitre: false },
  compare: { lowestOffer: { offerId: 1, shopName: 'Tienda A' }, oilDetail: { oilType: null, approvals: null } },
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
    // S18.4: the sorts of the engine-oil filter set.
    sorts: ['price-asc', 'price-per-litre', 'price-desc', 'name'],
    demoOnly: false,
    indexable: true,
    attributeFilter: buildFilterGroups(facets, selection),
    withoutVolumeCount: 0,
    priceRange: null,
    priceBounds: null,
    shops: [],
    ...rest,
  };
}

/** S19.12: a list's shops as the reader gives them (Autodoc the top, Amazon and Oscaro cheapest once, Norauto never). */
const shopRow = (slug: string, name: string, productCount: number, cheapestCount: number, cheapestTag: CategoryShop['cheapestTag'], chosen = false): CategoryShop => ({
  slug,
  name,
  productCount,
  cheapestCount,
  cheapestTag,
  chosen,
});
const STRIP_SHOPS: CategoryShop[] = [
  shopRow('autodoc', 'Autodoc', 7, 6, 'top'),
  shopRow('amazon', 'Amazon', 6, 1, 'other'),
  shopRow('oscaro', 'Oscaro', 5, 1, 'other'),
  shopRow('norauto', 'Norauto', 3, 0, null),
];
/** The same list with the named slugs chosen. */
const chosenIn = (...slugs: string[]) => STRIP_SHOPS.map((shop) => (slugs.includes(shop.slug) ? { ...shop, chosen: true } : shop));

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
 * The page cut into its sheet, its column and the results beside it, the sheet cut out of the results (S19.5 D7b:
 * the sheet is the toolbar's next sibling, so it sits in the results column). The strip is in the results, never in
 * the sheet or the column (AC 21).
 */
function parts(html: string) {
  const sheetAt = html.indexOf('data-testid="filter-sheet"');
  const sheetEnd = html.indexOf('</dialog>', sheetAt) + '</dialog>'.length;
  const sheet = html.slice(sheetAt, sheetEnd);
  const asideAt = html.indexOf('<aside');
  const column = html.slice(asideAt, html.indexOf('</aside>', asideAt));
  const afterAside = html.slice(html.indexOf('</aside>', asideAt));
  const results = afterAside.replace(sheet, '');
  return { sheet, column, results };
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
  it('draws the sheet, the column and the groups twice, and no note, strip or remove-all', async () => {
    const html = await renderPage(oilPage());
    expect(tagsOf(html, 'filter-sheet')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(html, 'filter-group')).toHaveLength(8);
    expect(tagsOf(html, 'filter-note')).toHaveLength(0);
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
  });

  it('draws the brand group first, then the three attribute groups, then the Tienda group last when it draws, and Precio before them all (AC 1; S19.12 AC 22; #601 D-8; S17.7 AC 31)', async () => {
    const plain = parts(await renderPage(oilPage()));
    for (const part of [plain.sheet, plain.column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    }
    const shops = parts(await renderPage(oilPage({ shops: STRIP_SHOPS })));
    for (const part of [shops.sheet, shops.column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'viscosity', 'volume', 'acea', 'shop']);
    }
    const priced = parts(await renderPage(oilPage({ shops: STRIP_SHOPS, priceBounds: { minCents: 650, maxCents: 5490 } })));
    for (const part of [priced.sheet, priced.column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['price', 'brand', 'viscosity', 'volume', 'acea', 'shop']);
    }
  });

  it('puts the column beside the results and the sheet right after the toolbar, outside it, the sort in the results (AC 4, S19.5 D7b)', async () => {
    const html = await renderPage(oilPage());
    const { sheet, column, results } = parts(html);
    expect(html.indexOf('<aside')).toBeLessThan(html.indexOf('data-testid="filter-sheet"'));
    // The toolbar closes, then the sheet opens: its next sibling.
    expect(html).toMatch(/data-testid="filter-sheet-button"[\s\S]*?<\/div><dialog [^>]*data-testid="filter-sheet"/);
    for (const testId of ['category-toolbar', 'category-sort']) {
      expect(count(results, `data-testid="${testId}"`), testId).toBeGreaterThan(0);
      expect(count(column, `data-testid="${testId}"`), testId).toBe(0);
      expect(count(sheet, `data-testid="${testId}"`), testId).toBe(0);
    }
  });

  it('keeps every brand option in the panel and none in the toolbar: the toolbar holds the filters button and the sort only, no count (AC 4, S19.5; S20.5 AC 43)', async () => {
    const html = await renderPage(oilPage());
    const toolbarAt = html.indexOf('data-testid="category-toolbar"');
    const toolbar = html.slice(toolbarAt, html.indexOf('data-testid="filter-sheet"', toolbarAt));
    expect(toolbar).toContain('data-testid="filter-sheet-button"');
    expect(toolbar).not.toContain('data-testid="category-summary"');
    expect(toolbar).not.toMatch(/productos|IVA/);
    expect(toolbar).toContain('data-testid="category-sort"');
    expect(toolbar).not.toMatch(/filter-option|filter-group|<hr\b/);
    // The button comes first (S19.5 AC 43).
    expect(toolbar.indexOf('data-testid="filter-sheet-button"')).toBeLessThan(toolbar.indexOf('data-testid="category-sort"'));
    // Its only links are the sort's own.
    const anchors = openingTags(toolbar).filter((tag) => tag.startsWith('<a '));
    expect(anchors.length).toBe(4);
    for (const tag of anchors) expect(tag).toContain('data-testid="category-sort-option"');
    for (const testId of ['brand-chips', 'brand-chips-wide', 'brand-chips-narrow', 'brand-chip', 'brand-chip-all', 'brand-more', 'filter-option-all']) {
      expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
    }
    expect(text(html)).not.toMatch(/Todas las marcas|Cualquier/);
    // The brand names are written in the sheet and in the column, once each.
    expect(hrefsOf(parts(html).column, 'filter-option').filter((href) => href.includes('marca='))).toHaveLength(2);
  });

  it('draws the group wrapper whenever the panel draws (D-5)', async () => {
    const html = await renderPage(oilPage());
    expect(html).toMatch(/class="_withFilters_/);
    expect(html).toMatch(/class="_results_/);
  });

  it('passes the parsed selection to the loader as its sixth to eighth arguments and the shops as its ninth, nulls explicit', async () => {
    await renderPage(oilPage(), { viscosidad: '5w-30', volumen: '4500', acea: 'a3-b4', pagina: '2' });
    expect(loaderCalls).toHaveLength(1);
    expect(loaderCalls[0]).toEqual(
      categoryPageArgs(OIL, parseCategoryListingQuery({ viscosidad: '5w-30', volumen: '4500', acea: 'a3-b4', pagina: '2' }), null),
    );
    expect(loaderCalls[0]).toHaveLength(11);
    expect(loaderCalls[0].slice(5)).toEqual(['5W-30', 4500, 'A3/B4', null, null, null]);
  });

  // S19.12 TT-6 (AC 4): the page and its metadata read the loader with one 11-argument tuple, the shops one sorted key.
  it('passes the chosen shops as one sorted key, the same tuple for the page and its metadata', async () => {
    const query = { tienda: ['norauto', 'autodoc', 'norauto'] };
    await renderPage(oilPage(), query);
    const mod = await import('@/app/(public)/categoria/[slug]/page');
    vi.stubEnv('SITE_NAME', 'Sitio de prueba');
    try {
      await mod.generateMetadata({ params: Promise.resolve({ slug: OIL }), searchParams: Promise.resolve(query) });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(loaderCalls).toHaveLength(2);
    expect(loaderCalls[0]).toEqual(categoryPageArgs(OIL, parseCategoryListingQuery(query), null));
    expect(loaderCalls[0][8]).toBe('autodoc,norauto');
    expect(loaderCalls[1]).toEqual(loaderCalls[0]);
  });
});

describe('the one-brand page draws no panel; a selected brand draws it (AC 2, 3, 28, 51; A-1)', () => {
  const noGroup = { groups: [], selection: NO_ATTRIBUTE_SELECTION, activeKeys: [], leftOutCount: 0 };
  const PANEL_IDS = ['filter-sheet', 'filter-sheet-button', 'filter-column', 'filter-group', 'filter-active', 'filter-remove-all', 'filter-clear-all', 'filter-note'];

  it('draws no sheet, no column, no strip and no wrapper for one brand and no attribute group (AC 3)', async () => {
    const html = await renderPage(oilPage({ attributeFilter: noGroup, brands: [BRAND_CASTROL] }));
    for (const testId of PANEL_IDS) expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
    expect(html).not.toMatch(/class="_withFilters_/);
    expect(html).not.toMatch(/class="_results_/);
    // The toolbar of the count and the sort is still there, full width.
    expect(count(html, 'data-testid="category-toolbar"')).toBe(1);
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
    const { sheet, column, results } = parts(html);
    expect(tagsOf(html, 'filter-sheet')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    for (const part of [sheet, column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand']);
      const options = tagsOf(part, 'filter-option');
      expect(options).toHaveLength(1);
      expect(attr(options[0], 'aria-current')).toBe('true');
      // Pressing it removes the brand: the bare listing.
      expect(attr(options[0], 'href')).toBe('/categoria/aceite-de-motor');
      expect(hrefsOf(part, 'filter-clear-all')).toEqual(['/categoria/aceite-de-motor']);
    }
    expect(attr(tagsOf(html, 'filter-sheet-button')[0], 'aria-label')).toBe('Filtros, 1 seleccionado');
    expect(hrefsOf(results, 'filter-active-remove')).toEqual(['/categoria/aceite-de-motor']);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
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
    const { sheet, column } = parts(html);
    expect(tagsOf(html, 'filter-sheet')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    for (const part of [sheet, column]) {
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
    const { sheet, column } = parts(html);
    for (const scope of [sheet, column]) {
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
    const { sheet, column } = parts(html);
    for (const scope of [sheet, column]) {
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

  it('keeps every selection and the brand on each sort link, then the car, and never the page (AC 23, S19.5 AC 25)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const base = `/categoria/aceite-de-motor?${FIXED}&viscosidad=5w-30&volumen=4000`;
    expect(hrefsOf(html, 'category-sort-option')).toEqual([
      `${base}&coche=${SLUG}`,
      `${base}&orden=precio-litro&coche=${SLUG}`,
      `${base}&orden=precio-desc&coche=${SLUG}`,
      `${base}&orden=nombre&coche=${SLUG}`,
    ]);
    // No form and no field: the links are the whole control.
    expect(html).not.toMatch(/<form\b[^>]*category-sort|<select\b/);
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

  it('writes every "Borrar filtros" as the listing with no brand and no attribute, keeping the sort and the car, dropping the page (AC 24, D-3; S19.5 AC 20)', async () => {
    const html = await renderPage(PAGE, QUERY, selectedCar());
    const { sheet, column, results } = parts(html);
    expect(hrefsOf(results, 'filter-remove-all')).toEqual([`/categoria/aceite-de-motor?${CAR_END}`]);
    expect(hrefsOf(column, 'filter-clear-all')).toEqual([`/categoria/aceite-de-motor?${CAR_END}`]);
    expect(hrefsOf(sheet, 'filter-clear-all')).toEqual([`/categoria/aceite-de-motor?${CAR_END}`]);
  });

  it('writes "Borrar filtros" as the bare listing with the default sort and no car, and with the sort alone (AC 24, 39)', async () => {
    const bare = await renderPage({ ...PAGE, sort: 'price-asc' }, { marca: 'castrol', viscosidad: '5w-30' });
    expect(hrefsOf(parts(bare).results, 'filter-remove-all')).toEqual(['/categoria/aceite-de-motor']);
    expect(hrefsOf(bare, 'filter-clear-all')).toEqual(['/categoria/aceite-de-motor', '/categoria/aceite-de-motor']);
    const sorted = await renderPage(PAGE, QUERY);
    expect(hrefsOf(parts(sorted).results, 'filter-remove-all')).toEqual(['/categoria/aceite-de-motor?orden=nombre']);
  });

  it('puts coche on none of the links of the panel and the strip without a car (AC 39)', async () => {
    const html = await renderPage(PAGE, QUERY);
    const { sheet, column, results } = parts(html);
    const panelLinks = [
      ...hrefsOf(sheet, 'filter-option'),
      ...hrefsOf(column, 'filter-option'),
      ...hrefsOf(sheet, 'filter-clear-all'),
      ...hrefsOf(column, 'filter-clear-all'),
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

  it('is the first child of the results column, outside the sheet and the column, at every width (AC 20, 21)', async () => {
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }) }), { viscosidad: '5w-30' });
    const { sheet, column, results } = parts(html);
    expect(count(sheet, 'filter-active')).toBe(0);
    expect(count(column, 'filter-active')).toBe(0);
    expect(tagsOf(results, 'filter-active')).toHaveLength(1);
    expect(html).toMatch(/<div class="_results_[^"]*"><div class="_strip_[^"]*" data-testid="filter-active">/);
    // Not inside the sheet: opening it never hides the strip.
    expect(sheet).not.toContain('Quitar');
  });

  it('draws one chip for one selection and no strip "Borrar filtros"; the brand alone and an attribute alone both (AC 25, D-3)', async () => {
    const brandOnly = await renderPage(oilPage({ selectedBrand: BRAND_CASTROL }), { marca: 'castrol' });
    expect(stripChips(brandOnly)).toEqual(['Quitar filtro: marca Castrol']);
    expect(tagsOf(brandOnly, 'filter-remove-all')).toHaveLength(0);
    const attributeOnly = await renderPage(oilPage({ selection: select({ acea: 'C3' }) }), { acea: 'c3' });
    expect(stripChips(attributeOnly)).toEqual(['Quitar filtro: norma ACEA C3']);
    expect(tagsOf(attributeOnly, 'filter-remove-all')).toHaveLength(0);
  });

  it('draws the strip "Borrar filtros" from two selections, the brand and one attribute being two (AC 24, D-3; S19.5 AC 21)', async () => {
    const html = await renderPage(
      oilPage({ selectedBrand: BRAND_CASTROL, selection: select({ acea: 'C3' }) }),
      { marca: 'castrol', acea: 'c3' },
    );
    expect(stripChips(html)).toEqual(['Quitar filtro: marca Castrol', 'Quitar filtro: norma ACEA C3']);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
    const [removeAll] = tagsOf(html, 'filter-remove-all');
    expect(attr(removeAll, 'aria-label')).toBeNull();
    expect(text(html)).not.toContain('Quitar todos');
  });

  it('counts a marca that names no brand as no selection: no chip, no count, nothing selected, no "Borrar filtros" (D-18)', async () => {
    // The loader answers selectedBrand null for a slug that matches no brand; the page counts what the loader says.
    const html = await renderPage(oilPage({ selectedBrand: null }), { marca: 'no-existe' });
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(0);
    expect(tagsOf(html, 'filter-clear-all')).toHaveLength(0);
    expect(html).not.toMatch(/seleccionad/);
    expect(attr(tagsOf(html, 'filter-sheet-button')[0], 'aria-label')).toBeNull();
    // Nothing of the panel is current: the one current link is the applied sort's.
    expect(openingTags(html).filter((tag) => tag.includes('aria-current="true"')).map((tag) => attr(tag, 'data-testid'))).toEqual([
      'category-sort-option',
    ]);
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
    expect(attr(tagsOf(html, 'filter-sheet-button')[0], 'aria-label')).toBe('Filtros, 1 seleccionado');
    expect(tagsOf(html, 'filter-clear-all')).toHaveLength(2);
    expect(html).not.toContain('no-existe');
  });

  it('reads in this order: the column, the strip, the toolbar (button, sort), the sheet, the left-out note, the list, the pagination, with no positive tabindex (AC 30; S19.5)', async () => {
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
      at('<aside'),
      at('data-testid="filter-active"'),
      at('data-testid="category-toolbar"'),
      at('data-testid="filter-sheet-button"'),
      at('data-testid="category-sort"'),
      at('data-testid="filter-sheet"'),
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

  it('is drawn once with a selection and a left-out product, outside the sheet and the column, under the panel', async () => {
    const html = await renderPage(oilPage({ selection: select({ viscosity: '5W-30' }) }), { viscosidad: '5w-30' });
    expect(tagsOf(html, 'filter-note')).toHaveLength(1);
    const { sheet, column, results } = parts(html);
    expect(count(sheet, 'filter-note')).toBe(0);
    expect(count(column, 'filter-note')).toBe(0);
    expect(results.indexOf('data-testid="category-toolbar"')).toBeGreaterThan(-1);
    expect(results.indexOf('data-testid="category-toolbar"')).toBeLessThan(results.indexOf('data-testid="filter-note"'));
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
    // S20.8 T12 (AC 18, 19, 21): two selections, so the plural sentence, which names no brand, then one removal
    // link per strip chip, in its order and to its href, with the "Quitar filtro" text, before "Borrar filtros".
    const sentence = card.slice(card.indexOf('</h2>'), card.indexOf('</p>', card.indexOf('</h2>')));
    expect(text(sentence)).toBe(
      'Ningún producto cumple todos esos filtros a la vez. Prueba a quitar uno o borra todos para ver todos los productos.',
    );
    expect(text(sentence)).not.toMatch(/marca|Castrol/i);
    const stripChips = tagsOf(parts(html).results, 'filter-active-remove');
    expect(hrefsOf(card, 'filter-empty-remove')).toEqual(stripChips.map((tag) => attr(tag, 'href')));
    const removals = tagsOf(card, 'filter-empty-remove').map((tag) => {
      const at = card.indexOf(tag) + tag.length;
      return text(card.slice(at, card.indexOf('</a>', at)));
    });
    expect(removals).toEqual(['Quitar filtro: marca Castrol', 'Quitar filtro: viscosidad SAE 15W-40']);
    expect(card.lastIndexOf('data-testid="filter-empty-remove"')).toBeLessThan(card.indexOf('data-testid="category-empty-action"'));
    // The way out drops the brand and every selection, keeping the sort and the car (AC 27).
    expect(hrefsOf(card, 'category-empty-action')).toEqual([`/categoria/aceite-de-motor?orden=precio-desc&coche=${SLUG}`]);
    expect(text(card)).toContain(messages.Category.filterNoMatchAction);
    // The panel and the strip stay, every selection still removable (AC 27).
    expect(tagsOf(html, 'filter-sheet')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(2);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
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

  it('keeps the selected brand at zero so it can be removed, in the sheet and in the column, with its link removing it (A-1, D-19)', async () => {
    const brands = [
      { slug: 'castrol', label: 'Castrol', productCount: 0 },
      { slug: 'mobil', label: 'Mobil', productCount: 1 },
    ];
    const html = await renderPage(
      oilPage({ selection: select({ viscosity: '5W-30' }), brands, selectedBrand: brands[0], state: 'no-match', productCount: 0, products: [] }),
      { marca: 'castrol', viscosidad: '5w-30' },
    );
    const { sheet, column } = parts(html);
    for (const part of [sheet, column]) {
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
    const { sheet, column } = parts(html);
    for (const part of [sheet, column]) {
      expect(count(part, 'data-group="brand"')).toBe(1);
      const group = groupHtml(part, 'brand');
      expect(count(group.slice(0, group.indexOf('<details')), 'data-testid="filter-option"')).toBe(6);
      expect(text(group)).toContain('Más marcas (9)');
    }
  });

  it('shows a brand folded into the row as the selected option, with nothing to open (D-6)', async () => {
    const brands = Array.from({ length: 7 }, (_, index) => ({ slug: `marca-${index + 1}`, label: `Marca ${index + 1}`, productCount: 5 }));
    const html = await renderPage(oilPage({ brands, selectedBrand: brands[6] }), { marca: 'marca-7' });
    const { sheet, column } = parts(html);
    for (const part of [sheet, column]) {
      const group = groupHtml(part, 'brand');
      expect(group).not.toContain('<details');
      expect(count(group, 'aria-current="true"')).toBe(1);
    }
  });
});

describe('the all-left-out state under a selection (D-11)', () => {
  it('offers "Borrar filtros" first and the car change second', async () => {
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
    expect(tagsOf(html, 'filter-sheet')).toHaveLength(1);
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(2);
    expect(tagsOf(html, 'filter-remove-all')).toHaveLength(1);
  });
});

// S19.5 TT-11 (AC 22, row A-8): the empty states' copy, their one way out, and what stays drawn around them.
describe('the empty states (S19.5 TT-11, AC 22)', () => {
  const cardOf = (html: string) => {
    const at = html.indexOf('data-testid="category-empty"');
    return html.slice(at, html.indexOf('</section>', at));
  };
  const toolbarOf = (html: string) => {
    const at = html.indexOf('data-testid="category-toolbar"');
    return at === -1 ? '' : html.slice(html.lastIndexOf('<', at), html.indexOf('<dialog', at));
  };
  const emptyLeftOut = (over: Partial<PublicCategoryPage> & { selection?: AttributeSelection }) =>
    oilPage({ state: 'all-left-out', productCount: 0, products: [], fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 }, ...over });

  it('says "Nada coincide con esos filtros", the owner\'s sentence and "Borrar filtros" when the selections match nothing', async () => {
    const html = await renderPage(
      oilPage({ selection: select({ viscosity: '15W-40' }), state: 'no-match', productCount: 0, products: [] }),
      { viscosidad: '15w-40' },
    );
    const card = cardOf(html);
    expect(text(card.slice(card.indexOf('<h2'), card.indexOf('</h2>')))).toBe('Nada coincide con esos filtros');
    // S20.8 (AC 18, 20): one selection, so the singular sentence and no removal list.
    expect(text(card)).toContain('Ningún producto cumple ese filtro. Bórralo para ver todos los productos.');
    expect(tagsOf(card, 'filter-empty-remove')).toHaveLength(0);
    const [action] = tagsOf(card, 'category-empty-action');
    expect(attr(action, 'href')).toBe('/categoria/aceite-de-motor');
    const after = card.slice(card.indexOf('data-testid="category-empty-action"'));
    expect(text(after.slice(after.indexOf('>') + 1, after.indexOf('</a>')))).toBe('Borrar filtros');
  });

  it('keeps the column, the strip and the sheet drawn on no match, and the toolbar is the "Filtros" button alone', async () => {
    const html = await renderPage(
      oilPage({ selection: select({ viscosity: '15W-40' }), state: 'no-match', productCount: 0, products: [] }),
      { viscosidad: '15w-40' },
    );
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(html, 'filter-sheet')).toHaveLength(1);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(1);
    const toolbar = toolbarOf(html);
    expect(tagsOf(toolbar, 'filter-sheet-button')).toHaveLength(1);
    expect(tagsOf(toolbar, 'category-sort')).toHaveLength(0);
    expect(tagsOf(toolbar, 'category-summary')).toHaveLength(0);
    expect(text(toolbar)).toBe('Filtros · 1');
  });

  it('reads "Borrar filtros" on the brand-only all-left-out card, its link dropping the brand and keeping the car', async () => {
    const html = await renderPage(emptyLeftOut({ selectedBrand: BRAND_CASTROL }), { marca: 'castrol' }, selectedCar());
    const card = cardOf(html);
    const [action] = tagsOf(card, 'category-empty-action');
    expect(attr(action, 'href')).toBe(`/categoria/aceite-de-motor?coche=${SLUG}`);
    const after = card.slice(card.indexOf('data-testid="category-empty-action"'));
    expect(text(after.slice(after.indexOf('>') + 1, after.indexOf('</a>')))).toBe('Borrar filtros');
    expect(text(card)).not.toMatch(/Quitar el filtro|Quitar los filtros/);
  });

  it('reads "Borrar filtros" on the all-left-out card under an attribute selection, the toolbar the button alone', async () => {
    const html = await renderPage(emptyLeftOut({ selection: select({ viscosity: '5W-30' }) }), { viscosidad: '5w-30' }, selectedCar());
    const after = cardOf(html).slice(cardOf(html).indexOf('data-testid="category-empty-action"'));
    expect(text(after.slice(after.indexOf('>') + 1, after.indexOf('</a>')))).toBe('Borrar filtros');
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(parts(html).results, 'filter-active-remove')).toHaveLength(1);
    const toolbar = toolbarOf(html);
    expect(tagsOf(toolbar, 'filter-sheet-button')).toHaveLength(1);
    expect(tagsOf(toolbar, 'category-sort')).toHaveLength(0);
  });

  it('draws no toolbar on an empty state of a category with no panel', async () => {
    const html = await renderPage(
      emptyLeftOut({ attributeFilter: null, brands: [BRAND_CASTROL] }),
      {},
      selectedCar(),
    );
    expect(tagsOf(html, 'category-toolbar')).toHaveLength(0);
    expect(tagsOf(html, 'filter-sheet-button')).toHaveLength(0);
  });
});

// S17.7 T17.7.5 (ACs 35, 37, 41 to 44, 49 to 54): the page with a price range. The loader is stubbed, so each case gives
// the state the loader decided; which state it decides is tests/unit/listing-state.test.ts.
describe('the page with a price range (S17.7)', () => {
  const BOUNDS = { minCents: 650, maxCents: 5490 };
  const RANGE = { fromCents: 1000, toCents: 1950 };
  const PRICED_QUERY = { precio_desde: '10', precio_hasta: '19,5' };
  const FULL = oilPage({
    selectedBrand: BRAND_CASTROL,
    selection: select({ viscosity: '5W-30' }),
    shops: chosenIn('amazon'),
    sort: 'name',
    page: 2,
    pageCount: 3,
    fit: { fitsCount: 3, unknownCount: 0, leftOutCount: 1 },
    products: [card('uno', 'fits')],
    priceRange: RANGE,
    priceBounds: BOUNDS,
  });
  const FULL_QUERY = { ...PRICED_QUERY, marca: 'castrol', viscosidad: '5w-30', tienda: 'amazon', orden: 'nombre', pagina: '2' };
  const emptyCard = (html: string) => {
    const at = html.indexOf('data-testid="category-empty"');
    return html.slice(at, html.indexOf('</section>', at));
  };
  /** The card's heading, its sentence and its exits. */
  const emptyFacts = (html: string) => {
    const section = emptyCard(html);
    const body = section.slice(section.indexOf('</h2>'));
    return {
      // The no-break spaces matter here, so the text is read without `text()`, which folds them.
      heading: section.slice(section.indexOf('>', section.indexOf('<h2')) + 1, section.indexOf('</h2>')),
      body: body.slice(body.indexOf('>', body.indexOf('<p')) + 1, body.indexOf('</p>')),
      exits: openingTags(section).filter((tag) => tag.startsWith('<a ')).map((tag) => [attr(tag, 'data-testid'), attr(tag, 'href')]),
    };
  };

  it('keeps the range in every link that stays on the listing and drops it where a press clears it (AC 41 to 43)', async () => {
    const html = await renderPage(FULL, FULL_QUERY, selectedCar());
    const keeping = ['pagination-prev', 'pagination-next', 'category-sort-option', 'filter-option', 'category-shop-card', 'category-shop-bar-clear'];
    for (const testId of keeping) {
      const hrefs = hrefsOf(html, testId);
      expect(hrefs.length, testId).toBeGreaterThan(0);
      for (const href of hrefs) expect([param(href, 'precio_desde'), param(href, 'precio_hasta')], `${testId} ${href}`).toEqual(['10', '19.50']);
    }
    // The way back from the car picker is this listing, range included.
    const back = param(hrefsOf(html, 'category-car-action')[0], 'volver') ?? '';
    expect([param(back, 'precio_desde'), param(back, 'precio_hasta')]).toEqual(['10', '19.50']);

    const removes = tagsOf(html, 'filter-active-remove').map((tag) => [attr(tag, 'data-key'), attr(tag, 'href')]);
    expect(removes).toEqual([
      ['brand', `/categoria/aceite-de-motor?viscosidad=5w-30&precio_desde=10&precio_hasta=19.50&tienda=amazon&orden=nombre&coche=${SLUG}`],
      ['viscosity', `/categoria/aceite-de-motor?marca=castrol&precio_desde=10&precio_hasta=19.50&tienda=amazon&orden=nombre&coche=${SLUG}`],
      ['price', `/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&tienda=amazon&orden=nombre&coche=${SLUG}`],
    ]);
    const cleared = [...hrefsOf(html, 'filter-clear-all'), ...hrefsOf(html, 'filter-remove-all')];
    expect(cleared).toEqual(Array(3).fill(`/categoria/aceite-de-motor?orden=nombre&coche=${SLUG}`));
    // The breadcrumb leads to other categories: the car alone (AC 44).
    const trail = html.slice(html.indexOf('data-testid="breadcrumb"'), html.indexOf('</nav>'));
    expect(everyHref(trail)).toEqual([`/?coche=${SLUG}`, `/categoria/mantenimiento-del-coche?coche=${SLUG}`]);
  });

  it('carries the car alone to the subcategories of a group page (AC 44, 55)', async () => {
    childrenHolder.current = [{ slug: OIL, name: 'Aceite de motor' }];
    try {
      const html = await renderPage({ ...FULL, slug: 'grupo', ancestors: [] }, FULL_QUERY, selectedCar());
      expect(hrefsOf(html, 'subcategory-link')).toEqual([`/categoria/aceite-de-motor?coche=${SLUG}`]);
    } finally {
      childrenHolder.current = [];
    }
  });

  it('sends the rest of the listing from both forms, the car last and the page dropped (AC 34)', async () => {
    const { sheet, column } = parts(await renderPage(FULL, FULL_QUERY, selectedCar()));
    for (const part of [sheet, column]) {
      const hidden = openingTags(part).filter((tag) => attr(tag, 'type') === 'hidden');
      expect(hidden.map((tag) => [attr(tag, 'name'), attr(tag, 'value')])).toEqual([
        ['marca', 'castrol'],
        ['viscosidad', '5w-30'],
        ['tienda', 'amazon'],
        ['orden', 'nombre'],
        ['coche', SLUG],
      ]);
    }
  });

  it('echoes a bad value in its two fields and writes it nowhere else (AC 35, 37)', async () => {
    const html = await renderPage(
      oilPage({ priceRange: { fromCents: null, toCents: 2000 }, priceBounds: BOUNDS, page: 1, pageCount: 2 }),
      { precio_desde: 'zzbad', precio_hasta: '20' },
    );
    const holding = openingTags(html).filter((tag) => tag.includes('zzbad'));
    expect(holding.map((tag) => attr(tag, 'data-testid'))).toEqual(['filter-price-from', 'filter-price-from']);
    for (const href of hrefsOf(html, 'category-sort-option')) {
      expect(namesOf(href)).not.toContain('precio_desde');
      expect(param(href, 'precio_hasta')).toBe('20');
    }
  });

  it.each([
    [{ fromCents: 10000, toCents: 20000 }, 'entre 100 y 200\u00a0€.'],
    [{ fromCents: 10000, toCents: null }, 'en 100\u00a0€ o más.'],
    [{ fromCents: null, toCents: 100 }, 'en 1\u00a0€ o menos.'],
    [{ fromCents: 10000, toCents: 10000 }, 'en 100\u00a0€.'],
    [{ fromCents: null, toCents: 0 }, 'en 0\u00a0€ o menos.'],
  ])('draws the price card when the range alone leaves nothing: %o (AC 49, 50, 54)', async (priceRange, tail) => {
    const nothing = { state: 'price-no-match' as const, productCount: 0, products: [], priceRange, sort: 'name' as const };
    const html = await renderPage(oilPage({ ...nothing, priceBounds: BOUNDS }));
    expect(emptyFacts(html)).toEqual({
      heading: `Ningún producto tiene su mejor precio ${tail}`,
      body: 'Los mejores precios de esta categoría van de 6,50\u00a0€ a 54,90\u00a0€. Prueba con otro precio o borra los filtros para ver todos los productos.',
      exits: [['category-empty-action', '/categoria/aceite-de-motor?orden=nombre']],
    });
    expect(text(emptyCard(html))).toMatch(/Borrar filtros$/);
    // The way back stays: the fields, the chip and the button; no count and no sort.
    expect(tagsOf(html, 'filter-price-from')).toHaveLength(2);
    expect(tagsOf(html, 'filter-active-remove')).toHaveLength(1);
    expect(tagsOf(html, 'filter-sheet-button')).toHaveLength(1);
    expect([...tagsOf(html, 'category-summary'), ...tagsOf(html, 'category-sort')]).toEqual([]);
  });

  it('says no scale when the category has one price, the panel holding Precio alone (AC 50, 54)', async () => {
    const html = await renderPage(
      oilPage({ state: 'price-no-match', productCount: 0, products: [], priceRange: RANGE, attributeFilter: null, brands: [] }),
      PRICED_QUERY,
    );
    expect(emptyFacts(html).body).toBe('Prueba con otro precio o borra los filtros para ver todos los productos.');
    expect(tagsOf(parts(html).column, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['price']);
  });

  it('keeps the general card when a car narrows the list too (AC 51)', async () => {
    const html = await renderPage(
      oilPage({ state: 'no-match', productCount: 0, products: [], priceRange: RANGE, priceBounds: BOUNDS, fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 0 } }),
      PRICED_QUERY,
      selectedCar(),
    );
    expect(emptyFacts(html)).toEqual({
      heading: 'Nada coincide con esos filtros',
      body: 'Ningún producto cumple ese filtro. Bórralo para ver todos los productos.',
      exits: [['category-empty-action', `/categoria/aceite-de-motor?coche=${SLUG}`]],
    });
  });

  it('offers another price on the shop card, the bar kept, and only with a range (AC 52)', async () => {
    const shopEmpty = { state: 'shop-no-match' as const, productCount: 0, products: [], shops: chosenIn('amazon'), priceBounds: BOUNDS };
    const ranged = await renderPage(oilPage({ ...shopEmpty, priceRange: RANGE }), { ...PRICED_QUERY, tienda: 'amazon' });
    expect(emptyFacts(ranged)).toEqual({
      heading: 'Ninguna tienda tiene estos productos con esos filtros.',
      body: 'Prueba con otras tiendas, con otro precio o borra los filtros para ver todos los productos.',
      exits: [['category-empty-action', '/categoria/aceite-de-motor']],
    });
    expect(tagsOf(ranged, 'category-shop-bar')).toHaveLength(1);
    const plain = await renderPage(oilPage(shopEmpty), { tienda: 'amazon' });
    expect(emptyFacts(plain).body).toBe('Prueba con otras tiendas o borra los filtros para ver todos los productos.');
  });

  it('puts "Borrar filtros" before the car change when a range leaves only non-fits (AC 53)', async () => {
    const html = await renderPage(
      oilPage({ state: 'all-left-out', productCount: 0, products: [], priceRange: RANGE, priceBounds: BOUNDS, fit: { fitsCount: 0, unknownCount: 0, leftOutCount: 3 } }),
      PRICED_QUERY,
      selectedCar(),
    );
    const { heading, exits } = emptyFacts(html);
    expect(heading).toBe(`Ningún producto es compatible con tu ${ENTRY.make} ${ENTRY.model}`);
    expect(exits.map(([testId]) => testId)).toEqual(['category-empty-action', 'fit-change-car']);
    expect(exits[0][1]).toBe(`/categoria/aceite-de-motor?coche=${SLUG}`);
  });
});

// S17.8: the search page draws the category's panel and sort over its own loader's result. Every href below is a
// literal of the address rules (`q`, `marca`, `tienda` sorted, `orden`, `pagina`, then `coche`).
describe('the search page draws the Marca and Tienda filters and the sort, and no engine-oil filter (S17.8 AC 66)', () => {
  type SearchResults = Extract<PublicSearchPage, { state: 'results' }>;
  type SearchFilterEmpty = Extract<PublicSearchPage, { state: 'filter-empty' }>;
  const QUERY = { q: 'aceite', pagina: '2', viscosidad: '5w-30', volumen: '4500', acea: 'a3-b4', tienda: 'autodoc' };

  /** The loader's shops: search has no shop strip, so no cheapest count and no tag. */
  const searchShops = (...chosen: string[]): CategoryShop[] =>
    chosenIn(...chosen).map((shop) => ({ ...shop, cheapestCount: 0, cheapestTag: null }));

  const NO_CHOICE = {
    sort: 'price-asc' as const,
    termProductCount: 5,
    brands: [BRAND_CASTROL, BRAND_MOBIL],
    selectedBrand: null,
    shops: searchShops(),
  };
  /** Search results as the loader returns them without a car; every field is a default a test overrides. */
  const searchResults = (over: Partial<SearchResults> = {}): SearchResults => ({
    state: 'results',
    term: 'aceite',
    page: 1,
    pageCount: 1,
    productCount: 3,
    products: [card('uno'), card('dos'), card('tres')],
    demoOnly: false,
    fit: null,
    ...NO_CHOICE,
    ...over,
  });
  const filterEmpty = (over: Partial<SearchFilterEmpty> = {}): SearchFilterEmpty => ({
    state: 'filter-empty',
    term: 'aceite',
    ...NO_CHOICE,
    selectedBrand: BRAND_CASTROL,
    shops: searchShops('norauto'),
    ...over,
  });

  async function renderSearch(
    result: PublicSearchPage,
    query: Record<string, string | string[]> = { q: 'aceite' },
    car: CarContext = NO_CAR,
  ): Promise<string> {
    carHolder.current = car;
    searchHolder.current = result;
    const { default: SearchPage } = await import('@/app/(public)/buscar/page');
    return renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve(query) }));
  }

  /** The middle page of a filtered search with a car: a brand, two shops and a sort. */
  const CHOSEN = searchResults({
    page: 2,
    pageCount: 3,
    productCount: 60,
    products: [card('uno', 'fits')],
    fit: { fitsCount: 30, unknownCount: 30, leftOutCount: 0, exactNoFitCount: 0 },
    sort: 'name',
    termProductCount: 80,
    selectedBrand: BRAND_CASTROL,
    shops: searchShops('autodoc', 'amazon'),
  });
  const CAR = `coche=${SLUG}`;
  const present = (html: string, ids: string[]) => ids.filter((id) => count(html, `data-testid="${id}"`) > 0);
  const PANEL = ['filter-column', 'filter-sheet', 'filter-sheet-button', 'filter-group', 'filter-active'];

  it('reads its term, page, car, brand, sort and shops: the loader is called with them and never with an engine-oil key (S17.8)', async () => {
    await renderSearch(CHOSEN, QUERY, selectedCar());
    expect(searchCalls).toHaveLength(1);
    expect(searchCalls[0]).toEqual(['aceite', 2, 1, null, 'price-asc', 'autodoc']);
  });

  it('draws the column, the sheet and its button with Marca then Tienda, and no oil group, note, shop strip or shop bar (AC 12, 13)', async () => {
    const html = await renderSearch(searchResults());
    for (const part of [parts(html).sheet, parts(html).column]) {
      expect(tagsOf(part, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['brand', 'shop']);
    }
    expect(tagsOf(html, 'filter-sheet-button')).toHaveLength(1);
    expect(present(html, ['filter-active', 'filter-note', 'category-shop-strip', 'category-shop-card', 'category-shop-bar'])).toEqual([]);
    // The count stays in the search box card, once; the toolbar has none (AC 39).
    expect(present(html, ['category-summary'])).toEqual([]);
    expect(tagsOf(html, 'search-summary')).toHaveLength(1);
  });

  // US-20.5 AC 29 (CR-4): the category page drops its no-fits note, the search page, which has no car line, keeps it.
  it('keeps the no-fits note on the search page when the car fits nothing (US-20.5 AC 29)', async () => {
    const html = await renderSearch(
      searchResults({
        products: [card('uno', 'unknown')],
        fit: { fitsCount: 0, unknownCount: 3, leftOutCount: 0, exactNoFitCount: 0 },
      }),
      { q: 'aceite' },
      selectedCar(),
    );
    const at = html.indexOf('data-testid="listing-note"');
    expect(at).toBeGreaterThan(-1);
    const note = html.slice(html.lastIndexOf('<', at), html.indexOf('</', at));
    expect(text(note)).toBe(messages.Fit.noFitsNote.replace('{car}', `${ENTRY.make} ${ENTRY.model}`));
  });

  // US-20.5 AC 21 to 23, guardrail 4 (CR-5): the search page's VAT statement is the sentence alone under the h1,
  // once, before the first card, and never the "IVA incl." abbreviation.
  it('says "Precios con IVA incluido." alone under the h1, once, before the first card (US-20.5 AC 21 to 23)', async () => {
    for (const car of [NO_CAR, selectedCar()]) {
      const html = await renderSearch(searchResults(), { q: 'aceite' }, car);
      const after = /<\/h1>\s*<p\b[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1];
      expect(text(after ?? '')).toBe(messages.Product.vatIncluded);
      expect(html.split(messages.Product.vatIncluded)).toHaveLength(2);
      expect(html.indexOf(messages.Product.vatIncluded)).toBeLessThan(html.indexOf('data-testid="category-card"'));
      expect(text(html)).not.toContain('IVA incl.');
    }
  });

  it('keeps the term, the car and every other choice in each link, drops the page, and writes no engine-oil key (AC 7, 8, 41)', async () => {
    const html = await renderSearch(CHOSEN, QUERY, selectedCar());
    const brandAndSort = (tiendas: string) => `/buscar?q=aceite&marca=castrol${tiendas}&orden=nombre&${CAR}`;
    const BOTH = '&tienda=amazon&tienda=autodoc';
    for (const part of [parts(html).sheet, parts(html).column]) {
      expect(hrefsOf(groupHtml(part, 'brand'), 'filter-option')).toEqual([
        `/buscar?q=aceite${BOTH}&orden=nombre&${CAR}`,
        `/buscar?q=aceite&marca=mobil${BOTH}&orden=nombre&${CAR}`,
      ]);
      expect(hrefsOf(groupHtml(part, 'shop'), 'filter-option')).toEqual([
        brandAndSort('&tienda=amazon'),
        brandAndSort('&tienda=autodoc'),
        brandAndSort(`${BOTH}&tienda=oscaro`),
        brandAndSort(`${BOTH}&tienda=norauto`),
      ]);
    }
    expect(hrefsOf(html, 'category-sort-option')).toEqual([
      `/buscar?q=aceite&marca=castrol${BOTH}&${CAR}`,
      `/buscar?q=aceite&marca=castrol${BOTH}&orden=precio-desc&${CAR}`,
      brandAndSort(BOTH),
    ]);
    expect(hrefsOf(html, 'pagination-prev')).toEqual([brandAndSort(BOTH)]);
    expect(hrefsOf(html, 'pagination-next')).toEqual([`/buscar?q=aceite&marca=castrol${BOTH}&orden=nombre&pagina=3&${CAR}`]);
    // A new term carries the term and the car alone (AC 9).
    const fields = openingTags(html).filter((tag) => tag.startsWith('<input')).map((tag) => attr(tag, 'name'));
    expect([...fields].sort()).toEqual(['coche', 'q']);
    for (const name of everyHref(html).flatMap(namesOf)) expect(['viscosidad', 'volumen', 'acea'], name).not.toContain(name);
  });

  it('builds its links from the result, so a value the loader did not keep is in none of them (AC 21, 22)', async () => {
    const plain = await renderSearch(searchResults());
    const asked = await renderSearch(searchResults(), { q: 'aceite', marca: 'oculta', tienda: ['oculta', 'otra'], orden: 'precio-litro' });
    expect(asked).toBe(plain);
  });

  it('names the brand, then each chosen shop by slug, in the strip, each chip removing that one choice (AC 20, D-27)', async () => {
    const html = await renderSearch(CHOSEN, QUERY, selectedCar());
    const chips = tagsOf(html, 'filter-active-remove');
    expect(chips.map((tag) => attr(tag, 'aria-label'))).toEqual([
      'Quitar filtro: marca Castrol',
      'Quitar filtro: tienda Amazon',
      'Quitar filtro: tienda Autodoc',
    ]);
    expect(chips.map((tag) => attr(tag, 'href'))).toEqual([
      `/buscar?q=aceite&tienda=amazon&tienda=autodoc&orden=nombre&${CAR}`,
      `/buscar?q=aceite&marca=castrol&tienda=autodoc&orden=nombre&${CAR}`,
      `/buscar?q=aceite&marca=castrol&tienda=amazon&orden=nombre&${CAR}`,
    ]);
    expect(attr(tagsOf(html, 'filter-sheet-button')[0], 'aria-label')).toBe('Filtros, 3 seleccionados');
    // The strip's, the column's and the sheet's: the brand and the shops go, the sort and the car stay (D-33).
    const clears = [...hrefsOf(html, 'filter-remove-all'), ...hrefsOf(html, 'filter-clear-all')];
    expect(clears).toEqual(Array(3).fill(`/buscar?q=aceite&orden=nombre&${CAR}`));
  });

  it('draws the strip for a shop chosen alone, with its label (AC 20, D-27)', async () => {
    const html = await renderSearch(searchResults({ shops: searchShops('amazon') }));
    expect(tagsOf(html, 'filter-active')).toHaveLength(1);
    expect(text(html)).toContain('Quitar: Amazon');
    expect(hrefsOf(html, 'filter-active-remove')).toEqual(['/buscar?q=aceite']);
  });

  it('offers three sorts and marks the one applied (AC 5)', async () => {
    const current = (html: string) =>
      tagsOf(html, 'category-sort-option').filter((tag) => attr(tag, 'aria-current') === 'true').map((tag) => attr(tag, 'data-sort'));
    const html = await renderSearch(searchResults());
    expect(tagsOf(html, 'category-sort-option').map((tag) => attr(tag, 'data-sort'))).toEqual(['precio-asc', 'precio-desc', 'nombre']);
    expect(current(html)).toEqual(['precio-asc']);
    expect(current(await renderSearch(searchResults({ sort: 'price-desc' })))).toEqual(['precio-desc']);
  });

  it('draws the sort alone, with no wrapper, when no group draws (AC 13, 32)', async () => {
    const html = await renderSearch(searchResults({ brands: [BRAND_CASTROL], shops: [searchShops()[0]] }));
    expect(present(html, PANEL)).toEqual([]);
    expect(tagsOf(html, 'category-sort')).toHaveLength(1);
  });

  it('draws no panel and no toolbar for a term with one product, two shops included (AC 13, 46, D-28)', async () => {
    const one = searchResults({ termProductCount: 1, productCount: 1, products: [card('uno')], brands: [{ ...BRAND_CASTROL, productCount: 1 }] });
    const html = await renderSearch(one);
    expect(present(html, [...PANEL, 'category-toolbar', 'category-sort'])).toEqual([]);
    expect(tagsOf(html, 'category-card')).toHaveLength(1);
    // A choice on it keeps its groups and its strip, still with no sort.
    const chosen = await renderSearch({ ...one, shops: searchShops('amazon') });
    expect(present(chosen, PANEL)).toEqual(PANEL);
    expect(present(chosen, ['category-sort'])).toEqual([]);
  });

  it('keeps the panel and draws no sort when the filters leave one product of several (AC 32)', async () => {
    const html = await renderSearch(searchResults({ productCount: 1, products: [card('uno')], selectedBrand: BRAND_MOBIL }));
    expect(present(html, PANEL)).toEqual(PANEL);
    expect(present(html, ['category-sort'])).toEqual([]);
  });

  it.each([
    ['without a car', NO_CAR, ''],
    ['with a car', selectedCar(), `&${CAR}`],
  ])('draws the filter-empty state %s: the term, the panel, the strip and one clearing card (AC 44, D-29)', async (_name, car, tail) => {
    const html = await renderSearch(filterEmpty({ sort: 'price-desc' }), { q: 'aceite' }, car);
    expect(present(html, PANEL)).toEqual(PANEL);
    expect(present(html, ['search-summary', 'category-sort', 'category-card', 'pagination-next', 'pagination-prev'])).toEqual([]);
    expect(tagsOf(html, 'category-empty')).toHaveLength(1);
    const empty = html.slice(html.indexOf('data-testid="category-empty"'));
    expect(text(empty.slice(empty.indexOf('<h2'), empty.indexOf('</section>')))).toBe(
      'Nada coincide con esos filtros Hay productos para «aceite», pero ninguno cumple todos esos filtros a la vez. ' +
        'Prueba a quitar uno o borra todos para verlos. ' +
        'Quitar filtro: marca Castrol Quitar filtro: tienda Norauto Borrar filtros',
    );
    expect(hrefsOf(html, 'category-empty-action')).toEqual([`/buscar?q=aceite&orden=precio-desc${tail}`]);
    // S20.8 (AC 25, 26): one removal link per strip chip, brand then shop, each keeping the term, the other filter,
    // the sort and the car.
    expect(hrefsOf(empty, 'filter-empty-remove')).toEqual([
      `/buscar?q=aceite&tienda=norauto&orden=precio-desc${tail}`,
      `/buscar?q=aceite&marca=castrol&orden=precio-desc${tail}`,
    ]);
    expect(tagsOf(html, 'filter-active-remove')).toHaveLength(2);
    const field = openingTags(html).find((tag) => tag.startsWith('<input') && attr(tag, 'name') === 'q');
    expect(attr(field ?? '', 'value')).toBe('aceite');
  });

  it.each<[string, PublicSearchPage]>([
    ['no results', { state: 'no-results', term: 'aceite' }],
    ['an empty query', { state: 'empty-query', term: '' }],
    ['everything left out', { state: 'all-left-out', term: 'aceite', leftOutCount: 2 }],
  ])('draws no panel and no toolbar for %s, whatever the address carries (AC 45)', async (_name, result) => {
    const plain = await renderSearch(result, { q: 'aceite' }, selectedCar());
    const asked = await renderSearch(result, { q: 'aceite', marca: 'castrol', tienda: 'amazon', orden: 'nombre' }, selectedCar());
    expect(asked).toBe(plain);
    expect(present(asked, [...PANEL, 'category-toolbar'])).toEqual([]);
  });

  it.each<[string, PublicSearchPage, boolean]>([
    ['no results', { state: 'no-results', term: 'aceite' }, true],
    ['an empty query', { state: 'empty-query', term: '' }, false],
  ])('draws the %s card with no action, then the panel after it, or nothing for a null panel (S20.8 T8, AC 11, 13, 14)', async (_name, result, drawn) => {
    browseHolder.current = { groups: [{ slug: 'grupo-a', name: 'Grupo A', productCount: 4, children: [] }], more: false };
    try {
      const html = await renderSearch(result, { q: result.term });
      expect(tagsOf(html, 'category-empty')).toHaveLength(1);
      const card = html.slice(html.indexOf('data-testid="category-empty"'), html.indexOf('</section>', html.indexOf('data-testid="category-empty"')));
      expect(card).not.toMatch(/<a\b|category-empty-action/);
      expect(card.includes('data-testid="empty-drawing"')).toBe(drawn);
      expect(html.indexOf('data-testid="category-empty"')).toBeLessThan(html.indexOf('data-testid="browse-categories"'));
      expect(hrefsOf(html, 'browse-group-link')).toEqual(['/categoria/grupo-a']);
      browseHolder.current = null;
      const bare = await renderSearch(result, { q: result.term });
      expect(present(bare, ['browse-categories'])).toEqual([]);
      expect(tagsOf(bare, 'category-empty')).toHaveLength(1);
    } finally {
      browseHolder.current = null;
    }
  });

  it('draws the filters and the sort as links, with no field and no script of their own (AC 55)', async () => {
    const html = await renderSearch(CHOSEN, QUERY, selectedCar());
    expect(html).not.toMatch(/<select\b|<script\b|\son[a-z]+=/);
    expect(count(html, '<form')).toBe(1);
  });
});

// S19.12 TT-16 (AC 5 to 7, 12, 13, 19, 21 to 25, 36, 37, 42, 47; 03-ux § 3, § 4, § 8; 05-design D10, D11): the shop
// strip, the shop bar and the Tienda group on the rendered page, with no script. The reader's shops are the fixture;
// what the page does with them is read from the markup and the hrefs it writes.
describe('the shop strip, the bar and the Tienda group on the page (S19.12 TT-16)', () => {
  const sliceFrom = (html: string, testId: string, close: string) => {
    const at = html.indexOf(`data-testid="${testId}"`);
    return at === -1 ? '' : html.slice(html.lastIndexOf('<', at), html.indexOf(close, at) + close.length);
  };
  const stripOf = (html: string) => sliceFrom(html, 'category-shop-strip', '</section>');
  const barOf = (html: string) => sliceFrom(html, 'category-shop-bar', '</div>');
  const cardOf = (html: string, slug: string) => {
    const at = html.indexOf(`data-shop="${slug}"`);
    return html.slice(html.lastIndexOf('<a', at), html.indexOf('</a>', at) + '</a>'.length);
  };
  const CHOSEN = oilPage({
    shops: chosenIn('amazon'),
    selectedBrand: BRAND_CASTROL,
    selection: select({ viscosity: '5W-30' }),
    sort: 'name',
    page: 2,
    pageCount: 3,
    productCount: 60,
  });
  const CHOSEN_QUERY = { tienda: 'amazon', marca: 'castrol', viscosidad: '5w-30', orden: 'nombre', pagina: '2' };
  const REST = `marca=castrol&viscosidad=5w-30`;

  it('draws the strip as the first child of the results column, then the bar, the filter strip and the toolbar (AC 12, 25)', async () => {
    const html = await renderPage(CHOSEN, CHOSEN_QUERY);
    const results = html.slice(html.indexOf('class="_results_'));
    const firstId = /data-testid="([^"]+)"/.exec(results)?.[1];
    expect(firstId).toBe('category-shop-strip');
    const order = ['category-shop-strip', 'category-shop-bar', 'filter-active', 'category-toolbar'].map((id) =>
      results.indexOf(`data-testid="${id}"`),
    );
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const part of [parts(html).sheet, parts(html).column]) {
      expect(count(part, 'category-shop-strip'), 'not in the panel').toBe(0);
      expect(count(part, 'category-shop-bar'), 'not in the panel').toBe(0);
    }
  });

  // S20.5 (AC 36, 37, 40, 41; amends S19.12 AC 13): the strip is one native details, closed in the served HTML;
  // its summary holds the title (no longer a heading) that names the section; the hint and the cards are inside.
  it('is a section named by its title, folded in a closed details: the title in the summary, the hint and one card per shop inside (AC 13, 14, 17; S20.5 AC 36, 40)', async () => {
    const strip = stripOf(await renderPage(oilPage({ shops: STRIP_SHOPS })));
    const [section] = tagsOf(strip, 'category-shop-strip');
    const [title] = tagsOf(strip, 'category-shop-strip-title');
    expect(section.startsWith('<section')).toBe(true);
    expect(title.startsWith('<span')).toBe(true);
    expect(strip).not.toMatch(/<h[1-6]\b/);
    expect(attr(section, 'aria-labelledby')).toBe(attr(title, 'id'));
    const details = /<details\b([^>]*)>([\s\S]*)<\/details>/.exec(strip);
    expect(details, 'the strip folds in a details').not.toBeNull();
    expect(details?.[1]).not.toMatch(/\sopen\b/);
    const summary = /<summary\b[^>]*>([\s\S]*?)<\/summary>/.exec(details?.[2] ?? '')?.[1] ?? '';
    expect(summary).toContain('data-testid="category-shop-strip-title"');
    expect(text(summary)).toBe('4 tiendas venden estos aceites');
    const body = (details?.[2] ?? '').slice((details?.[2] ?? '').indexOf('</summary>'));
    expect(body).toContain('data-testid="category-shop-strip-hint"');
    expect(tagsOf(body, 'category-shop-card')).toHaveLength(4);
    expect(text(sliceFrom(strip, 'category-shop-strip-hint', '</p>'))).toBe('Toca una para ver solo sus precios');
    expect(tagsOf(strip, 'category-shop-card').map((tag) => attr(tag, 'data-shop'))).toEqual(['autodoc', 'amazon', 'oscaro', 'norauto']);
    expect(tagsOf(strip, 'category-shop-card-wins').map((tag) => attr(tag, 'data-top'))).toEqual(['true', 'false', 'false']);
    // The tile carries the card lines' initials rule (shopInitials), hidden from assistive technology.
    expect(text(cardOf(strip, 'autodoc'))).toBe('AU Autodoc 7 productos Más barata en 6');
  });

  it('says "estos productos" on a category without the engine-oil filter set (AC 13, 21)', async () => {
    const strip = stripOf(await renderPage(oilPage({ shops: STRIP_SHOPS, attributeFilter: null, sorts: ['price-asc', 'price-desc', 'name'] })));
    expect(text(sliceFrom(strip, 'category-shop-strip-title', '</span>'))).toBe('4 tiendas venden estos productos');
  });

  it('draws each card as one plain link toggling its shop, the brand, the attributes, the sort and the car kept, the page dropped (AC 5)', async () => {
    const html = await renderPage(CHOSEN, CHOSEN_QUERY, selectedCar());
    const expected = [
      `/categoria/aceite-de-motor?${REST}&tienda=amazon&tienda=autodoc&orden=nombre&coche=${SLUG}`,
      `/categoria/aceite-de-motor?${REST}&orden=nombre&coche=${SLUG}`,
      `/categoria/aceite-de-motor?${REST}&tienda=amazon&tienda=oscaro&orden=nombre&coche=${SLUG}`,
      `/categoria/aceite-de-motor?${REST}&tienda=amazon&tienda=norauto&orden=nombre&coche=${SLUG}`,
    ];
    const cards = tagsOf(stripOf(html), 'category-shop-card');
    expect(cards.every((tag) => tag.startsWith('<a '))).toBe(true);
    expect(cards.map((tag) => attr(tag, 'href'))).toEqual(expected);
    // The Tienda chips are the same links, in the same order, in both renders (AC 22).
    for (const part of [parts(html).sheet, parts(html).column]) {
      expect(hrefsOf(groupHtml(part, 'shop'), 'filter-option')).toEqual(expected);
    }
  });

  it('marks the chosen card as current with the drawn check and a name that says so, and no other card (AC 19)', async () => {
    const strip = stripOf(await renderPage(CHOSEN, CHOSEN_QUERY));
    const chosen = tagsOf(strip, 'category-shop-card').filter((tag) => attr(tag, 'aria-current') === 'true');
    expect(chosen.map((tag) => attr(tag, 'data-shop'))).toEqual(['amazon']);
    expect(tagsOf(strip, 'category-shop-card').map((tag) => attr(tag, 'data-chosen'))).toEqual(['false', 'true', 'false', 'false']);
    // The tile and the check are decorative: two hidden marks on the chosen card, one on the others.
    expect(count(cardOf(strip, 'amazon'), 'aria-hidden="true"')).toBe(2);
    expect(count(cardOf(strip, 'autodoc'), 'aria-hidden="true"')).toBe(1);
    expect(attr(chosen[0], 'aria-label')).toBe('Amazon: 6 productos. Más barata en 1 producto. Seleccionada, pulsa para quitar el filtro');
    expect(attr(tagsOf(strip, 'category-shop-card')[0], 'aria-label')).toBe(
      'Autodoc: 7 productos. Más barata en 6 productos. Pulsa para ver solo sus precios',
    );
  });

  it('draws the bar naming the chosen shops, its link dropping every shop and keeping the rest (AC 25)', async () => {
    const bar = barOf(await renderPage(CHOSEN, CHOSEN_QUERY, selectedCar()));
    expect(text(bar.slice(bar.indexOf('<p'), bar.indexOf('</p>')))).toBe('Solo precios de Amazon');
    const [clear] = tagsOf(bar, 'category-shop-bar-clear');
    expect(clear.startsWith('<a ')).toBe(true);
    expect(attr(clear, 'href')).toBe(`/categoria/aceite-de-motor?${REST}&orden=nombre&coche=${SLUG}`);
    expect(text(sliceFrom(bar, 'category-shop-bar-clear', '</a>'))).toBe('Ver todas las tiendas');
    expect(barOf(await renderPage(oilPage({ shops: STRIP_SHOPS })))).toBe('');
  });

  it('keeps the chosen shops in the pagination, the sort, the brand and attribute links, and drops them in every "Borrar filtros" (AC 6, 7; D11)', async () => {
    const html = await renderPage(CHOSEN, CHOSEN_QUERY);
    const kept = [
      ...hrefsOf(html, 'pagination-prev'),
      ...hrefsOf(html, 'pagination-next'),
      ...hrefsOf(html, 'category-sort-option'),
      ...hrefsOf(groupHtml(parts(html).column, 'brand'), 'filter-option'),
      ...hrefsOf(groupHtml(parts(html).column, 'viscosity'), 'filter-option'),
      ...hrefsOf(html, 'filter-active-remove'),
    ];
    expect(kept.length).toBeGreaterThan(8);
    for (const href of kept) expect(new URL(href, 'http://h.invalid').searchParams.getAll('tienda'), href).toEqual(['amazon']);
    const cleared = [...hrefsOf(html, 'filter-clear-all'), ...hrefsOf(html, 'filter-remove-all')];
    expect(cleared.length).toBeGreaterThan(0);
    for (const href of cleared) expect(href).toBe('/categoria/aceite-de-motor?orden=nombre');
  });

  it('counts a chosen shop on the "Filtros" button, offers "Borrar filtros" and draws no remove chip for it (AC 7)', async () => {
    const html = await renderPage(oilPage({ shops: chosenIn('amazon', 'oscaro') }), { tienda: ['amazon', 'oscaro'] });
    const [button] = tagsOf(html, 'filter-sheet-button');
    expect(attr(button, 'aria-label')).toBe('Filtros, 2 seleccionados');
    expect(text(sliceFrom(html, 'filter-sheet-button', '</button>'))).toBe('Filtros · 2');
    expect(tagsOf(html, 'filter-active')).toHaveLength(0);
    expect(tagsOf(html, 'filter-clear-all')).toHaveLength(2);
  });

  it('draws no strip, no bar and no Tienda group with one shop in the list (AC 12, 43)', async () => {
    const html = await renderPage(oilPage({ shops: [STRIP_SHOPS[0]] }));
    for (const testId of ['category-shop-strip', 'category-shop-bar']) expect(count(html, testId), testId).toBe(0);
    expect(Object.keys(groupsOf(parts(html).column))).not.toContain('shop');
  });

  it('keeps the bar and the Tienda group with the one chosen shop when the list is down to it, and no strip (AC 12, A6)', async () => {
    const html = await renderPage(oilPage({ shops: [{ ...STRIP_SHOPS[0], chosen: true }] }), { tienda: 'autodoc' });
    expect(count(html, 'category-shop-strip')).toBe(0);
    expect(text(barOf(html))).toContain('Solo precios de Autodoc');
    expect(hrefsOf(groupHtml(parts(html).column, 'shop'), 'filter-option')).toEqual(['/categoria/aceite-de-motor']);
  });

  it('draws the panel and its button with the Tienda group alone (AC 24, D-11)', async () => {
    const html = await renderPage(oilPage({ shops: STRIP_SHOPS, attributeFilter: null, brands: [BRAND_CASTROL] }));
    expect(tagsOf(html, 'filter-column')).toHaveLength(1);
    expect(tagsOf(html, 'filter-sheet-button')).toHaveLength(1);
    expect(tagsOf(parts(html).sheet, 'filter-group').map((tag) => attr(tag, 'data-group'))).toEqual(['shop']);
  });

  it('draws the shop no-match card, with the strip, the bar and the panel kept and no count or card (AC 42)', async () => {
    const html = await renderPage(
      oilPage({ state: 'shop-no-match', productCount: 0, pageCount: 0, products: [], shops: chosenIn('norauto') }),
      { tienda: 'norauto' },
    );
    const card = sliceFrom(html, 'category-empty', '</section>');
    expect(text(card.slice(card.indexOf('<h2'), card.indexOf('</h2>')))).toBe('Ninguna tienda tiene estos productos con esos filtros.');
    expect(text(card)).toContain('Prueba con otras tiendas o borra los filtros para ver todos los productos.');
    const [action] = tagsOf(card, 'category-empty-action');
    expect(attr(action, 'href')).toBe('/categoria/aceite-de-motor');
    expect(text(sliceFrom(card, 'category-empty-action', '</a>'))).toBe('Borrar filtros');
    for (const testId of ['category-shop-strip', 'category-shop-bar', 'filter-column', 'filter-sheet']) {
      expect(count(html, `data-testid="${testId}"`), testId).toBe(1);
    }
    for (const testId of ['category-summary', 'category-card', 'category-sort', 'pagination-next']) {
      expect(count(html, `data-testid="${testId}"`), testId).toBe(0);
    }
  });

  it('draws the strip and the bar with links only: no button, form, field or script (AC 1, 20, 47)', async () => {
    const html = await renderPage(CHOSEN, CHOSEN_QUERY);
    for (const part of [stripOf(html), barOf(html)]) {
      expect(part).not.toMatch(/<button\b|<input\b|<select\b|<form\b|<script\b|\son[a-z]+=/);
    }
  });

  it('draws the strip on a group page with a car as on a leaf, the listing groups kept (AC 21, 36, 38)', async () => {
    const group = oilPage({
      slug: 'mantenimiento-del-coche',
      name: 'Mantenimiento del coche',
      ancestors: [],
      attributeFilter: null,
      sorts: ['price-asc', 'price-desc', 'name'],
      fit: { fitsCount: 1, unknownCount: 1, leftOutCount: 0 },
      products: [card('uno', 'fits'), card('dos', 'unknown')],
      shops: chosenIn('autodoc'),
    });
    const html = await renderPage(group, { tienda: 'autodoc' }, selectedCar());
    const strip = stripOf(html);
    expect(text(sliceFrom(strip, 'category-shop-strip-title', '</span>'))).toBe('4 tiendas venden estos productos');
    expect(attr(tagsOf(strip, 'category-shop-card')[1], 'href')).toBe(`/categoria/mantenimiento-del-coche?tienda=amazon&tienda=autodoc&coche=${SLUG}`);
    expect(text(barOf(html))).toContain('Solo precios de Autodoc');
    expect(tagsOf(html, 'listing-group').map((tag) => attr(tag, 'data-group'))).toEqual(['fits', 'unknown']);
  });
});
