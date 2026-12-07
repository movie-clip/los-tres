import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { priceAge } from '@/server/catalogue/price-age';

import messages from '../../messages/es-ES.json';

// S19.13 T19.13.1 (ACs 29 to 31): the note's age of the oldest shown price, worked out from a fixed "now" given
// as an input (the rule reads no clock). Floor in each tier; the zone only matters when the date is written.

const NOW = new Date('2026-12-07T12:00:00Z');
const before = (ms: number) => new Date(NOW.getTime() - ms);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe('priceAge (AC 30)', () => {
  it.each([
    ['the same instant', 0],
    ['59 seconds', 59 * SECOND],
    ['one millisecond under a minute', MINUTE - 1],
  ])('%s ago reads now', (_case, ms) => {
    expect(priceAge(before(ms), NOW)).toEqual({ kind: 'now' });
  });

  it('a time ahead of the clock reads now, never a negative age', () => {
    expect(priceAge(new Date(NOW.getTime() + 5 * MINUTE), NOW)).toEqual({ kind: 'now' });
  });

  it.each([
    [MINUTE, 1],
    [35 * MINUTE + 59 * SECOND, 35],
    [HOUR - 1, 59],
  ])('%i ms ago reads %i minutes', (ms, count) => {
    expect(priceAge(before(ms), NOW)).toEqual({ kind: 'minutes', count });
  });

  it.each([
    [HOUR, 1],
    [2 * HOUR + 59 * MINUTE, 2],
    [23 * HOUR + 59 * MINUTE + 59 * SECOND, 23],
  ])('%i ms ago reads %i hours', (ms, count) => {
    expect(priceAge(before(ms), NOW)).toEqual({ kind: 'hours', count });
  });

  it('23 h 59 min is hours, 24 h is the date of the update', () => {
    expect(priceAge(before(24 * HOUR - MINUTE), NOW).kind).toBe('hours');
    const day = before(24 * HOUR);
    expect(priceAge(day, NOW)).toEqual({ kind: 'date', date: day });
  });

  it('days ago reads the date of the update itself', () => {
    const old = new Date('2026-12-03T09:30:00Z');
    expect(priceAge(old, NOW)).toEqual({ kind: 'date', date: old });
  });
});

describe('the age copy (ACs 29, 30)', () => {
  const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product', timeZone: 'Europe/Madrid' });

  it('writes the date in Europe/Madrid: an instant past 23:00Z on 2 Dec is 3 Dec in Spain', () => {
    expect(t('ageDate', { date: new Date('2026-12-02T23:30:00Z') })).toBe('el 3 dic 2026');
  });

  it('writes each tier as the spec words it', () => {
    expect(t('ageNow')).toBe('hace un momento');
    expect(t('ageMinutes', { count: 35 })).toBe('hace 35 min');
    expect(t('ageHours', { count: 2 })).toBe('hace 2 h');
  });

  it('writes the note in the plural for several lines and the singular for one, saying nothing of shipping', () => {
    expect(t('note', { count: 3, age: 'hace 2 h' })).toBe(
      'Precios con IVA, actualizados hace 2 h. Si compras tras pulsar un enlace, la tienda puede pagarnos una comisión. A ti no te cuesta nada más.',
    );
    expect(t('note', { count: 1, age: 'el 3 dic 2026' })).toBe(
      'Precio con IVA, actualizado el 3 dic 2026. Si compras tras pulsar un enlace, la tienda puede pagarnos una comisión. A ti no te cuesta nada más.',
    );
    expect(messages.Product.note).not.toMatch(/env[ií]o|stock|llega|entrega/i);
  });
});
