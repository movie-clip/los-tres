import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import {
  VISIBLE_BRAND_OPTIONS,
  VISIBLE_FILTER_OPTIONS_COLUMN,
  VISIBLE_FILTER_OPTIONS_SHEET,
  type CategoryFiltersView,
  type FilterPriceGroupView,
} from '../../src/components/CategoryFilters';
import { filterLeftOutText, filtersView, type FilterTranslator } from '../../src/components/category-filter-copy';
import { filterEmptyCard } from '../../src/components/filter-empty-copy';
import type { CategoryBrand } from '../../src/server/catalogue/category-page';
import { NO_ATTRIBUTE_SELECTION, type AttributeSelection } from '../../src/server/catalogue/category-query';
import { buildFilterGroups, type AttributeFacets } from '../../src/server/catalogue/filter-groups';
import { categoryFormFields, categoryListingPath } from '../../src/server/catalogue/paths';
import { parsePriceQuery } from '../../src/server/catalogue/price-range';
import type { CategoryShop } from '../../src/server/catalogue/shop-strip';

// S15.5 and S17.1 (03-ux § Copy, AC 1 to 3, 6, 13 to 17, 20, 23 to 26, 28, 39, 46): the text that is logic. The
// note's plural and its list of what the products lack, and the one view model the sheet, the column and the strip
// all render: the brand group first, then the attribute groups (S19.5: the sheet's button, "Borrar filtros"). The translator is the real es-ES message file, so a
// key renamed in either place fails here. The note is nested inside a plural, so `icuPlural` of the support module
// cannot read it: the real translator renders it.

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
const OIL = 'aceite-de-motor';
const brand = (slug: string, label: string, productCount: number): CategoryBrand => ({ slug, label, productCount });
const CASTROL = brand('castrol', 'Castrol', 3);
const MOBIL = brand('mobil', 'Mobil', 2);

const select = (over: Partial<AttributeSelection>): AttributeSelection => ({ ...NO_ATTRIBUTE_SELECTION, ...over });

type World = {
  brands?: readonly CategoryBrand[];
  selectedBrand?: CategoryBrand | null;
  selection?: AttributeSelection;
  /** null: a category with no attribute filter (the page passes `attributeFilter: null`). */
  facets?: AttributeFacets | null;
  /** S19.12: the loader's shops; omitted, the view is built without the shop filter, as before. */
  shops?: readonly CategoryShop[];
  /** S17.7: what the address holds and the category's lowest and highest price; omitted, the view has no price input. */
  price?: { desde?: string; hasta?: string; bounds?: { minCents: number; maxCents: number } | null };
};

/** The price input as the page builds it: the parsed keys, the range they give, and the links without it. */
function priceInput(
  { desde, hasta, bounds = { minCents: 650, maxCents: 5490 } }: NonNullable<World['price']>,
  state: Parameters<typeof categoryListingPath>[1],
) {
  const query = parsePriceQuery(desde, hasta);
  return {
    query,
    range: query.range,
    bounds,
    action: `/categoria/${OIL}`,
    hidden: categoryFormFields(state, 'un-coche'),
    removeHref: categoryListingPath(OIL, state),
  };
}

/** The view of a world as the page builds it: links through the real listing builder, the way page.tsx does. */
function view(world: World = {}): CategoryFiltersView | null {
  const { brands = [CASTROL, MOBIL], selectedBrand = null, selection = NO_ATTRIBUTE_SELECTION, facets = FACETS, shops, price } = world;
  const selectedSlug = selectedBrand?.slug ?? null;
  return filtersView(
    t,
    {
      brands,
      selectedBrand,
      attributes: facets === null ? null : buildFilterGroups(facets, selection),
      ...(shops === undefined
        ? {}
        : {
            shops: {
              list: shops,
              href: (slugs: readonly string[]) =>
                categoryListingPath(OIL, { brand: selectedSlug, sort: 'name', attributes: selection, shops: slugs }),
            },
          }),
      ...(price === undefined ? {} : { price: priceInput(price, { brand: selectedSlug, attributes: selection }) }),
    },
    {
      brandHref: (slug) => categoryListingPath(OIL, { brand: slug, attributes: selection }),
      attributeHref: (next) => categoryListingPath(OIL, { brand: selectedSlug, attributes: next }),
      removeAllHref: categoryListingPath(OIL, {}),
    },
  );
}

/** A view the case expects to be drawn. */
function drawn(world: World = {}): CategoryFiltersView {
  const built = view(world);
  if (built === null) throw new Error('the panel was not drawn');
  return built;
}

const groupOf = (built: CategoryFiltersView, key: string) => {
  const found = built.groups.find((group) => group.key === key);
  if (found === undefined || found.kind === 'price') throw new Error(`no ${key} group of chips`);
  return found;
};

const priceGroupOf = (built: CategoryFiltersView): FilterPriceGroupView => {
  const found = built.groups.find((group) => group.kind === 'price');
  if (found?.kind !== 'price') throw new Error('no price group');
  return found;
};

/** Each group's "Sin opciones" line; a group that holds no chips is a case fault. */
const noOptionsOf = (built: CategoryFiltersView) => built.groups.map((group) => groupOf(built, group.key).noOptions);

describe('filtersView with no selection', () => {
  const none = drawn();

  it('has the heading, the plain "Filtros" button, "Cerrar", no strip and no "Borrar filtros" (S19.5 AC 20, 37)', () => {
    expect(none.heading).toBe(messages.Category.filtersLabel);
    expect(none.button).toEqual({ text: 'Filtros', label: null });
    expect(none.close).toBe('Cerrar');
    expect(none.active).toBeNull();
    expect(none.removeAll).toBeNull();
    expect(none.clearAll).toBeNull();
  });

  it('puts the brand group first, then the attribute groups in group order (AC 1, D-10)', () => {
    expect(none.groups.map((group) => group.key)).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    expect(none.groups.map((group) => group.label)).toEqual([
      messages.Category.brandGroupLabel,
      messages.Category.filterGroup.viscosity,
      messages.Category.filterGroup.volume,
      messages.Category.filterGroup.acea,
    ]);
  });

  it('has no "all" option in any group, whatever the group (AC 14, D-6)', () => {
    for (const { key } of none.groups) {
      const group = groupOf(none, key);
      expect(group, group.key).not.toHaveProperty('all');
      expect(group.options.some((option) => option.selected), group.key).toBe(false);
    }
    // No "Todas las marcas" and no "Cualquier ...": the strings are gone from the file as well.
    expect(messages.Category).not.toHaveProperty('brandAll');
    expect(messages.Category).not.toHaveProperty('filterAll');
  });

  it('gives each option its written value, formatted count and a link that sets it (AC 16)', () => {
    const viscosity = groupOf(none, 'viscosity');
    expect(viscosity.options.map((option) => [option.label, option.count, option.selected])).toEqual([
      ['5W-30', '3', false],
      ['10W-40', '1', false],
    ]);
    expect(viscosity.options.map((option) => option.href)).toEqual([
      '/categoria/aceite-de-motor?viscosidad=5w-30',
      '/categoria/aceite-de-motor?viscosidad=10w-40',
    ]);
    expect(groupOf(none, 'volume').options.map((option) => option.label)).toEqual(['4\u00a0L', '4,5\u00a0L']);
  });

  it('names an option by its value first, then its group in lower case and its count (AC 13, AC 60)', () => {
    const [first, second] = groupOf(none, 'viscosity').options;
    expect(first.ariaLabel).toBe('5W-30, viscosidad SAE: 3 productos');
    expect(first.ariaLabel.startsWith(first.label)).toBe(true);
    // One product is singular.
    expect(second.ariaLabel).toBe('10W-40, viscosidad SAE: 1 producto');
    expect(groupOf(none, 'acea').options[0].ariaLabel).toBe('A3/B4, norma ACEA: 1 producto');
  });

  it('groups the visible count and the one in the name from four digits, the shared formatter (S19.5 AC 34)', () => {
    const large = drawn({ brands: [brand('castrol', 'Castrol', 1291), MOBIL], facets: { ...FACETS, viscosity: [{ value: '5W-30', count: 12345 }, { value: '10W-40', count: 1 }] } });
    expect(groupOf(large, 'viscosity').options[0].count).toBe('12.345');
    expect(groupOf(large, 'viscosity').options[0].ariaLabel).toBe('5W-30, viscosidad SAE: 12.345 productos');
    expect(groupOf(large, 'brand').options.map((option) => option.count)).toEqual(['1.291', '2']);
    expect(groupOf(large, 'brand').options[0].ariaLabel).toBe('Castrol: 1.291 productos');
  });
});

describe('filtersView: the brand group (AC 1, 2, 13, 15, 16)', () => {
  it('is one group with the key brand, the label Marca and one option per brand in the loader order', () => {
    const group = groupOf(drawn(), 'brand');
    expect(group.label).toBe('Marca');
    expect(group.options.map((option) => [option.key, option.label, option.count, option.selected])).toEqual([
      ['castrol', 'Castrol', '3', false],
      ['mobil', 'Mobil', '2', false],
    ]);
    expect(group.noOptions).toBeNull();
  });

  it('names a brand option by its name first, then its count, and says so when it is selected (AC 13)', () => {
    const unselected = groupOf(drawn(), 'brand').options;
    expect(unselected[0].ariaLabel).toBe('Castrol: 3 productos');
    expect(unselected[0].ariaLabel.startsWith(unselected[0].label)).toBe(true);
    const selected = groupOf(drawn({ selectedBrand: CASTROL }), 'brand').options[0];
    expect(selected.selected).toBe(true);
    expect(selected.ariaLabel).toBe('Castrol: 3 productos. Seleccionada, pulsa para quitar el filtro');
    expect(selected.ariaLabel.startsWith(selected.label)).toBe(true);
    // One product is singular.
    expect(groupOf(drawn({ brands: [brand('x', 'Equis', 1), MOBIL] }), 'brand').options[0].ariaLabel).toBe('Equis: 1 producto');
  });

  it('links an unselected brand to the listing with that brand and the selections kept (AC 16)', () => {
    const built = drawn({ selection: select({ viscosity: '5W-30' }) });
    expect(groupOf(built, 'brand').options.map((option) => option.href)).toEqual([
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30',
      '/categoria/aceite-de-motor?marca=mobil&viscosidad=5w-30',
    ]);
  });

  it('replaces the brand: the other brand carries its own slug, never the selected one (AC 16)', () => {
    const built = drawn({ selectedBrand: CASTROL });
    const [selected, other] = groupOf(built, 'brand').options;
    expect(other.href).toBe('/categoria/aceite-de-motor?marca=mobil');
    expect(selected.href).not.toContain('marca=mobil');
  });

  it('links the selected brand to the listing without a brand and the attributes kept (AC 15)', () => {
    const built = drawn({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30', volumeMl: 4000 }) });
    const selected = groupOf(built, 'brand').options.find((option) => option.selected);
    expect(selected?.href).toBe('/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4000');
  });

  it('keeps the brand in an attribute option link (AC 16)', () => {
    const built = drawn({ selectedBrand: CASTROL });
    expect(groupOf(built, 'viscosity').options.map((option) => option.href)).toEqual([
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30',
      '/categoria/aceite-de-motor?marca=castrol&viscosidad=10w-40',
    ]);
  });

  it('has no selected option and no strip chip for a brand when none is selected', () => {
    const built = drawn();
    expect(groupOf(built, 'brand').options.filter((option) => option.selected)).toEqual([]);
    expect(built.active).toBeNull();
  });
});

describe('filtersView: when the panel draws (AC 2, 3, 28, 51; D-4, A-1)', () => {
  it('is null for one brand, no attribute group and no selection: no panel, no strip, no wrapper (AC 3)', () => {
    expect(view({ brands: [CASTROL], facets: null })).toBeNull();
  });

  it('is null for no brand at all and no attribute group', () => {
    expect(view({ brands: [], facets: null })).toBeNull();
  });

  it('is null when the only second brand holds no product: a zero-count brand is not a choice (AC 2)', () => {
    expect(view({ brands: [CASTROL, brand('shell', 'Shell', 0)], facets: null })).toBeNull();
  });

  it('draws the attribute groups alone for one brand, with no brand group (AC 2)', () => {
    const built = drawn({ brands: [CASTROL] });
    expect(built.groups.map((group) => group.key)).toEqual(['viscosity', 'volume', 'acea']);
  });

  it('draws the brand group alone for two brands and no attribute group, the shape of the four other categories (AC 45)', () => {
    const built = drawn({ facets: null });
    expect(built.groups.map((group) => group.key)).toEqual(['brand']);
    expect(built.button.label).toBeNull();
    expect(built.active).toBeNull();
  });

  it('draws the brand group for one brand when it is the selected one, so it can be removed (A-1, AC 28)', () => {
    const built = drawn({ brands: [CASTROL], selectedBrand: CASTROL, facets: null });
    expect(built.groups.map((group) => group.key)).toEqual(['brand']);
    expect(groupOf(built, 'brand').options.map((option) => [option.label, option.selected])).toEqual([['Castrol', true]]);
    expect(built.button).toEqual({ text: 'Filtros · 1', label: 'Filtros, 1 seleccionado' });
    expect(built.active?.chips.map((chip) => chip.key)).toEqual(['brand']);
    expect(built.removeAll).toBeNull();
    expect(built.clearAll).not.toBeNull();
  });

  it('keeps the brand group first beside the attribute groups for one selected brand with an attribute selection', () => {
    const built = drawn({ brands: [CASTROL], selectedBrand: CASTROL, selection: select({ viscosity: '5W-30' }) });
    expect(built.groups.map((group) => group.key)).toEqual(['brand', 'viscosity', 'volume', 'acea']);
  });
});

describe('filtersView: a brand at zero and a brand that is not there (D-18, D-19)', () => {
  const SHELL_AT_ZERO = brand('shell', 'Shell', 0);

  it('drops a brand at count 0 that is not selected (AC 40)', () => {
    const labels = groupOf(drawn({ brands: [CASTROL, MOBIL, SHELL_AT_ZERO] }), 'brand').options.map((option) => option.label);
    expect(labels).toEqual(['Castrol', 'Mobil']);
  });

  it('keeps the selected brand at count 0, selected, with its count shown and its link removing it (D-19)', () => {
    const built = drawn({ brands: [CASTROL, MOBIL, SHELL_AT_ZERO], selectedBrand: SHELL_AT_ZERO });
    const options = groupOf(built, 'brand').options;
    expect(options.map((option) => [option.label, option.count, option.selected])).toEqual([
      ['Castrol', '3', false],
      ['Mobil', '2', false],
      ['Shell', '0', true],
    ]);
    expect(options[2].href).toBe('/categoria/aceite-de-motor');
    expect(options[2].ariaLabel).toBe('Shell: 0 productos. Seleccionada, pulsa para quitar el filtro');
    expect(built.button.text).toBe('Filtros · 1');
    expect(built.active?.chips.map((chip) => chip.label)).toEqual(['Shell']);
  });

  it('keeps the selected brand at count 0 as the only option, and the group with it (D-19, AC 28)', () => {
    const built = drawn({ brands: [SHELL_AT_ZERO], selectedBrand: SHELL_AT_ZERO, facets: null });
    expect(groupOf(built, 'brand').options.map((option) => [option.label, option.count, option.selected])).toEqual([
      ['Shell', '0', true],
    ]);
  });

  it('counts no selection for a brand the loader did not find: no chip, no count, nothing selected (D-18)', () => {
    // The loader answers selectedBrand null for a `marca` that names no brand; the panel reads only that.
    const built = drawn({ selectedBrand: null });
    expect(built.button).toEqual({ text: 'Filtros', label: null });
    expect(built.active).toBeNull();
    expect(built.removeAll).toBeNull();
    expect(built.clearAll).toBeNull();
    expect(groupOf(built, 'brand').options.some((option) => option.selected)).toBe(false);
  });

  it('counts only the attribute selection when the brand is unknown (D-18)', () => {
    const built = drawn({ selectedBrand: null, selection: select({ viscosity: '5W-30' }) });
    expect(built.button).toEqual({ text: 'Filtros · 1', label: 'Filtros, 1 seleccionado' });
    expect(built.active?.chips.map((chip) => chip.key)).toEqual(['viscosity']);
    expect(built.removeAll).toBeNull();
  });
});

describe('filtersView with a selection', () => {
  it('counts the selections on the "Filtros" button and in its name, the brand counted (S19.5 AC 37)', () => {
    const button = (world: World) => drawn(world).button;
    expect(button({ selection: select({ viscosity: '5W-30' }) })).toEqual({ text: 'Filtros · 1', label: 'Filtros, 1 seleccionado' });
    expect(button({ selection: select({ viscosity: '5W-30', volumeMl: 4000 }) })).toEqual({
      text: 'Filtros · 2',
      label: 'Filtros, 2 seleccionados',
    });
    expect(button({ selection: select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }) }).text).toBe('Filtros · 3');
    expect(button({ selectedBrand: CASTROL })).toEqual({ text: 'Filtros · 1', label: 'Filtros, 1 seleccionado' });
    expect(button({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30' }) }).label).toBe('Filtros, 2 seleccionados');
    expect(button({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }) })).toEqual({
      text: 'Filtros · 4',
      label: 'Filtros, 4 seleccionados',
    });
    // The name begins with the visible word.
    const label = button({ selectedBrand: CASTROL }).label ?? '?';
    expect(label.startsWith(messages.Category.filtersLabel)).toBe(true);
  });

  it('marks the selected option, names it as selected, and links it to the group cleared (AC 15, AC 60)', () => {
    const selection = select({ viscosity: '5W-30', volumeMl: 4000 });
    const built = drawn({ selection });
    const selected = groupOf(built, 'viscosity').options.find((option) => option.selected);
    expect(selected?.label).toBe('5W-30');
    expect(selected?.href).toBe('/categoria/aceite-de-motor?volumen=4000');
    expect(selected?.ariaLabel).toBe('5W-30, viscosidad SAE: 3 productos. Seleccionado, pulsa para quitar el filtro');
    expect(selected?.ariaLabel.startsWith(selected?.label ?? '?')).toBe(true);
    // A group with no selection has no selected option: there is no "all" chip to be current.
    expect(groupOf(built, 'acea').options.some((option) => option.selected)).toBe(false);
  });

  it('keeps the other selections in an unselected option link (AC 16)', () => {
    const built = drawn({ selection: select({ viscosity: '5W-30' }) });
    const other = groupOf(built, 'volume').options.find((option) => option.label === '4,5\u00a0L');
    expect(other?.href).toBe('/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4500');
  });

  it('keeps a selected value that no listed product holds as a removable option and chip (A-4, AC 26)', () => {
    const built = drawn({ selection: select({ viscosity: '15W-40' }) });
    expect(built.active?.chips.map((chip) => chip.label)).toEqual(['15W-40']);
    expect(groupOf(built, 'viscosity').options.find((option) => option.selected)?.count).toBe('0');
  });
});

describe('filtersView: the strip (AC 20, 23, 26)', () => {
  it('has the label of the message file', () => {
    expect(drawn({ selection: select({ acea: 'C3' }) }).active?.label).toBe(messages.Category.filterActiveLabel);
  });

  it('has one remove chip per selection in group order, each linking to its group cleared', () => {
    const built = drawn({ selection: select({ acea: 'C3', viscosity: '5W-30' }) });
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

  it('puts the brand chip first, then viscosity, volume and ACEA, whatever the order the selection is written in', () => {
    const built = drawn({
      selectedBrand: CASTROL,
      selection: select({ acea: 'C3', volumeMl: 4000, viscosity: '5W-30' }),
    });
    expect(built.active?.chips.map((chip) => chip.key)).toEqual(['brand', 'viscosity', 'volume', 'acea']);
    expect(built.active?.chips.map((chip) => chip.label)).toEqual(['Castrol', '5W-30', '4\u00a0L', 'C3']);
  });

  it('names the brand chip by the group "marca" and the brand ("Quitar filtro: marca Castrol", AC 23)', () => {
    const [chip] = drawn({ selectedBrand: CASTROL }).active?.chips ?? [];
    expect(chip.ariaLabel).toBe('Quitar filtro: marca Castrol');
    expect(chip.ariaLabel).toContain(messages.Category.brandGroupName);
    expect(chip.ariaLabel).toContain(chip.label);
  });

  it('links each chip to the listing without that selection only, the others kept (AC 23)', () => {
    const built = drawn({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30', volumeMl: 4000 }) });
    expect(built.active?.chips.map((chip) => [chip.key, chip.href])).toEqual([
      ['brand', '/categoria/aceite-de-motor?viscosidad=5w-30&volumen=4000'],
      ['viscosity', '/categoria/aceite-de-motor?marca=castrol&volumen=4000'],
      ['volume', '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30'],
    ]);
  });

  it('draws no chip for a group with no selection and none at all with no selection (AC 22)', () => {
    expect(drawn().active).toBeNull();
    expect(drawn({ selection: select({ volumeMl: 4000 }) }).active?.chips.map((chip) => chip.key)).toEqual(['volume']);
  });
});

describe('filtersView: the strip\'s "Borrar filtros" from two selections only (AC 24, 25; D-3; S19.5 AC 21)', () => {
  const removeAllOf = (world: World) => drawn(world).removeAll;

  it('is absent with no selection and with exactly one, whichever group it is in', () => {
    expect(removeAllOf({})).toBeNull();
    expect(removeAllOf({ selectedBrand: CASTROL })).toBeNull();
    expect(removeAllOf({ selection: select({ viscosity: '5W-30' }) })).toBeNull();
    expect(removeAllOf({ selection: select({ volumeMl: 4000 }) })).toBeNull();
    expect(removeAllOf({ selection: select({ acea: 'C3' }) })).toBeNull();
  });

  it('is present from two selections: brand and one attribute, or two attributes', () => {
    expect(removeAllOf({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30' }) })).not.toBeNull();
    expect(removeAllOf({ selection: select({ viscosity: '5W-30', volumeMl: 4000 }) })).not.toBeNull();
  });

  it('is present with three and with four selections', () => {
    expect(removeAllOf({ selection: select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }) })).not.toBeNull();
    expect(
      removeAllOf({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }) }),
    ).not.toBeNull();
  });

  it('counts a brand the loader did not find as no selection: one attribute and an unknown brand has none (D-18)', () => {
    expect(removeAllOf({ selectedBrand: null, selection: select({ viscosity: '5W-30' }) })).toBeNull();
  });

  it('carries the label "Borrar filtros" and the href the page gives, with no brand and no attribute, and no separate name', () => {
    expect(removeAllOf({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30' }) })).toEqual({
      href: '/categoria/aceite-de-motor',
      label: 'Borrar filtros',
    });
  });
});

// S19.5 AC 20: "Borrar filtros" at the end of the column head and under the sheet head, from one selection.
describe('filtersView: "Borrar filtros" of the column and the sheet from one selection (S19.5 AC 20)', () => {
  const clearAllOf = (world: World) => drawn(world).clearAll;

  it('is absent with no selection, and with a brand the loader did not find (D-18)', () => {
    expect(clearAllOf({})).toBeNull();
    expect(clearAllOf({ selectedBrand: null })).toBeNull();
  });

  it('is present from one selection, whichever group holds it, and with several', () => {
    for (const world of [
      { selectedBrand: CASTROL },
      { selection: select({ viscosity: '5W-30' }) },
      { selection: select({ volumeMl: 4000 }) },
      { selection: select({ acea: 'C3' }) },
      { selectedBrand: CASTROL, selection: select({ viscosity: '5W-30', volumeMl: 4000, acea: 'C3' }) },
    ]) {
      expect(clearAllOf(world)).toEqual({ href: '/categoria/aceite-de-motor', label: 'Borrar filtros' });
    }
  });

  it('is the strip\'s link and words, where the strip draws one', () => {
    const built = drawn({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30' }) });
    expect(built.clearAll).toEqual(built.removeAll);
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

  it('counts the options behind the control in each render, the sheet after 8 and the column after 6', () => {
    expect(VISIBLE_FILTER_OPTIONS_SHEET).toBe(8);
    expect(VISIBLE_FILTER_OPTIONS_COLUMN).toBe(6);
    const group = groupOf(drawn({ facets: many(12) }), 'viscosity');
    expect(group.options).toHaveLength(12);
    expect(group.visible).toEqual({ sheet: 8, column: 6 });
    expect(group.moreLabels.sheet).toBe('Más viscosidades (4)');
    expect(group.moreLabels.column).toBe('Más viscosidades (6)');
  });

  it('never counts below zero when every option fits', () => {
    const group = groupOf(drawn({ facets: many(5) }), 'viscosity');
    expect(group.moreLabels.sheet).toBe('Más viscosidades (0)');
    expect(group.moreLabels.column).toBe('Más viscosidades (0)');
  });

  it('names each group by its own noun', () => {
    const built = drawn({
      facets: {
        viscosity: many(12).viscosity,
        volume: Array.from({ length: 10 }, (_, index) => ({ value: 1000 * (index + 1), count: 1 })),
        acea: Array.from({ length: 10 }, (_, index) => ({ value: ['A1/B1', 'A3/B3', 'A3/B4', 'A5/B5', 'A7/B7', 'C1', 'C2', 'C3', 'C4', 'C5'][index], count: 1 })),
        leftOutCount: 0,
      },
    });
    expect(groupOf(built, 'volume').moreLabels.sheet).toBe('Más volúmenes (2)');
    expect(groupOf(built, 'acea').moreLabels.sheet).toBe('Más normas (2)');
  });

  // D-6: the count is what is behind the control by the one-item rule, so it is never 1.
  it.each([
    ['sheet', VISIBLE_FILTER_OPTIONS_SHEET],
    ['column', VISIBLE_FILTER_OPTIONS_COLUMN],
  ] as const)('counts 0, 0 and 2 for as many options as fit in the %s, one more and two more (D-6)', (variant, visible) => {
    const label = (n: number) => groupOf(drawn({ facets: many(n) }), 'viscosity').moreLabels[variant];
    expect(label(visible)).toBe('Más viscosidades (0)');
    expect(label(visible + 1)).toBe('Más viscosidades (0)');
    expect(label(visible + 2)).toBe('Más viscosidades (2)');
  });

  it('never reads "(1)" in either render, whatever the number of options', () => {
    for (let n = 2; n <= 12; n += 1) {
      const group = groupOf(drawn({ facets: many(n) }), 'viscosity');
      expect(group.moreLabels.sheet, `sheet ${n}`).not.toContain('(1)');
      expect(group.moreLabels.column, `column ${n}`).not.toContain('(1)');
    }
  });
});

describe('filtersView: the brand overflow, six options in both renders (AC 17, 18; A-2)', () => {
  const brandsOf = (n: number) =>
    Array.from({ length: n }, (_, index) => brand(`marca-${index + 1}`, `Marca ${index + 1}`, 5));

  it('pins six visible brand options, the same in the sheet and in the column', () => {
    expect(VISIBLE_BRAND_OPTIONS).toBe(6);
    const group = groupOf(drawn({ brands: brandsOf(3), facets: null }), 'brand');
    expect(group.visible).toEqual({ sheet: 6, column: 6 });
  });

  it('reads "Más marcas (n)" with the same n in both renders', () => {
    const group = groupOf(drawn({ brands: brandsOf(15), facets: null }), 'brand');
    expect(group.moreLabels).toEqual({ sheet: 'Más marcas (9)', column: 'Más marcas (9)' });
  });

  it('counts 0, 0 and 2 for six, seven and eight brands (the one-item rule with six)', () => {
    const label = (n: number) => groupOf(drawn({ brands: brandsOf(n), facets: null }), 'brand').moreLabels.sheet;
    expect(label(6)).toBe('Más marcas (0)');
    expect(label(7)).toBe('Más marcas (0)');
    expect(label(8)).toBe('Más marcas (2)');
  });

  it('never reads "(1)", whatever the number of brands', () => {
    for (let n = 2; n <= 20; n += 1) {
      const group = groupOf(drawn({ brands: brandsOf(n), facets: null }), 'brand');
      expect(group.moreLabels.sheet, `brands ${n}`).not.toContain('(1)');
      expect(group.moreLabels.column, `brands ${n}`).not.toContain('(1)');
    }
  });

  it('keeps every brand in the view, for the component to split, selected one included', () => {
    const brands = brandsOf(12);
    const group = groupOf(drawn({ brands, selectedBrand: brands[11], facets: null }), 'brand');
    expect(group.options).toHaveLength(12);
    expect(group.options.filter((option) => option.selected).map((option) => option.label)).toEqual(['Marca 12']);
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

  it('is null in every group while each has options, the brand group included', () => {
    expect(noOptionsOf(drawn())).toEqual([null, null, null, null]);
    expect(noOptionsOf(drawn({ selection: select({ viscosity: '5W-30', acea: 'C3' }) }))).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it('is the message of the file for a group left with no option and no selection, and only for that group', () => {
    const built = drawn({ selection: select({ viscosity: '5W-30' }), facets: EMPTY_ACEA });
    expect(built.groups.map((group) => [group.key, groupOf(built, group.key).noOptions])).toEqual([
      ['brand', null],
      ['viscosity', null],
      ['volume', null],
      ['acea', messages.Category.filterNoOptions],
    ]);
    expect(groupOf(built, 'acea').options).toEqual([]);
  });

  it('is null for a group that holds a selection, even at count 0 (AC 34)', () => {
    const acea = groupOf(drawn({ selection: select({ acea: 'C3' }), facets: EMPTY_ACEA }), 'acea');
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
    const built = filtersView(
      t,
      { brands: [CASTROL, MOBIL], selectedBrand: null, attributes: forged },
      {
        brandHref: (slug) => categoryListingPath(OIL, { brand: slug }),
        attributeHref: (next) => categoryListingPath(OIL, { attributes: next }),
        removeAllHref: categoryListingPath(OIL, {}),
      },
    );
    expect(built === null ? null : groupOf(built, 'acea').noOptions).toBeNull();
  });

  it('keeps the group, its label and its overflow label, so the group is still drawn in its place (AC 35)', () => {
    const acea = groupOf(drawn({ selection: select({ viscosity: '5W-30' }), facets: EMPTY_ACEA }), 'acea');
    expect(acea.label).toBe(messages.Category.filterGroup.acea);
    expect(acea.moreLabels.sheet).toBe('Más normas (0)');
  });
});

// S19.12 TT-15 (AC 5, 7, 22 to 24; 05-design D10 to D12): the Tienda group of the panel. It draws first, with two
// shops of the list or more, or with a chosen shop; its chips are the strip's shops in the reader's order, counted by
// productCount, and each toggles its shop. A chosen shop counts one selection and has no remove chip.
const shopOf = (slug: string, name: string, productCount: number, chosen = false): CategoryShop => ({
  slug,
  name,
  productCount,
  cheapestCount: 0,
  cheapestTag: null,
  chosen,
});
const AUTODOC = shopOf('autodoc', 'Autodoc', 7);
const AMAZON = shopOf('amazon', 'Amazon', 6);
const LEJOS = shopOf('lejos', 'Lejos', 0, true);
const chosen = (entry: CategoryShop): CategoryShop => ({ ...entry, chosen: true });
const tiendaOf = (href: string) => new URL(href, 'http://h.invalid').searchParams.getAll('tienda');

describe('filtersView: the Tienda group (S19.12 AC 22 to 24; D10)', () => {
  it('is the last group, key shop and label "Tienda", after the brand and the attribute groups (#601 7c, D-8)', () => {
    const built = drawn({ shops: [AUTODOC, AMAZON] });
    expect(built.groups.map((group) => group.key)).toEqual(['brand', 'viscosity', 'volume', 'acea', 'shop']);
    expect(groupOf(built, 'shop').label).toBe('Tienda');
  });

  it('draws with two shops of the list, and not with one or none when nothing is chosen', () => {
    expect(drawn({ shops: [AUTODOC, AMAZON] }).groups.at(-1)?.key).toBe('shop');
    expect(drawn({ shops: [AUTODOC] }).groups.map((group) => group.key)).not.toContain('shop');
    expect(drawn({ shops: [] }).groups.map((group) => group.key)).not.toContain('shop');
  });

  it('draws with one shop when it is chosen, and keeps a chosen shop at 0 as a chip at 0 (AC 22, A6)', () => {
    expect(groupOf(drawn({ shops: [chosen(AUTODOC)] }), 'shop').options.map((option) => option.key)).toEqual(['autodoc']);
    const group = groupOf(drawn({ shops: [AUTODOC, LEJOS] }), 'shop');
    expect(group.options.map((option) => [option.key, option.count, option.selected])).toEqual([
      ['autodoc', '7', false],
      ['lejos', '0', true],
    ]);
  });

  it('draws the panel and its button with the Tienda group alone (AC 24, D-11)', () => {
    const built = view({ brands: [CASTROL], facets: null, shops: [AUTODOC, AMAZON] });
    expect(built?.groups.map((group) => group.key)).toEqual(['shop']);
    expect(built?.button).toEqual({ text: 'Filtros', label: null });
    expect(view({ brands: [CASTROL], facets: null, shops: [AUTODOC] })).toBeNull();
  });

  it('gives each chip the shop name, its product count and a name that says what a press does', () => {
    const group = groupOf(drawn({ shops: [AUTODOC, chosen(AMAZON)] }), 'shop');
    expect(group.options.map((option) => [option.label, option.count])).toEqual([['Autodoc', '7'], ['Amazon', '6']]);
    expect(group.options[0].ariaLabel).toBe('Autodoc: 7 productos');
    expect(group.options[1].ariaLabel).toBe('Amazon: 6 productos. Seleccionada, pulsa para quitar el filtro');
    expect(groupOf(drawn({ shops: [shopOf('a', 'A', 1), shopOf('b', 'B', 1291)] }), 'shop').options.map((o) => o.count)).toEqual(['1', '1.291']);
  });

  it('shows six chips in both renders before "Más tiendas (n)"', () => {
    const many = Array.from({ length: 9 }, (_, i) => shopOf(`s${i}`, `Tienda ${i}`, 9 - i));
    const group = groupOf(drawn({ shops: many }), 'shop');
    expect(group.visible).toEqual({ sheet: VISIBLE_BRAND_OPTIONS, column: VISIBLE_BRAND_OPTIONS });
    expect(group.moreLabels).toEqual({ sheet: 'Más tiendas (3)', column: 'Más tiendas (3)' });
    expect(group.noOptions).toBeNull();
  });

  it('links an unchosen chip to the chosen shops with it and a chosen chip to them without it, the rest kept (AC 5)', () => {
    const built = drawn({ shops: [AUTODOC, chosen(AMAZON)], selectedBrand: CASTROL, selection: select({ viscosity: '5W-30' }) });
    const [autodoc, amazon] = groupOf(built, 'shop').options;
    expect(tiendaOf(autodoc.href)).toEqual(['amazon', 'autodoc']);
    expect(tiendaOf(amazon.href)).toEqual([]);
    expect(autodoc.href).toBe('/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&tienda=amazon&tienda=autodoc&orden=nombre');
  });
});

describe('filtersView: a chosen shop counts one selection (S19.12 AC 7; D12)', () => {
  it('counts one chosen shop on the button, offers the panel "Borrar filtros" and draws no remove chip', () => {
    const built = drawn({ shops: [chosen(AUTODOC), AMAZON] });
    expect(built.button).toEqual({ text: 'Filtros · 1', label: 'Filtros, 1 seleccionado' });
    expect(built.clearAll).not.toBeNull();
    expect(built.removeAll).toBeNull();
    expect(built.active).toBeNull();
  });

  it('counts each chosen shop, a chosen shop at 0 included', () => {
    expect(drawn({ shops: [chosen(AUTODOC), chosen(AMAZON), LEJOS] }).button.text).toBe('Filtros · 3');
  });

  it('adds the shops to the brand: the strip holds the brand chip alone and its "Borrar filtros" shows at two', () => {
    const built = drawn({ shops: [chosen(AUTODOC), AMAZON], selectedBrand: CASTROL });
    expect(built.button.label).toBe('Filtros, 2 seleccionados');
    expect(built.active?.chips.map((chip) => chip.key)).toEqual(['brand']);
    expect(built.removeAll).toEqual({ href: categoryListingPath(OIL, {}), label: 'Borrar filtros' });
  });

  it('counts nothing for shops when none is chosen', () => {
    expect(drawn({ shops: [AUTODOC, AMAZON] }).button).toEqual({ text: 'Filtros', label: null });
  });
});

// S17.7: the Precio group, its chip and its one selection (ACs 28, 31, 32, 34 to 37, 46 to 48). The amounts are the
// story's; a no-break space is written as an escape.
describe('filtersView: the price range (S17.7)', () => {
  const SHOPS = [AUTODOC, AMAZON];

  it('puts Precio first and leaves Tienda last, and draws none of it with no price input (AC 31, 66)', () => {
    expect(drawn({ shops: SHOPS, price: {} }).groups.map((group) => group.key)).toEqual([
      'price',
      'brand',
      'viscosity',
      'volume',
      'acea',
      'shop',
    ]);
    expect(drawn({ shops: SHOPS }).groups.some((group) => group.key === 'price')).toBe(false);
  });

  it.each([
    ['two prices, no key', {}, true],
    ['one price, no key', { bounds: null }, false],
    ['one price, empty keys', { bounds: null, desde: '', hasta: '  ' }, false],
    ['one price, a range', { bounds: null, hasta: '20' }, true],
    ['one price, a bad value', { bounds: null, desde: 'abc' }, true],
  ])('draws the group with two prices or a held key: %s (AC 32)', (_case, price, isDrawn) => {
    // With no other group the panel is the Precio group alone, or nothing.
    const alone = view({ brands: [CASTROL], facets: null, price });
    expect(alone?.groups.map((group) => group.key) ?? null).toEqual(isDrawn ? ['price'] : null);
  });

  it('writes the hint with two decimals, and none with one price (AC 27, 28)', () => {
    expect(priceGroupOf(drawn({ price: {} })).hint).toBe(
      'En esta categoría: de\u00a06,50\u00a0€\u00a0a\u00a054,90\u00a0€',
    );
    expect(priceGroupOf(drawn({ price: { bounds: null, desde: '20' } })).hint).toBeNull();
  });

  it('is a form to the page path with the other selections and the car, never a price (AC 34, 37)', () => {
    const group = priceGroupOf(
      drawn({ selectedBrand: CASTROL, selection: select({ viscosity: '5W-30' }), price: { desde: '10', hasta: 'abc' } }),
    );
    expect([group.label, group.action, group.apply]).toEqual(['Precio', '/categoria/aceite-de-motor', 'Aplicar']);
    expect(group.hidden).toEqual([
      ['marca', 'castrol'],
      ['viscosidad', '5w-30'],
      ['coche', 'un-coche'],
    ]);
  });

  it.each([
    ['no key', {}, ['', ''], [false, false], null],
    ['cents and a leading zero', { desde: '19.5', hasta: '040' }, ['19,50', '40'], [false, false], null],
    ['a swapped pair', { desde: '1234,5', hasta: '10' }, ['10', '1234,50'], [false, false], null],
    ['a bad lowest', { desde: 'abc', hasta: '20' }, ['abc', '20'], [true, false], 'from'],
    ['a bad highest', { desde: '20', hasta: '-5' }, ['20', '-5'], [false, true], 'to'],
    ['both bad', { desde: 'abc', hasta: '1.200' }, ['abc', '1.200'], [true, true], 'both'],
  ])('echoes the address in the fields and names the bad end: %s (AC 35, 36)', (_case, price, values, invalid, which) => {
    const { from, to, error } = priceGroupOf(drawn({ price }));
    expect([from, to].map((field) => [field.name, field.label, field.unitSpoken])).toEqual([
      ['precio_desde', 'Desde', 'en euros'],
      ['precio_hasta', 'Hasta', 'en euros'],
    ]);
    expect([from.value, to.value]).toEqual(values);
    expect([from.invalid, to.invalid]).toEqual(invalid);
    if (which === null) expect(error).toBeNull();
    else expect(error).toBe(t('priceInvalid', { which }));
  });

  it.each([
    [{ desde: '50', hasta: '90' }, '50 a 90\u00a0€'],
    [{ desde: '1234,5' }, 'desde 1.234,50\u00a0€'],
    [{ hasta: '19.99' }, 'hasta 19,99\u00a0€'],
    [{ desde: '50', hasta: '50' }, '50\u00a0€'],
    // Zero is a limit like any other (D-31).
    [{ desde: '0' }, 'desde 0\u00a0€'],
    // The bad end is ignored, the other one applies (AC 5).
    [{ desde: 'abc', hasta: '20' }, 'hasta 20\u00a0€'],
  ])('draws one chip for %o and counts one selection (AC 46, 47)', (price, value) => {
    const built = drawn({ price });
    expect(built.active?.chips).toEqual([
      { key: 'price', href: '/categoria/aceite-de-motor', label: `Precio: ${value}`, ariaLabel: `Quitar filtro: precio ${value}` },
    ]);
    expect(built.button).toEqual({ text: 'Filtros · 1', label: 'Filtros, 1 seleccionado' });
    expect(built.clearAll).not.toBeNull();
    expect(built.removeAll).toBeNull();
  });

  it('puts the chip last, its link keeping the other selections, and offers the strip "Borrar filtros" (AC 42, 46, 47)', () => {
    const built = drawn({ selectedBrand: CASTROL, selection: select({ acea: 'C3' }), price: { desde: '10', hasta: '20' } });
    expect(built.active?.chips.map((chip) => chip.key)).toEqual(['brand', 'acea', 'price']);
    expect(built.active?.chips.at(-1)?.href).toBe('/categoria/aceite-de-motor?marca=castrol&acea=c3');
    expect(built.button.text).toBe('Filtros · 3');
    expect(built.removeAll).not.toBeNull();
  });

  it.each([{}, { desde: '', hasta: '' }, { desde: 'abc' }, { desde: 'abc', hasta: '-5' }])(
    'draws no chip and counts nothing with no applied range: %o (AC 48)',
    (price) => {
      const built = drawn({ price });
      expect(built.active).toBeNull();
      expect(built.clearAll).toBeNull();
      expect(built.button).toEqual({ text: 'Filtros', label: null });
    },
  );
});

// S20.8 T11 (AC 18 to 20, 25): the filter-empty card counts the strip's chips and lists them from two.
describe('filterEmptyCard (S20.8)', () => {
  const chip = (key: string) => ({ key, href: `/x?${key}`, label: key, ariaLabel: `Quitar filtro: ${key}` });

  it('gives the singular and no list for one chip', () => {
    expect(filterEmptyCard([chip('a')])).toEqual({ count: 1, links: [] });
  });

  it('gives the plural and every chip in strip order from two', () => {
    const chips = [chip('b'), chip('a'), chip('c')];
    const card = filterEmptyCard(chips);
    expect(card.count).toBe(3);
    expect(card.links.map((link) => link.key)).toEqual(['b', 'a', 'c']);
  });

  it('clamps no chip to the singular with no list', () => {
    expect(filterEmptyCard([])).toEqual({ count: 1, links: [] });
  });
});
