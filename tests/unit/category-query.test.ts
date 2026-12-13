import { describe, expect, it } from 'vitest';

import { FILTER_SETS } from '@/db/filter-sets';
import { ACEA_SEQUENCES, VISCOSITY_GRADES } from '@/server/category-attributes';
import {
  DEFAULT_CATEGORY_SORT,
  NO_ATTRIBUTE_SELECTION,
  aceaParamValue,
  brandSlug,
  categoryPageArgs,
  categorySorts,
  MAX_SHOP_VALUES,
  parseAceaParam,
  parseBrandParam,
  parseCategoryListingQuery,
  parseShopParam,
  parseSortParam,
  shopsArg,
  shopsFromArg,
  parseViscosityParam,
  parseVolumeParam,
  sortParamValue,
  viscosityParamValue,
  volumeParamValue,
  type CategorySort,
} from '@/server/catalogue/category-query';

// S11.4 (04-design § Query param parsing, § Brand slug and label). Malformed
// input is ignored, never thrown: the parsers sit in front of a public URL.

const SORTS: CategorySort[] = ['price-asc', 'price-per-litre', 'price-desc', 'name'];

describe('the sort URL table', () => {
  it('maps each sort to its public value', () => {
    expect(sortParamValue('price-asc')).toBe('precio-asc');
    expect(sortParamValue('price-per-litre')).toBe('precio-litro');
    expect(sortParamValue('price-desc')).toBe('precio-desc');
    expect(sortParamValue('name')).toBe('nombre');
  });

  it.each(SORTS)('round-trips %s through its URL value', (sort) => {
    expect(parseSortParam(sortParamValue(sort))).toBe(sort);
  });

  it('has one distinct URL value per sort', () => {
    expect(new Set(SORTS.map(sortParamValue)).size).toBe(SORTS.length);
  });

  it('names price-asc as the default', () => {
    expect(DEFAULT_CATEGORY_SORT).toBe('price-asc');
  });
});

describe('parseSortParam', () => {
  it('reads the four URL values', () => {
    expect(parseSortParam('precio-asc')).toBe('price-asc');
    expect(parseSortParam('precio-litro')).toBe('price-per-litre');
    expect(parseSortParam('precio-desc')).toBe('price-desc');
    expect(parseSortParam('nombre')).toBe('name');
  });

  it.each([
    ['absent', undefined],
    ['empty', ''],
    ['unknown', 'zzz'],
    ['the code name, not the URL value', 'price-desc'],
    ['the code name of the per-litre sort, not its URL value', 'price-per-litre'],
    ['the per-litre value in upper case', 'PRECIO-LITRO'],
    ['the per-litre value repeated', ['precio-litro', 'precio-litro']],
    ['upper case', 'NOMBRE'],
    ['padded', ' nombre'],
    ['repeated', ['nombre', 'precio-desc']],
    ['a single-item array', ['nombre']],
    ['an empty array', []],
    ['a prototype key', '__proto__'],
    ['a long string', 'x'.repeat(10_000)],
  ] as const)('falls back to the default for %s', (_name, value) => {
    expect(parseSortParam(value as string | string[] | undefined)).toBe(DEFAULT_CATEGORY_SORT);
  });
});

// S17.2 (AC 25, 28; DL-6): which sorts a category offers, in the order of the select. The parser stays blind to the
// category, so `?orden=precio-litro` parses everywhere and the loader falls back where the category does not offer it.
describe('categorySorts (S17.2; S18.4: by the filter set, never the address)', () => {
  it('offers the per-litre sort second on the engine-oil filter set: four, in select order (AC 25)', () => {
    expect(categorySorts('engine_oil')).toEqual(['price-asc', 'price-per-litre', 'price-desc', 'name']);
  });

  it('offers the original three on every other filter set (AC 25, 28; S18.4 AC 13)', () => {
    const others = FILTER_SETS.filter((set) => set !== 'engine_oil');
    expect(others).toEqual(['none']);
    for (const set of others) expect(categorySorts(set), set).toEqual(['price-asc', 'price-desc', 'name']);
  });

  it('starts with the default sort in every category, so the select shows it with no orden', () => {
    for (const set of FILTER_SETS) {
      expect(categorySorts(set)[0]).toBe(DEFAULT_CATEGORY_SORT);
    }
  });

  it('offers only sorts that have a URL value and no sort twice', () => {
    for (const set of FILTER_SETS) {
      const offered = categorySorts(set);
      expect(new Set(offered).size).toBe(offered.length);
      for (const sort of offered) expect(parseSortParam(sortParamValue(sort))).toBe(sort);
    }
  });

  it('parses precio-litro whatever the category: the loader, not the parser, falls back (AC 28)', () => {
    const parsed = parseCategoryListingQuery({ orden: 'precio-litro' });
    expect(parsed.sort).toBe('price-per-litre');
    expect(categoryPageArgs('filtros-de-aire', parsed, null)[3]).toBe('price-per-litre');
    expect(categorySorts('none')).not.toContain(parsed.sort);
  });
});

describe('parseBrandParam', () => {
  it.each(['bosch', 'mann-filter', 'liqui-moly', 'a', '0', '3m', 'a-b-c-1'])('accepts %s as it is', (value) => {
    expect(parseBrandParam(value)).toBe(value);
  });

  it('accepts exactly 64 characters and refuses 65', () => {
    expect(parseBrandParam('a'.repeat(64))).toBe('a'.repeat(64));
    expect(parseBrandParam('a'.repeat(65))).toBeNull();
  });

  it.each([
    ['absent', undefined],
    ['empty', ''],
    ['upper case', 'Bosch'],
    ['punctuation', '!!'],
    ['a space', 'mann filter'],
    ['an accent', 'ñandú'],
    ['an underscore', 'a_b'],
    ['a leading hyphen', '-bosch'],
    ['a trailing hyphen', 'bosch-'],
    ['a double hyphen', 'a--b'],
    ['a slash', 'a/b'],
    ['a percent escape', 'a%20b'],
    ['repeated', ['bosch', 'mahle']],
    ['a single-item array', ['bosch']],
    ['an empty array', []],
    ['a very long string', 'a'.repeat(10_000)],
  ] as const)('ignores %s: null, no throw', (_name, value) => {
    expect(parseBrandParam(value as string | string[] | undefined)).toBeNull();
  });
});

describe('brandSlug', () => {
  it('slugs a normalised brand like a title', () => {
    expect(brandSlug('BOSCH')).toBe('bosch');
    expect(brandSlug('MANN-FILTER')).toBe('mann-filter');
    expect(brandSlug('LIQUI MOLY')).toBe('liqui-moly');
  });

  it('strips accents', () => {
    expect(brandSlug('CITROËN')).toBe('citroen');
  });

  it('merges spellings that differ only in separators', () => {
    expect(brandSlug('A B')).toBe('a-b');
    expect(brandSlug('A-B')).toBe('a-b');
    expect(brandSlug('A.B')).toBe('a-b');
  });

  it.each(['', '!!!', '日本語', '---'])('is null, not a fallback, when nothing is left of %j', (value) => {
    expect(brandSlug(value)).toBeNull();
  });

  it('cuts to 64 characters and never ends in a hyphen', () => {
    const slug = brandSlug(`${'a'.repeat(63)} bbbb`);
    expect(slug).toBe('a'.repeat(63));
    expect(brandSlug('x'.repeat(200))).toHaveLength(64);
  });

  it('always yields a string parseBrandParam accepts', () => {
    for (const value of ['BOSCH', 'A  B', 'ÑANDÚ 3M', 'x'.repeat(200), 'a-'.repeat(60)]) {
      const slug = brandSlug(value);
      expect(slug).not.toBeNull();
      expect(parseBrandParam(slug as string)).toBe(slug);
    }
  });
});

// S15.5 (05-design § Contract, AC 9, AC 15): the three engine-oil selection parameters. Shape only (A-5): a
// value of the right form is returned in its stored form whether or not the closed set holds it. Malformed
// is null, never a throw.

type Raw = string | string[] | undefined;

/** The shapes every parameter treats as malformed, whatever its form. */
const NOT_A_SINGLE_STRING: [string, Raw][] = [
  ['absent', undefined],
  ['empty', ''],
  ['repeated', ['a', 'b']],
  ['a single-item array', ['5']],
  ['an empty array', []],
  ['padded before', ' 5'],
  ['padded after', '5 '],
  ['ending in a newline', '5\n'],
  ['a very long string', '5'.repeat(10_000)],
];

describe('parseViscosityParam', () => {
  it.each([
    ['5w-30', '5W-30'],
    ['0w-20', '0W-20'],
    ['10w-40', '10W-40'],
    ['15w-40', '15W-40'],
    ['20w-50', '20W-50'],
  ])('reads %s as the stored grade %s', (value, stored) => {
    expect(parseViscosityParam(value)).toBe(stored);
  });

  it.each(['25w-8', '7w-99', '0w-60', '99w-99'])(
    'reads the well-formed %s although no closed set holds it (shape only, A-5)',
    (value) => {
      expect(parseViscosityParam(value)).toBe(value.toUpperCase());
    },
  );

  it.each([
    ['upper case', '5W-30'],
    ['no hyphen', '5w30'],
    ['a leading zero on the winter grade', '05w-30'],
    ['a leading zero on the hot grade', '5w-030'],
    ['a zero hot grade', '5w-0'],
    ['a three-digit winter grade', '100w-30'],
    ['a three-digit hot grade', '5w-300'],
    ['a SAE prefix', 'sae-5w-30'],
    ['no hot grade', '5w-'],
    ['no winter grade', 'w-30'],
    ['a slash', '5w/30'],
    ['a space', '5w 30'],
    ['a sign', '+5w-30'],
    ['a percent escape', '5w%2d30'],
    ['a monograde', '30'],
    ...NOT_A_SINGLE_STRING,
  ] as [string, Raw][])('ignores %s: null, no throw', (_name, value) => {
    expect(parseViscosityParam(value)).toBeNull();
  });
});

describe('parseVolumeParam', () => {
  it.each([
    ['4500', 4500],
    ['4000', 4000],
    ['1', 1],
    ['50', 50],
    ['999999', 999_999],
  ])('reads %s as %d millilitres', (value, ml) => {
    expect(parseVolumeParam(value)).toBe(ml);
  });

  it.each([
    ['a decimal comma', '4,5'],
    ['a unit', '4l'],
    ['a unit with a space', '4500 ml'],
    ['a leading zero', '04000'],
    ['zero', '0'],
    ['a decimal point', '4000.0'],
    ['seven digits', '1000000'],
    ['a minus sign', '-4500'],
    ['a plus sign', '+4500'],
    ['an exponent', '4e3'],
    ['a thousands separator', '4.500'],
    ['an inner space', '4 500'],
    ...NOT_A_SINGLE_STRING,
  ] as [string, Raw][])('ignores %s: null, no throw', (_name, value) => {
    expect(parseVolumeParam(value)).toBeNull();
  });

  it('returns an integer number, not a string, so no float and no text reaches a query', () => {
    expect(typeof parseVolumeParam('4500')).toBe('number');
    expect(Number.isInteger(parseVolumeParam('4500'))).toBe(true);
  });
});

describe('parseAceaParam', () => {
  it.each([
    ['a3-b4', 'A3/B4'],
    ['c3', 'C3'],
    ['a5-b5', 'A5/B5'],
    ['c2', 'C2'],
  ])('reads %s as the stored token %s', (value, stored) => {
    expect(parseAceaParam(value)).toBe(stored);
  });

  it.each(['a2-b2', 'c9', 'a9-b9'])('reads the well-formed %s although no closed set holds it (shape only, A-5)', (value) => {
    expect(parseAceaParam(value)).toBe(value.toUpperCase().replace('-', '/'));
  });

  it.each([
    ['the stored form', 'A3/B4'],
    ['the stored form in lower case', 'a3/b4'],
    ['a stored C token', 'C3'],
    ['a sub-version', 'c3-21'],
    ['a prefix', 'acea-c3'],
    ['half an A/B pair', 'a3'],
    ['a B alone', 'b4'],
    ['an A/B pair with a C', 'a3-b4-c3'],
    ['a zero version', 'a0-b4'],
    ['a C zero', 'c0'],
    ['an unfinished pair', 'a3-b'],
    ['two tokens', 'c2,c3'],
    ['a plus', 'c2+c3'],
    ...NOT_A_SINGLE_STRING,
  ] as [string, Raw][])('ignores %s: null, no throw', (_name, value) => {
    expect(parseAceaParam(value)).toBeNull();
  });
});

describe('the selection serialisers', () => {
  it('writes each stored value as its URL value', () => {
    expect(viscosityParamValue('5W-30')).toBe('5w-30');
    expect(volumeParamValue(4500)).toBe('4500');
    expect(aceaParamValue('A3/B4')).toBe('a3-b4');
    expect(aceaParamValue('C3')).toBe('c3');
  });

  it('reaches every viscosity grade of the closed set from the URL and back', () => {
    for (const grade of VISCOSITY_GRADES) {
      expect(parseViscosityParam(viscosityParamValue(grade)), grade).toBe(grade);
    }
  });

  it('reaches every ACEA sequence of the closed set from the URL and back', () => {
    for (const { token } of ACEA_SEQUENCES) {
      expect(parseAceaParam(aceaParamValue(token)), token).toBe(token);
    }
  });

  it('reaches every volume of the range from the URL and back', () => {
    for (const ml of [100, 999, 1000, 4500, 5000, 220_000]) {
      expect(parseVolumeParam(volumeParamValue(ml)), String(ml)).toBe(ml);
    }
  });

  it('writes only forms the URL form accepts: the URL value of a closed-set value is lower case', () => {
    for (const grade of VISCOSITY_GRADES) expect(viscosityParamValue(grade)).toBe(grade.toLowerCase());
    for (const { token } of ACEA_SEQUENCES) expect(aceaParamValue(token)).not.toMatch(/[A-Z/]/);
  });
});

describe('NO_ATTRIBUTE_SELECTION', () => {
  it('is the empty selection and cannot be changed by a caller', () => {
    expect(NO_ATTRIBUTE_SELECTION).toEqual({ viscosity: null, volumeMl: null, acea: null });
    expect(Object.isFrozen(NO_ATTRIBUTE_SELECTION)).toBe(true);
  });
});

describe('parseCategoryListingQuery', () => {
  it('reads an empty query as page 1, no brand, the default sort and no selection', () => {
    expect(parseCategoryListingQuery({})).toEqual({
      page: 1,
      brand: null,
      sort: DEFAULT_CATEGORY_SORT,
      attributes: { viscosity: null, volumeMl: null, acea: null },
      shops: [],
      price: { from: { state: 'empty', text: '' }, to: { state: 'empty', text: '' }, range: null },
    });
  });

  it('reads every parameter by its own parser', () => {
    expect(
      parseCategoryListingQuery({
        pagina: '3',
        marca: 'castrol',
        orden: 'nombre',
        viscosidad: '5w-30',
        volumen: '4500',
        acea: 'a3-b4',
      }),
    ).toEqual({
      page: 3,
      brand: 'castrol',
      sort: 'name',
      attributes: { viscosity: '5W-30', volumeMl: 4500, acea: 'A3/B4' },
      shops: [],
      price: { from: { state: 'empty', text: '' }, to: { state: 'empty', text: '' }, range: null },
    });
  });

  it('ignores each malformed selection on its own and keeps the others (AC 15)', () => {
    expect(
      parseCategoryListingQuery({ viscosidad: '5W-30', volumen: '4000', acea: ['c3', 'c2'] }).attributes,
    ).toEqual({ viscosity: null, volumeMl: 4000, acea: null });
    expect(parseCategoryListingQuery({ viscosidad: '5w-30', volumen: '4,5', acea: '' }).attributes).toEqual({
      viscosity: '5W-30',
      volumeMl: null,
      acea: null,
    });
  });

  it('does not read a parameter it does not own', () => {
    const query = parseCategoryListingQuery({ coche: 'seat-leon', q: 'aceite' } as Record<string, string>);
    expect(query).toEqual(parseCategoryListingQuery({}));
  });
});

describe('categoryPageArgs', () => {
  it('is always the eleven positional arguments of the loader, nulls explicit, so every caller shares one cache key', () => {
    const none = categoryPageArgs('aceite-de-motor', parseCategoryListingQuery({}), null);
    expect(none).toHaveLength(11);
    expect(none).toEqual(['aceite-de-motor', 1, null, 'price-asc', null, null, null, null, null, null, null]);
  });

  it('puts the page, brand, sort, vehicle, the three selections and the shops key in the loader order', () => {
    const query = parseCategoryListingQuery({
      pagina: '2',
      marca: 'mobil',
      orden: 'precio-desc',
      viscosidad: '10w-40',
      volumen: '5000',
      acea: 'c3',
      tienda: ['norauto', 'autodoc'],
    });
    expect(categoryPageArgs('aceite-de-motor', query, 7)).toEqual([
      'aceite-de-motor',
      2,
      'mobil',
      'price-desc',
      7,
      '10W-40',
      5000,
      'C3',
      'autodoc,norauto',
      null,
      null,
    ]);
  });

  it('gives one shops key for the same shops in any order, repeated or not (S19.12 AC 4)', () => {
    const key = (tienda: string | string[]) => categoryPageArgs('filtros', parseCategoryListingQuery({ tienda }), null)[8];
    expect(key(['b', 'a'])).toBe('a,b');
    expect(key(['a', 'b', 'a'])).toBe('a,b');
    expect(key('a')).toBe('a');
    expect(key(['!!', 'A'])).toBeNull();
  });

  it('gives the same tuple for a malformed parameter as for an absent one (AC 30)', () => {
    const clean = categoryPageArgs('aceite-de-motor', parseCategoryListingQuery({}), null);
    const dirty = categoryPageArgs(
      'aceite-de-motor',
      parseCategoryListingQuery({ viscosidad: '5W-30', volumen: '0', acea: ['c3', 'c3'], pagina: 'x' }),
      null,
    );
    expect(dirty).toEqual(clean);
  });
});

// S19.12 TT-5 (AC 1, 2, 4): `?tienda` names shops by slug, one or repeated; the parse is bounded and canonical.
describe('parseShopParam, shopsArg and shopsFromArg (S19.12)', () => {
  it('reads one value or a repeated one, and nothing from an absent one', () => {
    expect(parseShopParam(undefined)).toEqual([]);
    expect(parseShopParam('autodoc')).toEqual(['autodoc']);
    expect(parseShopParam(['norauto', 'autodoc'])).toEqual(['autodoc', 'norauto']);
  });

  it('counts a repeated value once and sorts by code unit, so any order gives one list (AC 4)', () => {
    expect(parseShopParam(['b-2', 'a', 'b-2', 'a1', 'a'])).toEqual(['a', 'a1', 'b-2']);
    expect(parseShopParam(['a1', 'b-2', 'a'])).toEqual(parseShopParam(['a', 'b-2', 'a1']));
  });

  it('drops a malformed value and keeps the others (the shop slug rule)', () => {
    const tooLong = 'a'.repeat(65);
    expect(parseShopParam(['', 'Autodoc', 'auto doc', 'auto--doc', '-auto', 'auto-', 'tienda_1', tooLong, 'ok-1'])).toEqual(['ok-1']);
    expect(parseShopParam('a'.repeat(64))).toEqual(['a'.repeat(64)]);
  });

  it('keeps at most MAX_SHOP_VALUES, the alphabetically first, applying the cap after the sort', () => {
    expect(MAX_SHOP_VALUES).toBe(32);
    const many = Array.from({ length: 40 }, (_, index) => `t${String(index).padStart(2, '0')}`).reverse();
    const read = parseShopParam(many);
    expect(read).toHaveLength(32);
    expect(read[0]).toBe('t00');
    expect(read[31]).toBe('t31');
  });

  it('joins the slugs into one stable key and reads it back', () => {
    expect(shopsArg([])).toBeNull();
    expect(shopsArg(['a'])).toBe('a');
    expect(shopsArg(['a', 'b-2'])).toBe('a,b-2');
    expect(shopsFromArg(null)).toEqual([]);
    expect(shopsFromArg('')).toEqual([]);
    for (const slugs of [['a'], ['a', 'b-2'], parseShopParam(['z', 'y', 'x'])]) {
      expect(shopsFromArg(shopsArg(slugs))).toEqual([...slugs]);
    }
  });

  it('is part of the one parse of a category query', () => {
    expect(parseCategoryListingQuery({ tienda: ['b', 'a', '!!'] }).shops).toEqual(['a', 'b']);
    expect(parseCategoryListingQuery({}).shops).toEqual([]);
  });
});
