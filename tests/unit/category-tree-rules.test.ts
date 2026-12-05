import { describe, expect, it } from 'vitest';

import { FIXED_CATEGORY_TREE } from '@/db/category-tree';
import {
  CATEGORY_NAME_MAX,
  categorySlugOf,
  checkCategoryName,
  parseDirection,
  UNREMOVABLE_CATEGORY_SLUG,
} from '@/server/admin/category-tree-rules';
import { ENGINE_OIL_CATEGORY } from '@/server/category-attributes';

// S18.1 T-1: the name rule of the category tree (R2, R9; ACs 11 to 13). Expected addresses are written
// out here, never built by the code under test.

describe('checkCategoryName (R9: 1 to 60 code points after trim)', () => {
  it('refuses an empty name and a name of white space only as required', () => {
    for (const raw of ['', ' ', '   ', '\t\n ']) {
      expect(checkCategoryName(raw), JSON.stringify(raw)).toMatchObject({ error: 'required', value: '' });
    }
  });

  it('accepts 1 and 60 code points and refuses 61', () => {
    expect(CATEGORY_NAME_MAX).toBe(60);
    expect(checkCategoryName('a')).toEqual({ value: 'a', slug: 'a', error: null });
    expect(checkCategoryName('a'.repeat(60))).toMatchObject({ value: 'a'.repeat(60), error: null });
    expect(checkCategoryName('a'.repeat(61))).toMatchObject({ error: 'too_long' });
  });

  it('counts code points, not UTF-16 units: 60 accented or astral characters are accepted', () => {
    expect(checkCategoryName('ñ'.repeat(60)).error).toBeNull();
    // An astral letter is two UTF-16 units and one code point; with one Latin letter the name has an address.
    expect(checkCategoryName(`x${'𝒜'.repeat(59)}`).error).toBeNull();
    expect(checkCategoryName(`x${'𝒜'.repeat(60)}`).error).toBe('too_long');
  });

  it('measures after the trim and stores the trimmed value, keeping inner spaces', () => {
    expect(checkCategoryName(`   ${'b'.repeat(60)}   `)).toMatchObject({ value: 'b'.repeat(60), error: null });
    expect(checkCategoryName('  Pastillas  de freno ')).toEqual({
      value: 'Pastillas  de freno',
      slug: 'pastillas-de-freno',
      error: null,
    });
  });

  it('refuses a name that gives no address, after the length checks', () => {
    for (const raw of ['!!!', '日本語', '—', '¿?']) {
      expect(checkCategoryName(raw), raw).toMatchObject({ error: 'no_address', slug: '' });
    }
    // Too long wins over no address.
    expect(checkCategoryName('!'.repeat(61)).error).toBe('too_long');
  });
});

describe('categorySlugOf (R2: the address comes from the name, as the six were made)', () => {
  it('gives "Pastillas de freno" the address pastillas-de-freno', () => {
    expect(categorySlugOf('Pastillas de freno')).toBe('pastillas-de-freno');
  });

  it('strips accents and case, so "Filtros de habitáculo" gives the address that category already has', () => {
    expect(categorySlugOf('Filtros de habitáculo')).toBe('filtros-de-habitaculo');
    expect(categorySlugOf('FILTROS DE HABITÁCULO')).toBe('filtros-de-habitaculo');
    expect(categorySlugOf('Ñandú (Pro) / 3M')).toBe('nandu-pro-3m');
  });

  it('gives each of the six starting names its shipped address', () => {
    const six = [FIXED_CATEGORY_TREE, ...FIXED_CATEGORY_TREE.children];
    expect(six.map((node) => [node.name, categorySlugOf(node.name)])).toEqual([
      ['Mantenimiento del coche', 'mantenimiento-del-coche'],
      ['Aceite de motor', 'aceite-de-motor'],
      ['Filtros de aceite', 'filtros-de-aceite'],
      ['Filtros de aire', 'filtros-de-aire'],
      ['Filtros de combustible', 'filtros-de-combustible'],
      ['Filtros de habitáculo', 'filtros-de-habitaculo'],
    ]);
  });

  it('is empty when nothing addressable is left', () => {
    expect(categorySlugOf('!!!')).toBe('');
    expect(categorySlugOf('   ')).toBe('');
  });
});

describe('UNREMOVABLE_CATEGORY_SLUG (R8)', () => {
  it('is the engine-oil category the attribute filters depend on', () => {
    expect(UNREMOVABLE_CATEGORY_SLUG).toBe(ENGINE_OIL_CATEGORY);
  });
});

describe('parseDirection', () => {
  it('reads up and down, and nothing else', () => {
    expect(parseDirection('up')).toBe('up');
    expect(parseDirection('down')).toBe('down');
    for (const raw of [null, undefined, '', 'UP', ' up', 'left', 1, {}]) {
      expect(parseDirection(raw), String(raw)).toBeNull();
    }
  });
});
