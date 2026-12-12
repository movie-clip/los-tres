import { afterEach, describe, expect, it, vi } from 'vitest';

import { CAR_STORAGE_KEY } from '@/components/car-storage';
import { FOCUS_KEY, forgetAddressCar, hrefWithCar, pickCar } from '@/components/car-pick';

// S17.4 D-H: the one pick path of the public site. The header car control and the home car action both
// call `pickCar`, so a car chosen from the home is stored as one chosen from the header (AC 11, 19).
// `window` is stubbed in node; the browser round trip is journeys J4 and J6 of the e2e.

const SLUG = 'seat-leon-iii-2012-2020-1-6-tdi-105cv';
const OTHER = 'marca-b-modelo-2-motor-2';

type Stub = {
  store: Map<string, string>;
  calls: string[];
  replaceState: ReturnType<typeof vi.fn>;
  reload: ReturnType<typeof vi.fn>;
  assign: ReturnType<typeof vi.fn>;
};

/** A window at `url` with working storage and a history whose `replaceState`, `reload` and `assign` are recorded in call order. */
function stubWindow(url: string, state: unknown = null, throwingStorage = false, initial: Record<string, string> = {}): Stub {
  const location = new URL(url, 'http://site.invalid');
  const store = new Map<string, string>(Object.entries(initial));
  const calls: string[] = [];
  const replaceState = vi.fn(() => void calls.push('replaceState'));
  const reload = vi.fn(() => void calls.push('reload'));
  const assign = vi.fn(() => void calls.push('assign'));
  vi.stubGlobal('window', {
    location: { pathname: location.pathname, search: location.search, hash: location.hash, reload, assign },
    history: { state, replaceState },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (throwingStorage) throw new Error('storage refused');
        calls.push('setItem');
        store.set(key, value);
      },
      removeItem: (key: string) => void store.delete(key),
    },
  });
  return { store, calls, replaceState, reload, assign };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('hrefWithCar', () => {
  it('puts the car last on a page with no query', () => {
    stubWindow('/');
    expect(hrefWithCar(SLUG)).toBe(`/?coche=${SLUG}`);
  });

  it('keeps every other parameter and the fragment, and puts the car after them', () => {
    stubWindow('/buscar?q=filtro&orden=name#resultados');
    expect(hrefWithCar(SLUG)).toBe(`/buscar?q=filtro&orden=name&coche=${SLUG}#resultados`);
  });

  it('replaces a car already in the address, so the car appears once and last', () => {
    stubWindow('/categoria/aceite-de-motor?coche=otro-coche&marca=bosch');
    expect(hrefWithCar(SLUG)).toBe(`/categoria/aceite-de-motor?marca=bosch&coche=${SLUG}`);
  });

  it('drops a car written with an escaped name and a repeated car', () => {
    stubWindow('/?co%63he=uno&coche=dos&x=1');
    expect(hrefWithCar(SLUG)).toBe(`/?x=1&coche=${SLUG}`);
  });
});

describe('pickCar', () => {
  it('stores the slug only, under the one key, then replaces the entry and reloads in that order', () => {
    const win = stubWindow('/?x=1#a', { previous: true });
    pickCar(SLUG);
    expect([...win.store]).toEqual([[CAR_STORAGE_KEY, SLUG]]);
    expect(win.replaceState).toHaveBeenCalledTimes(1);
    expect(win.reload).toHaveBeenCalledTimes(1);
    expect(win.calls).toEqual(['setItem', 'replaceState', 'reload']);
  });

  it('puts the car in the address and the focus request in the history entry, keeping the old state', () => {
    const win = stubWindow('/?x=1#a', { previous: true });
    pickCar(SLUG);
    expect(win.replaceState).toHaveBeenCalledWith({ previous: true, [FOCUS_KEY]: 'car' }, '', `/?x=1&coche=${SLUG}#a`);
  });

  it('works when the history entry has no state', () => {
    const win = stubWindow('/', null);
    pickCar(SLUG);
    expect(win.replaceState).toHaveBeenCalledWith({ [FOCUS_KEY]: 'car' }, '', `/?coche=${SLUG}`);
  });

  it('over a stored car, stores the picked car first and keeps the other second (S19.9 row 6)', () => {
    const win = stubWindow('/', null, false, { [CAR_STORAGE_KEY]: OTHER });
    pickCar(SLUG);
    expect([...win.store]).toEqual([[CAR_STORAGE_KEY, `${SLUG},${OTHER}`]]);
    expect(win.calls).toEqual(['setItem', 'replaceState', 'reload']);
  });

  it('passes known through: a stored car outside it is dropped (S19.9 row 6)', () => {
    const win = stubWindow('/', null, false, { [CAR_STORAGE_KEY]: OTHER });
    pickCar(SLUG, new Set([SLUG]));
    expect([...win.store]).toEqual([[CAR_STORAGE_KEY, SLUG]]);
  });

  it('still puts the car in the address and reloads when the browser refuses storage', () => {
    const win = stubWindow('/', null, true);
    pickCar(SLUG);
    expect(win.store.size).toBe(0);
    expect(win.replaceState).toHaveBeenCalledWith({ [FOCUS_KEY]: 'car' }, '', `/?coche=${SLUG}`);
    expect(win.reload).toHaveBeenCalledTimes(1);
  });
});

describe('forgetAddressCar (S19.9 AC 15, D-34)', () => {
  it('forgets only the address car, with none selected after, and loads the Quitar address without coche or fragment', () => {
    const win = stubWindow(`/?q=x&coche=${SLUG}#frag`, null, false, { [CAR_STORAGE_KEY]: `${OTHER},${SLUG}` });

    expect(forgetAddressCar(OTHER, SLUG, '/?q=x')).toBe(false);
    expect([...win.store]).toEqual([[CAR_STORAGE_KEY, `${OTHER},${SLUG}`]]);
    expect(win.assign).not.toHaveBeenCalled();

    expect(forgetAddressCar(SLUG, SLUG, '/?q=x')).toBe(true);
    expect([...win.store]).toEqual([[CAR_STORAGE_KEY, `,${OTHER}`]]);
    expect(win.assign).toHaveBeenCalledTimes(1);
    expect(win.assign).toHaveBeenCalledWith('/?q=x');
  });
});
