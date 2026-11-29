import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import {
  VISIBLE_FILTER_OPTIONS_BAR,
  VISIBLE_FILTER_OPTIONS_COLUMN,
} from '../../src/components/CategoryFilters';
import { filterLeftOutText, filtersView, type FilterTranslator } from '../../src/components/category-filter-copy';
import { NO_ATTRIBUTE_SELECTION, type AttributeSelection } from '../../src/server/catalogue/category-query';
import { buildFilterGroups, type AttributeFacets } from '../../src/server/catalogue/filter-groups';
import { categoryListingPath } from '../../src/server/catalogue/paths';

// S15.5 (04-ux § Copy, AC 46, AC 47, AC 60): the text that is logic. The note's plural and its list of what
// the products lack, and the one view model the bar and the column both render. The translator is the real
// es-ES message file, so a key renamed in either place fails here. The note is nested inside a plural, so
// `icuPlural` of the support module cannot read it: the real translator renders it.

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' }) as unknown as FilterTranslator;
const DATA = messages.Category.filterDataName;

describe('filterLeftOutText: the plural (AC 46)', () => {
  it('says "no aparece" and "no indica" for one product', () => {
    expect(filterLeftOutText(t, ['viscosity'], 1)).toBe(
      `1 producto no aparece porque no indica ${DATA.viscosity}.`,
    );
  });

  it('says "no aparecen" and "no indican" for several', () => {
    expect(filterLeftOutText(t, ['viscosity'], 12)).toBe(
      `12 productos no aparecen porque no indican ${DATA.viscosity}.`,
    );
    expect(filterLeftOutText(t, ['volume'], 2)).toBe(`2 productos no aparecen porque no indican ${DATA.volume}.`);
  });

  it('names each attribute by its own data name', () => {
    expect(filterLeftOutText(t, ['acea'], 3)).toContain(DATA.acea);
    expect(filterLeftOutText(t, ['volume'], 3)).toContain(DATA.volume);
    expect(filterLeftOutText(t, ['viscosity'], 3)).toContain(DATA.viscosity);
  });
});

describe('filterLeftOutText: the list of what is missing (disjunction, in group order)', () => {
  it('joins two with "o"', () => {
    expect(filterLeftOutText(t, ['viscosity', 'volume'], 12)).toBe(
      `12 productos no aparecen porque no indican ${DATA.viscosity} o ${DATA.volume}.`,
    );
  });

  it('joins three with a comma and "o", not "y": a product lacking any one of them is counted', () => {
    const text = filterLeftOutText(t, ['viscosity', 'volume', 'acea'], 5);
    expect(text).toBe(`5 productos no aparecen porque no indican ${DATA.viscosity}, ${DATA.volume} o ${DATA.acea}.`);
    expect(text).not.toMatch(/(?<![\p{L}])y(?![\p{L}])/u);
  });

  it('keeps the order it is given', () => {
    expect(filterLeftOutText(t, ['volume', 'acea'], 2)).toContain(`${DATA.volume} o ${DATA.acea}`);
    expect(filterLeftOutText(t, ['acea', 'volume'], 2)).toContain(`${DATA.acea} o ${DATA.volume}`);
  });

  it('carries the count as the first word and ends with a full stop', () => {
    const text = filterLeftOutText(t, ['viscosity', 'acea'], 7);
    expect(text.startsWith('7 ')).toBe(true);
    expect(text.endsWith('.')).toBe(true);
  });
});

// The view model: built from a real filter so the options, selections and counts are the ones the page gets.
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
const select = (over: Partial<AttributeSelection>): AttributeSelection => ({ ...NO_ATTRIBUTE_SELECTION, ...over });
const href = (selection: AttributeSelection) => categoryListingPath('aceite-de-motor', { attributes: selection });
const view = (selection: AttributeSelection, facets: AttributeFacets = FACETS) =>
  filtersView(t, buildFilterGroups(facets, selection), {
    href,
    removeAllHref: href(NO_ATTRIBUTE_SELECTION),
    formatCount: (count) => String(count),
  });

describe('filtersView with no selection', () => {
  const none = view(NO_ATTRIBUTE_SELECTION);

  it('has the heading, no count chip, no strip and no "Quitar todos"', () => {
    expect(none.heading).toBe(messages.Category.filtersLabel);
    expect(none.selectedText).toBeNull();
    expect(none.active).toBeNull();
    expect(none.removeAll).toBeNull();
  });

  it('has one group per drawn group, in group order, with the visible label of the message file', () => {
    expect(none.groups.map((group) => group.key)).toEqual(['viscosity', 'volume', 'acea']);
    expect(none.groups.map((group) => group.label)).toEqual([
      messages.Category.filterGroup.viscosity,
      messages.Category.filterGroup.volume,
      messages.Category.filterGroup.acea,
    ]);
  });

  it('selects the "all" chip of every group, with its own label and the group-cleared link and no count', () => {
    for (const group of none.groups) {
      expect(group.all.selected).toBe(true);
      expect(group.all.label).toBe(messages.Category.filterAll[group.key as 'viscosity' | 'volume' | 'acea']);
      expect(group.all.href).toBe('/categoria/aceite-de-motor');
    }
  });

  it('gives each option its written value, formatted count and a link that sets it (AC 19)', () => {
    const viscosity = none.groups[0];
    expect(viscosity.options.map((option) => [option.label, option.count, option.selected])).toEqual([
      ['5W-30', '3', false],
      ['10W-40', '1', false],
    ]);
    expect(viscosity.options.map((option) => option.href)).toEqual([
      '/categoria/aceite-de-motor?viscosidad=5w-30',
      '/categoria/aceite-de-motor?viscosidad=10w-40',
    ]);
    expect(none.groups[1].options.map((option) => option.label)).toEqual(['4 l', '4,5 l']);
  });

  it('names an option by its value first, then its group in lower case and its count (AC 60)', () => {
    const [first] = none.groups[0].options;
    expect(first.ariaLabel).toBe('5W-30, viscosidad SAE: 3 productos');
    expect(first.ariaLabel.startsWith(first.label)).toBe(true);
    // One product is singular.
    expect(none.groups[0].options[1].ariaLabel).toBe('10W-40, viscosidad SAE: 1 producto');
    expect(none.groups[2].options[0].ariaLabel).toBe('A3/B4, norma ACEA: 1 producto');
  });

  it('formats the visible count with the formatter the page gives, and the name with the plural', () => {
    const marked = filtersView(t, buildFilterGroups(FACETS, NO_ATTRIBUTE_SELECTION), {
      href,
      removeAllHref: href(NO_ATTRIBUTE_SELECTION),
      formatCount: (count) => `~${count}`,
    });
    expect(marked.groups[0].options[0].count).toBe('~3');
    expect(marked.groups[0].options[0].ariaLabel).toBe('5W-30, viscosidad SAE: 3 productos');
  });
});

describe('filtersView with a selection', () => {
  it('shows the count chip text: one, then several', () => {
    expect(view(select({ viscosity: '5W-30' })).selectedText).toBe('1 seleccionado');
    expect(view(select({ viscosity: '5W-30', volumeMl: 4000 })).selectedText).toBe('2 seleccionados');
    expect(view(select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' })).selectedText).toBe('3 seleccionados');
  });

  it('marks the selected option, names it as selected, and links it to the group cleared (AC 20, AC 60)', () => {
    const selection = select({ viscosity: '5W-30', volumeMl: 4000 });
    const built = view(selection);
    const selected = built.groups[0].options.find((option) => option.selected);
    expect(selected?.label).toBe('5W-30');
    expect(selected?.href).toBe('/categoria/aceite-de-motor?volumen=4000');
    expect(selected?.ariaLabel).toBe('5W-30, viscosidad SAE: 3 productos. Seleccionado, pulsa para quitar el filtro');
    expect(selected?.ariaLabel.startsWith(selected?.label ?? '?')).toBe(true);
    // The "all" chip is no longer the current choice of the group that holds a selection.
    expect(built.groups[0].all.selected).toBe(false);
    expect(built.groups[2].all.selected).toBe(true);
  });

  it('keeps the other selections in an unselected option link', () => {
    const built = view(select({ viscosity: '5W-30' }));
    const other = built.groups[1].options.find((option) => option.label === '4,5 l');
    expect(other?.href).toBe('/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4500');
  });

  it('draws the strip: one remove chip per selection in group order, each linking to its group cleared (AC 26)', () => {
    const built = view(select({ acea: 'C3', viscosity: '5W-30' }));
    expect(built.active?.label).toBe(messages.Category.filterActiveLabel);
    expect(built.active?.chips.map((chip) => [chip.key, chip.label])).toEqual([
      ['viscosity', '5W-30'],
      ['acea', 'C3'],
    ]);
    expect(built.active?.chips.map((chip) => chip.href)).toEqual([
      '/categoria/aceite-de-motor?acea=c3',
      '/categoria/aceite-de-motor?viscosidad=5w-30',
    ]);
    expect(built.active?.chips[0].ariaLabel).toBe('Quitar filtro: viscosidad SAE 5W-30');
    expect(built.active?.chips[1].ariaLabel).toBe('Quitar filtro: norma ACEA C3');
    // The visible text of a remove chip is its value, and its name contains it.
    for (const chip of built.active?.chips ?? []) expect(chip.ariaLabel).toContain(chip.label);
  });

  it('offers "Quitar todos" only from two selections, leading to no attribute selection', () => {
    expect(view(select({ viscosity: '5W-30' })).removeAll).toBeNull();
    const two = view(select({ viscosity: '5W-30', volumeMl: 4000 }));
    expect(two.removeAll).toEqual({
      href: '/categoria/aceite-de-motor',
      label: messages.Category.filterRemoveAll,
      ariaLabel: messages.Category.filterRemoveAllLabel,
    });
    expect(view(select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' })).removeAll).not.toBeNull();
  });

  it('keeps a selected value that no listed product holds as a removable chip (A-4, AC 26)', () => {
    const built = view(select({ viscosity: '15W-40' }));
    expect(built.active?.chips.map((chip) => chip.label)).toEqual(['15W-40']);
    expect(built.groups[0].options.find((option) => option.selected)?.count).toBe('0');
  });
});

describe('filtersView: the overflow labels', () => {
  const many = (count: number): AttributeFacets => ({
    ...FACETS,
    viscosity: Array.from({ length: count }, (_, index) => ({
      value: ['0W-16', '0W-20', '0W-30', '0W-40', '5W-20', '5W-30', '5W-40', '5W-50', '10W-30', '10W-40', '10W-50', '15W-40'][index],
      count: 1,
    })),
  });

  it('counts the options behind the control in each render, the bar after 8 and the column after 6', () => {
    expect(VISIBLE_FILTER_OPTIONS_BAR).toBe(8);
    expect(VISIBLE_FILTER_OPTIONS_COLUMN).toBe(6);
    const [group] = view(NO_ATTRIBUTE_SELECTION, many(12)).groups;
    expect(group.options).toHaveLength(12);
    expect(group.moreLabels.bar).toBe('Más viscosidades (4)');
    expect(group.moreLabels.column).toBe('Más viscosidades (6)');
  });

  it('never counts below zero when every option fits', () => {
    const [group] = view(NO_ATTRIBUTE_SELECTION, many(5)).groups;
    expect(group.moreLabels.bar).toBe('Más viscosidades (0)');
    expect(group.moreLabels.column).toBe('Más viscosidades (0)');
  });

  it('names each group by its own noun', () => {
    const built = view(NO_ATTRIBUTE_SELECTION, {
      viscosity: many(12).viscosity,
      volume: Array.from({ length: 10 }, (_, index) => ({ value: 1000 * (index + 1), count: 1 })),
      acea: Array.from({ length: 10 }, (_, index) => ({ value: ['A1/B1', 'A3/B3', 'A3/B4', 'A5/B5', 'A7/B7', 'C1', 'C2', 'C3', 'C4', 'C5'][index], count: 1 })),
      leftOutCount: 0,
    });
    expect(built.groups[1].moreLabels.bar).toBe('Más volúmenes (2)');
    expect(built.groups[2].moreLabels.bar).toBe('Más normas (2)');
  });

  // D-6: the count is what is behind the control by the one-item rule, so it is never 1.
  it.each([
    ['bar', VISIBLE_FILTER_OPTIONS_BAR],
    ['column', VISIBLE_FILTER_OPTIONS_COLUMN],
  ] as const)('counts 0, 0 and 2 for as many options as fit in the %s, one more and two more (D-6)', (variant, visible) => {
    const label = (n: number) => view(NO_ATTRIBUTE_SELECTION, many(n)).groups[0].moreLabels[variant];
    expect(label(visible)).toBe('Más viscosidades (0)');
    expect(label(visible + 1)).toBe('Más viscosidades (0)');
    expect(label(visible + 2)).toBe('Más viscosidades (2)');
  });

  it('never reads "(1)" in either render, whatever the number of options', () => {
    for (let n = 2; n <= 12; n += 1) {
      const group = view(NO_ATTRIBUTE_SELECTION, many(n)).groups.find((built) => built.key === 'viscosity');
      expect(group, `viscosity group of ${n}`).toBeDefined();
      expect(group?.moreLabels.bar, `bar ${n}`).not.toContain('(1)');
      expect(group?.moreLabels.column, `column ${n}`).not.toContain('(1)');
    }
  });
});

// D-1 (2026-11-29): the view model carries the line only for a group with no option and no selection.
describe('filtersView: the group with no option (D-1)', () => {
  const EMPTY_ACEA: AttributeFacets = {
    ...FACETS,
    acea: [
      { value: 'A3/B4', count: 0 },
      { value: 'C3', count: 0 },
    ],
  };

  it('is null in every group while each has options', () => {
    expect(view(NO_ATTRIBUTE_SELECTION).groups.map((group) => group.noOptions)).toEqual([null, null, null]);
    expect(view(select({ viscosity: '5W-30', acea: 'C3' })).groups.map((group) => group.noOptions)).toEqual([null, null, null]);
  });

  it('is the message of the file for a group left with no option and no selection, and only for that group', () => {
    const built = view(select({ viscosity: '5W-30' }), EMPTY_ACEA);
    expect(built.groups.map((group) => [group.key, group.noOptions])).toEqual([
      ['viscosity', null],
      ['volume', null],
      ['acea', messages.Category.filterNoOptions],
    ]);
    expect(built.groups[2].options).toEqual([]);
  });

  it('is null for a group that holds a selection, even at count 0 (AC 34)', () => {
    const acea = view(select({ acea: 'C3' }), EMPTY_ACEA).groups[2];
    expect(acea.options.map((option) => [option.label, option.count, option.selected])).toEqual([['C3', '0', true]]);
    expect(acea.noOptions).toBeNull();
  });

  it('needs both halves: no option, and no selection held', () => {
    const filter = buildFilterGroups(EMPTY_ACEA, NO_ATTRIBUTE_SELECTION);
    const empty = filter.groups.find((group) => group.key === 'acea');
    const held = buildFilterGroups(EMPTY_ACEA, select({ acea: 'C3' })).groups.find((group) => group.key === 'acea');
    if (empty === undefined || held === undefined) throw new Error('acea group not drawn');
    expect(empty.options).toEqual([]);
    expect(empty.selected).toBeNull();
    // A group with no option but a selection held is a state the builder never makes; the guard still reads it.
    const forged = {
      ...filter,
      groups: filter.groups.map((group) => (group.key === 'acea' ? { ...empty, selected: held.selected } : group)),
    };
    const built = filtersView(t, forged, {
      href,
      removeAllHref: href(NO_ATTRIBUTE_SELECTION),
      formatCount: (count) => String(count),
    });
    expect(built.groups[2].noOptions).toBeNull();
  });

  it('keeps the group, its label and its overflow label, so the group is still drawn in its place (AC 35)', () => {
    const acea = view(select({ viscosity: '5W-30' }), EMPTY_ACEA).groups[2];
    expect(acea.label).toBe(messages.Category.filterGroup.acea);
    expect(acea.moreLabels.bar).toBe('Más normas (0)');
  });
});
