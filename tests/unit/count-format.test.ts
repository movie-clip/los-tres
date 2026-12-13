import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import { filterLeftOutText, filtersView, type FilterTranslator } from '../../src/components/category-filter-copy';
import { countArgs, formatCount } from '../../src/i18n/count';
import { buildFilterGroups } from '../../src/server/catalogue/filter-groups';
import { NO_ATTRIBUTE_SELECTION } from '../../src/server/catalogue/category-query';
import { icuPlural } from '../support/messages';

// TT-2 (US-19.5 AC 34, 36; 05-design § C2; D-4 Q2): every count the category and search pages print outside the
// product card is grouped the Spanish way from four digits, and a count of one keeps its singular. es-ES alone
// writes 1000 as "1000" (minimum grouping digits 2), which is the fault this pins. The expected text of each count
// is a literal of the story, never recomputed by Intl here.
const CASES: readonly (readonly [number, string])[] = [
  [0, '0'],
  [1, '1'],
  [999, '999'],
  [1000, '1.000'],
  [1291, '1.291'],
  [12345, '12.345'],
];

const tSearch = createTranslator({ locale: 'es-ES', messages, namespace: 'Search' });
const tFit = createTranslator({ locale: 'es-ES', messages, namespace: 'Fit' });
const tCategory = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' }) as unknown as FilterTranslator;

describe('formatCount and countArgs (C2)', () => {
  it.each(CASES)('writes %i as "%s"', (count, text) => {
    expect(formatCount(count)).toBe(text);
    expect(countArgs(count)).toEqual({ count, countText: text });
  });
});

// One row per message key: how the page calls it, and the text the story asks for at one and at any other count.
const KEYS: readonly (readonly [string, (count: number) => string, (text: string) => string, string])[] = [
  [
    'Search.summary',
    (count) => tSearch('summary', { ...countArgs(count), term: 'filtro' }),
    (text) => `${text} productos para «filtro»`,
    '1 producto para «filtro»',
  ],
  [
    'Search.summaryPaged',
    (count) => tSearch('summaryPaged', { ...countArgs(count), term: 'filtro', page: 2, pages: 3 }),
    (text) => `${text} productos para «filtro» · Página 2 de 3`,
    '1 producto para «filtro» · Página 2 de 3',
  ],
  [
    'Search.allOutBody',
    (count) => tSearch('allOutBody', { ...countArgs(count), term: 'filtro' }),
    (text) =>
      `Hemos encontrado ${text} productos para «filtro», pero no son compatibles con tu coche y los hemos ocultado.`,
    'Hemos encontrado 1 producto para «filtro», pero no es compatible con tu coche y lo hemos ocultado.',
  ],
  ['Fit.countFits', (count) => tFit('countFits', countArgs(count)), (text) => `${text} compatibles`, '1 compatible'],
  [
    'Fit.countLeftOut',
    (count) => tFit('countLeftOut', countArgs(count)),
    (text) => `${text} no compatibles ocultos`,
    '1 no compatible oculto',
  ],
  [
    'Fit.countExact',
    (count) => tFit('countExact', countArgs(count)),
    (text) => `${text} coincidencias exactas`,
    '1 coincidencia exacta',
  ],
  // Plain text, no plural: the shape is kept and the grouped text is the argument.
  ['Fit.countUnknown', (count) => tFit('countUnknown', { count: formatCount(count) }), (text) => `${text} sin datos`, '1 sin datos'],
  [
    'Fit.allOutBody',
    (count) => tFit('allOutBody', countArgs(count)),
    (text) => `Hemos ocultado ${text} productos porque no son compatibles con tu coche.`,
    'Hemos ocultado 1 producto porque no es compatible con tu coche.',
  ],
  [
    'Category.filterLeftOutNote',
    (count) => filterLeftOutText(tCategory, ['viscosity'], count),
    (text) => `${text} productos no aparecen porque no indican ${messages.Category.filterDataName.viscosity}.`,
    `1 producto no aparece porque no indica ${messages.Category.filterDataName.viscosity}.`,
  ],
];

describe('every count key of § C2 groups from four digits and keeps the singular', () => {
  for (const [key, render, other, one] of KEYS) {
    it.each(CASES)(`${key} at %i`, (count, text) => {
      expect(render(count)).toBe(count === 1 ? one : other(text));
    });
  }
});

// The chip names, through the view the page builds: a brand and a viscosity option holding `count` products each.
function chipNames(count: number, selected: boolean) {
  const brand = { slug: 'castrol', label: 'Castrol', productCount: count };
  const other = { slug: 'mobil', label: 'Mobil', productCount: 2 };
  const selection = selected ? { ...NO_ATTRIBUTE_SELECTION, viscosity: '5W-30' } : NO_ATTRIBUTE_SELECTION;
  const facets = {
    // A group needs two facets to be a choice; the second one only makes it drawn.
    viscosity: [
      { value: '5W-30', count },
      { value: '10W-40', count: 2 },
    ],
    volume: [],
    acea: [],
    leftOutCount: 0,
  };
  const view = filtersView(
    tCategory,
    { brands: [brand, other], selectedBrand: selected ? brand : null, attributes: buildFilterGroups(facets, selection) },
    { brandHref: () => '/b', attributeHref: () => '/a', removeAllHref: '/' },
  );
  const groups = view?.groups ?? [];
  // A chip group by its key; the Precio group (S17.7) holds fields, not options.
  const firstOption = (key: string) =>
    groups.flatMap((group) => (group.kind !== 'price' && group.key === key ? group.options : []))[0];
  const brandOption = firstOption('brand');
  const viscosityOption = firstOption('viscosity');
  return {
    brandCount: brandOption?.count,
    brandName: brandOption?.ariaLabel,
    optionCount: viscosityOption?.count,
    optionName: viscosityOption?.ariaLabel,
  };
}

describe('the chip counts and their accessible names (Category.brandChip*, Category.filterOption*)', () => {
  // An unselected option at 0 is not drawn (D-19), so its name starts at 1; the selected one is drawn at 0.
  it.each(CASES.filter(([count]) => count > 0))('unselected at %i', (count, text) => {
    const noun = count === 1 ? 'producto' : 'productos';
    expect(chipNames(count, false)).toEqual({
      brandCount: text,
      brandName: `Castrol: ${text} ${noun}`,
      optionCount: text,
      optionName: `5W-30, viscosidad SAE: ${text} ${noun}`,
    });
  });

  it.each(CASES)('selected at %i', (count, text) => {
    const noun = count === 1 ? 'producto' : 'productos';
    expect(chipNames(count, true)).toEqual({
      brandCount: text,
      brandName: `Castrol: ${text} ${noun}. Seleccionada, pulsa para quitar el filtro`,
      optionCount: text,
      optionName: `5W-30, viscosidad SAE: ${text} ${noun}. Seleccionado, pulsa para quitar el filtro`,
    });
  });
});

// The e2e helper reads the same messages: it must fill the `{countText}` branch with the grouped text.
describe('icuPlural reads the {countText} branch', () => {
  it.each(CASES)('Fit.countFits at %i', (count, text) => {
    expect(icuPlural(messages.Fit.countFits, count)).toBe(count === 1 ? '1 compatible' : `${text} compatibles`);
  });

  it('still reads a # branch as ICU writes it: es-ES groups only from five digits', () => {
    expect(icuPlural('{count, plural, one {# cosa} other {# cosas}}', 1291)).toBe('1291 cosas');
    expect(icuPlural('{count, plural, one {# cosa} other {# cosas}}', 12345)).toBe('12.345 cosas');
    expect(icuPlural('{count, plural, one {# cosa} other {# cosas}}', 1)).toBe('1 cosa');
  });
});
