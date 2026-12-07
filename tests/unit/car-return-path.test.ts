import { describe, expect, it } from 'vitest';

import { carLinks, parseReturnPath, returnPath } from '@/server/car/return-path';
import type { CarContext, SelectedVehicle } from '@/server/car/state';

// `volver` is user input (S5.7, C4, AC 18): the hostile table is the open-redirect guard.

describe('parseReturnPath: accepted', () => {
  it.each([
    ['/', '/'],
    ['/categoria/aceite-de-motor', '/categoria/aceite-de-motor'],
    ['/categoria/aceite?pagina=2&marca=bosch', '/categoria/aceite?pagina=2&marca=bosch'],
    ['/buscar?q=aceite+5w30', '/buscar?q=aceite+5w30'],
  ])('keeps %s', (raw, expected) => {
    expect(parseReturnPath(raw)).toBe(expected);
  });

  it('drops the fragment', () => {
    expect(parseReturnPath('/producto/x#ofertas')).toBe('/producto/x');
  });

  it('keeps a coche as given (returnPath replaces it later)', () => {
    expect(parseReturnPath('/categoria/f?coche=old-one')).toBe('/categoria/f?coche=old-one');
  });

  it('resolves dot segments that stay on the site', () => {
    expect(parseReturnPath('/a/../categoria/f')).toBe('/categoria/f');
  });

  it('accepts exactly 512 characters', () => {
    const value = `/${'a'.repeat(511)}`;
    expect(parseReturnPath(value)).toBe(value);
  });

  it('accepts a path that merely starts like a refused one', () => {
    expect(parseReturnPath('/mi-coche-viejo')).toBe('/mi-coche-viejo');
    expect(parseReturnPath('/goal')).toBe('/goal');
    expect(parseReturnPath('/apis')).toBe('/apis');
  });
});

describe('parseReturnPath: hostile table (AC 18)', () => {
  it.each([
    ['absent', undefined],
    ['empty', ''],
    ['a repeated parameter (array)', ['/a', '/b']],
    ['an array of one', ['/a']],
    ['an empty array', []],
    ['no leading slash', 'categoria/f'],
    ['an absolute URL', 'https://evil.example/'],
    ['a scheme-relative URL', '//evil.example'],
    ['a scheme-relative URL with path', '//evil.example/x'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a data URL', 'data:text/html,x'],
    ['slash backslash', '/\\evil.example'],
    ['a backslash later', '/a\\evil.example'],
    ['a space', '/a b'],
    ['a tab', '/a\tb'],
    ['a newline', '/a\nb'],
    ['a carriage return', '/a\rb'],
    ['a NUL', '/a\u0000b'],
    ['DEL', '/a\u007fb'],
    ['a leading space', ' /a'],
    ['dot slash slash', '/.//evil.example'],
    ['dot-dot with double slash', '/a/..//evil.example'],
    ['an encoded dot with double slash', '/.%2e//evil.example'],
    ['a longer dot-dot chain', '/a/b/../..//evil.example'],
    ['513 characters', `/${'a'.repeat(512)}`],
  ])('is null for %s', (_label, raw) => {
    expect(parseReturnPath(raw as string | string[] | undefined)).toBeNull();
  });

  it('never returns a path starting with two slashes', () => {
    for (const raw of ['/.//x', '/a/..//x', '/././/x', '/a/b/../..//x']) {
      const out = parseReturnPath(raw);
      expect(out === null || !out.startsWith('//')).toBe(true);
    }
  });

  it.each([
    ['the picker', '/mi-coche'],
    ['the picker with a query', '/mi-coche?marca=seat'],
    ['the picker through a dot segment', '/a/../mi-coche'],
    ['the click redirect', '/go/123'],
    ['the API', '/api/vehiculos'],
    ['the admin area', '/admin'],
    ['an admin page', '/admin/acceso'],
    ['an admin look-alike', '/administrador'],
    ['the click redirect through a dot segment', '/x/../go/1'],
  ])('is null for %s', (_label, raw) => {
    expect(parseReturnPath(raw)).toBeNull();
  });
});

describe('returnPath', () => {
  it('goes home when there is nowhere to return', () => {
    expect(returnPath(null, 'seat-leon')).toBe('/?coche=seat-leon');
  });

  it('appends coche last', () => {
    expect(returnPath('/categoria/f?pagina=2', 'seat-leon')).toBe('/categoria/f?pagina=2&coche=seat-leon');
  });

  it('replaces any coche already in the path, once and last', () => {
    expect(returnPath('/categoria/f?coche=old&pagina=2&coche=other', 'new-one')).toBe(
      '/categoria/f?pagina=2&coche=new-one',
    );
  });
});

// #517: volver and remove are the page's own built address (`ownPath`), never the raw request path the proxy
// forwarded in `car.path`. Every car below carries a raw path with a parameter no page reads, and a different own
// path, so a link built from `car.path` fails.
describe('carLinks', () => {
  const vehicle: SelectedVehicle = {
    id: 7,
    slug: 'seat-leon-iii-1-6-tdi',
    makeSlug: 'seat',
    modelSlug: 'seat-leon-iii',
    name: 'Seat León III 1.6 TDI',
    model: 'León',
    generation: 'III',
    powerCv: 105,
  };
  const RAW = '/categoria/aceite?foo=bar&pagina=02&marca=no-existe';
  const OWN = '/categoria/aceite?pagina=2';

  it('none: select returns to the own path, no change or remove', () => {
    const car: CarContext = { state: 'none', path: RAW };
    expect(carLinks(car, OWN)).toEqual({
      select: '/mi-coche?volver=%2Fcategoria%2Faceite%3Fpagina%3D2',
      change: null,
      remove: null,
    });
  });

  it('selected: volver is the own path with the car, change starts at the model step, remove is the coche-free own path', () => {
    const car: CarContext = { state: 'selected', vehicle, path: RAW };
    const volver = '%2Fcategoria%2Faceite%3Fpagina%3D2%26coche%3Dseat-leon-iii-1-6-tdi';
    expect(carLinks(car, OWN)).toEqual({
      select: `/mi-coche?volver=${volver}`,
      change: `/mi-coche?marca=seat&modelo=seat-leon-iii&volver=${volver}`,
      remove: '/categoria/aceite?pagina=2',
    });
  });

  it('selected with no own path: bare picker links and a home remove, whatever car.path holds', () => {
    const car: CarContext = { state: 'selected', vehicle, path: RAW };
    expect(carLinks(car, null)).toEqual({
      select: '/mi-coche',
      change: '/mi-coche?marca=seat&modelo=seat-leon-iii',
      remove: '/',
    });
  });

  it('selected with an own path and no car.path: the own path still travels', () => {
    const car: CarContext = { state: 'selected', vehicle, path: null };
    expect(carLinks(car, '/x').remove).toBe('/x');
    expect(carLinks(car, '/x').select).toBe('/mi-coche?volver=%2Fx%3Fcoche%3Dseat-leon-iii-1-6-tdi');
  });

  it('ignores car.path: a raw /x?foo=bar with own path /x gives volver /x', () => {
    const car: CarContext = { state: 'none', path: '/x?foo=bar' };
    const volver = new URL(carLinks(car, '/x').select, 'http://h.test').searchParams.get('volver');
    expect(volver).toBe('/x');
  });

  it.each<CarContext>([
    { state: 'unrecognised', raw: 'gone', path: RAW },
    { state: 'unrecognised', raw: null, path: RAW },
    { state: 'unavailable', path: RAW },
  ])('$state: volver is the own path with no car and there is no change or remove', (car) => {
    expect(carLinks(car, OWN)).toEqual({
      select: '/mi-coche?volver=%2Fcategoria%2Faceite%3Fpagina%3D2',
      change: null,
      remove: null,
    });
  });

  it('encodes a volver so it stays one parameter', () => {
    const car: CarContext = { state: 'none', path: null };
    const { select } = carLinks(car, '/buscar?q=a&b=c');
    expect(new URL(select, 'http://h.test').searchParams.get('volver')).toBe('/buscar?q=a&b=c');
  });

  it('round-trips: the select link volver parses back to the own path', () => {
    const car: CarContext = { state: 'none', path: RAW };
    const volver = new URL(carLinks(car, OWN).select, 'http://h.test').searchParams.get('volver');
    expect(parseReturnPath(volver ?? undefined)).toBe('/categoria/aceite?pagina=2');
  });

  it('round-trips with a car: the change link volver parses back to the own path with coche last', () => {
    const car: CarContext = { state: 'selected', vehicle, path: RAW };
    const volver = new URL(carLinks(car, OWN).change ?? '', 'http://h.test').searchParams.get('volver');
    expect(parseReturnPath(volver ?? undefined)).toBe('/categoria/aceite?pagina=2&coche=seat-leon-iii-1-6-tdi');
  });
});

// S15.5, AC 25: choosing a different car through the picker returns to the same engine-oil listing with every
// selection still in the URL. Since #517 the way back is the page's own built address (own-path.ts), in the
// builders' order; this pins that such an address, with the new car last, survives the way back.
describe('the way back to a filtered engine-oil listing (S15.5, AC 25)', () => {
  const vehicle: SelectedVehicle = {
    id: 7,
    slug: 'seat-leon-iii-1-6-tdi',
    makeSlug: 'seat',
    modelSlug: 'seat-leon-iii',
    name: 'Seat León III 1.6 TDI',
    model: 'León',
    generation: 'III',
    powerCv: 105,
  };
  const FILTERED =
    '/categoria/aceite-de-motor?marca=castrol&viscosidad=5w-30&volumen=4500&acea=a3-b4&orden=nombre&pagina=2';

  it('parses the filtered listing back whole, every parameter in its place', () => {
    expect(parseReturnPath(FILTERED)).toBe(FILTERED);
  });

  it('puts the chosen car last, once, after every selection (the picker sends the visitor back here)', () => {
    expect(returnPath(parseReturnPath(FILTERED), 'seat-ibiza')).toBe(`${FILTERED}&coche=seat-ibiza`);
    expect(returnPath(parseReturnPath(`${FILTERED}&coche=otro`), 'seat-ibiza')).toBe(`${FILTERED}&coche=seat-ibiza`);
  });

  it('carries the built filtered page in volver, with and without a selected car, whatever the raw request held', () => {
    const raw = `${FILTERED}&foo=bar`;
    const none = carLinks({ state: 'none', path: raw }, FILTERED);
    const volverNone = new URL(none.select, 'http://h.test').searchParams.get('volver');
    expect(volverNone).toBe(FILTERED);

    const selected = carLinks({ state: 'selected', vehicle, path: raw }, FILTERED);
    const volver = new URL(selected.change ?? '', 'http://h.test').searchParams.get('volver');
    expect(volver).toBe(`${FILTERED}&coche=seat-leon-iii-1-6-tdi`);
    expect(parseReturnPath(volver ?? undefined)).toBe(`${FILTERED}&coche=seat-leon-iii-1-6-tdi`);
    // The remove link is the built page, selections and all, with no car.
    expect(selected.remove).toBe(FILTERED);
  });

  it('keeps a built path with all three selections, a brand, a sort, page 2 and a car inside the length limit', () => {
    const longCar: SelectedVehicle = { ...vehicle, slug: 'b'.repeat(80) };
    const own = `/categoria/aceite-de-motor?marca=${'a'.repeat(64)}&viscosidad=25w-60&volumen=999999&acea=a9-b9&orden=precio-desc&pagina=2`;
    const links = carLinks({ state: 'selected', vehicle: longCar, path: null }, own);
    const volver = new URL(links.change ?? '', 'http://h.test').searchParams.get('volver');
    const expected = `${own}&coche=${'b'.repeat(80)}`;
    expect(expected.length).toBeLessThan(512);
    expect(volver).toBe(expected);
    expect(parseReturnPath(volver ?? undefined)).toBe(expected);
  });
});
