import { describe, expect, it } from 'vitest';

import {
  amountParamValue,
  formatAmountField,
  formatAmountShort,
  parseAmountToCents,
  parseDecimalToCents,
} from '@/server/money';

// S17.7 test target 2 (AC 2, 3, 4, 35; guardrail 4): the amounts of the price filter. A typed amount is read from
// its digits as whole cents, and written in three forms: the chip's, the field's echo and the link's.

describe('parseAmountToCents', () => {
  it.each([
    ['50', 5000],
    ['19,5', 1950],
    ['19.5', 1950],
    ['19,99', 1999],
    ['19.99', 1999],
    ['0,29', 29],
    ['040', 4000],
    ['0', 0],
    ['0,00', 0],
    ['  40 ', 4000],
    ['999999,99', 99999999],
  ])('reads %j as %i cents', (text, cents) => {
    expect(parseAmountToCents(text)).toBe(cents);
  });

  it.each(['', ' ', 'abc', '-5', '+5', '25 €', '1.200', '12,345', '1,2,3', ',5', '5,', '1000000', '1 2', '1e3', '١٢'])(
    'refuses %j',
    (text) => {
      expect(parseAmountToCents(text)).toBeNull();
    },
  );

  it('leaves the importer\'s parser as it was: zero refused, seven digits read', () => {
    expect(parseDecimalToCents('0')).toBeNull();
    expect(parseDecimalToCents('0,00')).toBeNull();
    expect(parseDecimalToCents('1000000')).toBe(100000000);
  });
});

describe('the three written forms of an amount', () => {
  it.each([
    [0, '0', '0', '0'],
    [5, '0,05', '0,05', '0.05'],
    [5000, '50', '50', '50'],
    [1950, '19,50', '19,50', '19.50'],
    [100000, '1.000', '1000', '1000'],
    [123450, '1.234,50', '1234,50', '1234.50'],
    [99999999, '999.999,99', '999999,99', '999999.99'],
  ])('writes %i cents as %s on a chip, %s in a field and %s in a link', (cents, short, field, param) => {
    expect(formatAmountShort(cents)).toBe(short);
    expect(formatAmountField(cents)).toBe(field);
    expect(amountParamValue(cents)).toBe(param);
  });

  it('gives back the same whole cents from the field form and the link form', () => {
    for (const cents of [0, 1, 29, 100, 110, 435, 1999, 5000, 123450, 99999999]) {
      expect(parseAmountToCents(formatAmountField(cents)), String(cents)).toBe(cents);
      expect(parseAmountToCents(amountParamValue(cents)), String(cents)).toBe(cents);
    }
  });

  it.each([-1, 1.5, Number.NaN])('refuses %s', (cents) => {
    for (const write of [formatAmountShort, formatAmountField, amountParamValue]) expect(() => write(cents)).toThrow(RangeError);
  });
});
