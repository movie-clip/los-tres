import { describe, expect, it } from 'vitest';

import { ACEA_SEQUENCES, FILTER_ATTRIBUTES, VISCOSITY_GRADES } from '@/server/category-attributes';
import { NO_ATTRIBUTE_SELECTION, type AttributeSelection } from '@/server/catalogue/category-query';
import {
  EMPTY_ATTRIBUTE_FACETS,
  buildFilterGroups,
  type AttributeFacets,
  type CategoryFilterGroup,
} from '@/server/catalogue/filter-groups';

// S15.5 (05-design § Group, option and count rules; D-5, D-9): the pure assembly of the filter groups from the
// facets read. No database: the read hands it values and counts under the other two groups' selections, and
// this decides which groups draw, which options they offer, in what order, with what label and which selection
// each link carries.

const facets = (over: Partial<AttributeFacets> = {}): AttributeFacets => ({
  viscosity: [],
  volume: [],
  acea: [],
  leftOutCount: 0,
  ...over,
});
const select = (over: Partial<AttributeSelection>): AttributeSelection => ({ ...NO_ATTRIBUTE_SELECTION, ...over });
const groupOf = (filter: ReturnType<typeof buildFilterGroups>, key: CategoryFilterGroup['key']) =>
  filter.groups.find((group) => group.key === key);
const valuesOf = (group: CategoryFilterGroup | undefined) => group?.options.map((option) => option.value);

describe('which groups draw (AC 1, AC 2, AC 3, D-5)', () => {
  it('draws no group from no facets, and the empty facets constant is that', () => {
    expect(buildFilterGroups(EMPTY_ATTRIBUTE_FACETS, NO_ATTRIBUTE_SELECTION)).toEqual({
      groups: [],
      selection: NO_ATTRIBUTE_SELECTION,
      activeKeys: [],
      leftOutCount: 0,
    });
  });

  it('draws a group whose listed set holds two or more values, and only those', () => {
    const filter = buildFilterGroups(
      facets({
        viscosity: [{ value: '5W-30', count: 3 }],
        volume: [
          { value: 4000, count: 2 },
          { value: 5000, count: 1 },
        ],
        acea: [],
      }),
      NO_ATTRIBUTE_SELECTION,
    );
    expect(filter.groups.map((group) => group.key)).toEqual(['volume']);
  });

  it('draws the three groups in the order viscosity, volume, ACEA and no other attribute', () => {
    const two = [
      { value: 'A3/B4', count: 1 },
      { value: 'C3', count: 1 },
    ];
    const filter = buildFilterGroups(
      facets({
        acea: two,
        volume: [
          { value: 4000, count: 1 },
          { value: 5000, count: 1 },
        ],
        viscosity: [
          { value: '5W-30', count: 1 },
          { value: '10W-40', count: 1 },
        ],
      }),
      NO_ATTRIBUTE_SELECTION,
    );
    expect(filter.groups.map((group) => group.key)).toEqual(['viscosity', 'volume', 'acea']);
    expect(filter.groups.map((group) => group.key)).toEqual([...FILTER_ATTRIBUTES]);
  });

  it('counts a group with two values whose options all count zero as drawn, with no option but the all chip (D-9)', () => {
    const filter = buildFilterGroups(
      facets({
        viscosity: [
          { value: '5W-30', count: 0 },
          { value: '10W-40', count: 0 },
        ],
      }),
      NO_ATTRIBUTE_SELECTION,
    );
    const group = groupOf(filter, 'viscosity');
    expect(group).toBeDefined();
    expect(group?.options).toEqual([]);
    expect(group?.selected).toBeNull();
  });

  it('draws a group with one value while it holds a selection, and offers that selection (A-4, AC 35)', () => {
    const filter = buildFilterGroups(
      facets({ viscosity: [{ value: '5W-30', count: 3 }] }),
      select({ viscosity: '5W-30' }),
    );
    const group = groupOf(filter, 'viscosity');
    expect(valuesOf(group)).toEqual(['5w-30']);
    expect(group?.selected?.selected).toBe(true);
  });

  it('draws a group with no value at all while it holds a selection, with the selected option at zero', () => {
    const filter = buildFilterGroups(facets(), select({ volumeMl: 4000 }));
    const group = groupOf(filter, 'volume');
    expect(group?.options).toHaveLength(1);
    expect(group?.options[0]).toMatchObject({ value: '4000', label: '4\u00a0L', count: 0, selected: true });
    expect(group?.selected).toBe(group?.options[0]);
  });

  it('does not let a selection in one group draw another group that holds one value', () => {
    const filter = buildFilterGroups(
      facets({
        viscosity: [
          { value: '5W-30', count: 2 },
          { value: '10W-40', count: 1 },
        ],
        acea: [{ value: 'C3', count: 3 }],
      }),
      select({ viscosity: '5W-30' }),
    );
    expect(filter.groups.map((group) => group.key)).toEqual(['viscosity']);
  });
});

describe('options: order, labels and URL values (AC 40, AC 41)', () => {
  it('orders the viscosity options by the closed set, whatever order the read gives', () => {
    const shuffled = ['15W-40', '0W-20', '10W-40', '5W-30'].map((value) => ({ value, count: 1 }));
    const group = groupOf(buildFilterGroups(facets({ viscosity: shuffled }), NO_ATTRIBUTE_SELECTION), 'viscosity');
    const rank = (value: string) => VISCOSITY_GRADES.indexOf(value as (typeof VISCOSITY_GRADES)[number]);
    expect(group?.options.map((option) => option.label)).toEqual(['0W-20', '5W-30', '10W-40', '15W-40']);
    const ranks = (group?.options ?? []).map((option) => rank(option.label));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('orders the ACEA options by the closed set, not alphabetically', () => {
    const shuffled = ['C5', 'A3/B4', 'C2', 'A5/B5', 'C3'].map((value) => ({ value, count: 1 }));
    const group = groupOf(buildFilterGroups(facets({ acea: shuffled }), NO_ATTRIBUTE_SELECTION), 'acea');
    const tokens = ACEA_SEQUENCES.map((sequence) => sequence.token as string);
    const expected = tokens.filter((token) => ['C5', 'A3/B4', 'C2', 'A5/B5', 'C3'].includes(token));
    expect(group?.options.map((option) => option.label)).toEqual(expected);
  });

  it('orders the volume options ascending by number, not as text', () => {
    const shuffled = [10_000, 999, 4500, 1000, 5000].map((value) => ({ value, count: 1 }));
    const group = groupOf(buildFilterGroups(facets({ volume: shuffled }), NO_ATTRIBUTE_SELECTION), 'volume');
    expect(group?.options.map((option) => option.value)).toEqual(['999', '1000', '4500', '5000', '10000']);
  });

  it('writes the exact written values, never a band (D-9)', () => {
    const group = groupOf(
      buildFilterGroups(
        facets({
          volume: [
            { value: 4000, count: 1 },
            { value: 4500, count: 1 },
            { value: 1000, count: 1 },
            { value: 5000, count: 1 },
          ],
        }),
        NO_ATTRIBUTE_SELECTION,
      ),
      'volume',
    );
    expect(group?.options.map((option) => option.label)).toEqual(['1\u00a0L', '4\u00a0L', '4,5\u00a0L', '5\u00a0L']);
    expect(group?.options.map((option) => option.value)).toEqual(['1000', '4000', '4500', '5000']);
  });

  it('gives each option its URL value (lower case) beside its written label', () => {
    const filter = buildFilterGroups(
      facets({
        viscosity: [
          { value: '5W-30', count: 1 },
          { value: '10W-40', count: 1 },
        ],
        acea: [
          { value: 'A3/B4', count: 1 },
          { value: 'C3', count: 1 },
        ],
      }),
      NO_ATTRIBUTE_SELECTION,
    );
    expect(groupOf(filter, 'viscosity')?.options.map((o) => [o.value, o.label])).toEqual([
      ['5w-30', '5W-30'],
      ['10w-40', '10W-40'],
    ]);
    expect(groupOf(filter, 'acea')?.options.map((o) => [o.value, o.label])).toEqual([
      ['a3-b4', 'A3/B4'],
      ['c3', 'C3'],
    ]);
  });

  it('never gives an option an empty label or a duplicate value inside its group', () => {
    const filter = buildFilterGroups(
      facets({
        viscosity: [
          { value: '5W-30', count: 1 },
          { value: '10W-40', count: 2 },
        ],
        volume: [
          { value: 4000, count: 1 },
          { value: 5000, count: 2 },
        ],
      }),
      select({ viscosity: '5W-30' }),
    );
    for (const group of filter.groups) {
      const values = group.options.map((option) => option.value);
      expect(new Set(values).size).toBe(values.length);
      for (const option of group.options) expect(option.label).not.toBe('');
    }
  });

  it('keeps each count as the read gave it: an ACEA product counts under each token, so counts are not summed (AC 33)', () => {
    const group = groupOf(
      buildFilterGroups(
        facets({
          acea: [
            { value: 'A3/B4', count: 3 },
            { value: 'C3', count: 3 },
          ],
        }),
        NO_ATTRIBUTE_SELECTION,
      ),
      'acea',
    );
    expect(group?.options.map((option) => option.count)).toEqual([3, 3]);
  });
});

describe('zero options and the selected option (AC 34, AC 35)', () => {
  const base = facets({
    viscosity: [
      { value: '0W-20', count: 0 },
      { value: '5W-30', count: 3 },
      { value: '10W-40', count: 1 },
    ],
  });

  it('drops an option that counts zero when it is not selected', () => {
    const group = groupOf(buildFilterGroups(base, NO_ATTRIBUTE_SELECTION), 'viscosity');
    expect(valuesOf(group)).toEqual(['5w-30', '10w-40']);
  });

  it('keeps the selected option at zero so it can be cleared', () => {
    const group = groupOf(buildFilterGroups(base, select({ viscosity: '0W-20' })), 'viscosity');
    expect(valuesOf(group)).toEqual(['0w-20', '5w-30', '10w-40']);
    expect(group?.options[0]).toMatchObject({ count: 0, selected: true });
  });

  it('adds a selected value the read never saw, at zero and in its closed-set place', () => {
    const group = groupOf(buildFilterGroups(base, select({ viscosity: '15W-40' })), 'viscosity');
    expect(valuesOf(group)).toEqual(['5w-30', '10w-40', '15w-40']);
    expect(group?.selected).toMatchObject({ value: '15w-40', label: '15W-40', count: 0 });
  });

  it('puts a selected value outside the closed set last, as written', () => {
    const group = groupOf(buildFilterGroups(base, select({ viscosity: '7W-99' })), 'viscosity');
    expect(valuesOf(group)).toEqual(['5w-30', '10w-40', '7w-99']);
    expect(group?.options.at(-1)).toMatchObject({ label: '7W-99', count: 0, selected: true });
  });

  it('puts a selected ACEA token outside the closed set last, and a selected volume in numeric place', () => {
    const filter = buildFilterGroups(
      facets({
        acea: [
          { value: 'A3/B4', count: 1 },
          { value: 'C3', count: 1 },
        ],
        volume: [
          { value: 4000, count: 1 },
          { value: 5000, count: 1 },
        ],
      }),
      select({ acea: 'C9', volumeMl: 4500 }),
    );
    expect(valuesOf(groupOf(filter, 'acea'))).toEqual(['a3-b4', 'c3', 'c9']);
    expect(valuesOf(groupOf(filter, 'volume'))).toEqual(['4000', '4500', '5000']);
  });

  it('marks exactly one option selected, the group selected field names it, and unselected groups have none', () => {
    const filter = buildFilterGroups(
      facets({
        viscosity: [
          { value: '5W-30', count: 2 },
          { value: '10W-40', count: 1 },
        ],
        volume: [
          { value: 4000, count: 1 },
          { value: 5000, count: 1 },
        ],
      }),
      select({ viscosity: '10W-40' }),
    );
    const viscosity = groupOf(filter, 'viscosity');
    expect(viscosity?.options.filter((option) => option.selected)).toHaveLength(1);
    expect(viscosity?.selected?.value).toBe('10w-40');
    const volume = groupOf(filter, 'volume');
    expect(volume?.selected).toBeNull();
    expect(volume?.options.some((option) => option.selected)).toBe(false);
  });
});

describe('the selection each link carries (D-5, AC 19, AC 20)', () => {
  const world = facets({
    viscosity: [
      { value: '5W-30', count: 2 },
      { value: '10W-40', count: 1 },
    ],
    volume: [
      { value: 4000, count: 1 },
      { value: 5000, count: 1 },
    ],
    acea: [
      { value: 'A3/B4', count: 1 },
      { value: 'C3', count: 1 },
    ],
  });

  it('sets the option value in an unselected option, keeping the other two groups', () => {
    const selection = select({ volumeMl: 4000, acea: 'C3' });
    const filter = buildFilterGroups(world, selection);
    const option = groupOf(filter, 'viscosity')?.options.find((candidate) => candidate.label === '10W-40');
    expect(option?.selection).toEqual({ viscosity: '10W-40', volumeMl: 4000, acea: 'C3' });
  });

  it('replaces the group value when another option of the same group is chosen', () => {
    const filter = buildFilterGroups(world, select({ viscosity: '5W-30', volumeMl: 5000 }));
    const other = groupOf(filter, 'viscosity')?.options.find((candidate) => !candidate.selected);
    expect(other?.selection).toEqual({ viscosity: '10W-40', volumeMl: 5000, acea: null });
  });

  it('clears the group in the selected option and keeps the other two (AC 20)', () => {
    const selection = select({ viscosity: '5W-30', volumeMl: 4000, acea: 'A3/B4' });
    const filter = buildFilterGroups(world, selection);
    expect(groupOf(filter, 'viscosity')?.selected?.selection).toEqual({ viscosity: null, volumeMl: 4000, acea: 'A3/B4' });
    expect(groupOf(filter, 'volume')?.selected?.selection).toEqual({ viscosity: '5W-30', volumeMl: null, acea: 'A3/B4' });
    expect(groupOf(filter, 'acea')?.selected?.selection).toEqual({ viscosity: '5W-30', volumeMl: 4000, acea: null });
  });

  it('gives each group its cleared selection: the current one without its own value', () => {
    const selection = select({ viscosity: '5W-30', volumeMl: 4000 });
    const filter = buildFilterGroups(world, selection);
    expect(groupOf(filter, 'viscosity')?.cleared).toEqual({ viscosity: null, volumeMl: 4000, acea: null });
    expect(groupOf(filter, 'volume')?.cleared).toEqual({ viscosity: '5W-30', volumeMl: null, acea: null });
    // A group with no selection is cleared to the selection as it stands.
    expect(groupOf(filter, 'acea')?.cleared).toEqual(selection);
  });

  it('does not change the selection it was given, and echoes it', () => {
    const selection = Object.freeze(select({ viscosity: '5W-30' })) as AttributeSelection;
    const filter = buildFilterGroups(world, selection);
    expect(filter.selection).toEqual({ viscosity: '5W-30', volumeMl: null, acea: null });
    expect(selection).toEqual({ viscosity: '5W-30', volumeMl: null, acea: null });
  });
});

describe('the active keys and the left-out count (AC 46, AC 47)', () => {
  const world = facets({
    viscosity: [
      { value: '5W-30', count: 2 },
      { value: '10W-40', count: 1 },
    ],
    leftOutCount: 12,
  });

  it('lists the active keys in group order, whatever the selection was built in', () => {
    expect(buildFilterGroups(world, select({ acea: 'C3', viscosity: '5W-30' })).activeKeys).toEqual(['viscosity', 'acea']);
    expect(buildFilterGroups(world, select({ acea: 'C3', volumeMl: 4000, viscosity: '5W-30' })).activeKeys).toEqual([
      'viscosity',
      'volume',
      'acea',
    ]);
    expect(buildFilterGroups(world, select({ volumeMl: 4000 })).activeKeys).toEqual(['volume']);
  });

  it('reports the read left-out count with a selection', () => {
    expect(buildFilterGroups(world, select({ viscosity: '5W-30' })).leftOutCount).toBe(12);
  });

  it('reports zero with no selection, whatever the read held, so no note can be drawn from it', () => {
    const filter = buildFilterGroups(world, NO_ATTRIBUTE_SELECTION);
    expect(filter.activeKeys).toEqual([]);
    expect(filter.leftOutCount).toBe(0);
  });
});
