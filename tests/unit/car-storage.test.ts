import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CAR_STORAGE_KEY,
  NO_CARS,
  RECENT_CARS_MAX,
  forgetCar,
  forgetSelectedCar,
  forgetUnrecognisedCar,
  isSlugShaped,
  readStoredCar,
  readStoredCars,
  storeCar,
  subscribeStoredCars,
} from '@/components/car-storage';

// M1 (#339), S19.9 (#583): the browser's memory of the recent cars, with `window.localStorage` stubbed in node.
// The value under the one key is comma-separated slugs, newest first, at most four; a leading comma means
// none is selected (06-design.md § Stored value form). The e2e journey J6 keeps the round trip in a real browser.
// Every slug here is invented.

const SLUG = 'seat-leon-iii-2012-2020-1-6-tdi-105cv';
const A = 'marca-a-modelo-1-motor-1';
const B = 'marca-b-modelo-2-motor-2';
const C = 'marca-c-modelo-3-motor-3';
const D = 'marca-d-modelo-4-motor-4';
const E = 'marca-e-modelo-5-motor-5';

type Store = Map<string, string>;

/** A working storage over a map. The map is returned so a test can read what the code left. */
function stubStorage(initial: Record<string, string> = {}): Store {
  const store: Store = new Map(Object.entries(initial));
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  });
  return store;
}

/** A storage whose chosen methods throw, as a browser that refuses storage does. */
function stubThrowing(throwing: ('getItem' | 'setItem' | 'removeItem')[], stored: string | null = null): void {
  const fail = () => {
    throw new Error('storage refused');
  };
  vi.stubGlobal('window', {
    localStorage: {
      getItem: throwing.includes('getItem') ? fail : () => stored,
      setItem: throwing.includes('setItem') ? fail : () => undefined,
      removeItem: throwing.includes('removeItem') ? fail : () => undefined,
    },
  });
}

function stubUnreachable(): void {
  vi.stubGlobal('window', {
    get localStorage(): never {
      throw new Error('access denied');
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('car-storage: forms on read (S19.9 row 2)', () => {
  it('reads NO_CARS when nothing is stored', () => {
    stubStorage();
    expect(readStoredCars()).toBe(NO_CARS);
    expect(NO_CARS).toEqual({ cars: [], selected: null });
    expect(readStoredCar()).toBeNull();
  });

  it("reads today's bare slug as one selected car and leaves it stored (AC 8)", () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: SLUG });
    expect(readStoredCars()).toEqual({ cars: [SLUG], selected: SLUG });
    expect(readStoredCar()).toBe(SLUG);
    expect(store.get(CAR_STORAGE_KEY)).toBe(SLUG);
  });

  it("keeps today's car second after a pick", () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: SLUG });
    storeCar(A);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${A},${SLUG}`);
    expect(readStoredCars()).toEqual({ cars: [A, SLUG], selected: A });
  });

  it('reads a list with the first car selected', () => {
    stubStorage({ [CAR_STORAGE_KEY]: `${A},${B},${C}` });
    expect(readStoredCars()).toEqual({ cars: [A, B, C], selected: A });
  });

  it('reads a leading comma as none selected', () => {
    stubStorage({ [CAR_STORAGE_KEY]: `,${A},${B}` });
    expect(readStoredCars()).toEqual({ cars: [A, B], selected: null });
    expect(readStoredCar()).toBeNull();
  });

  it.each([
    '',
    ',',
    `${A},,${B}`,
    `${A},${A}`,
    `${A},${B},${C},${D},${E}`,
    'Seat León',
    `${A},`,
    'SEAT LEON',
    '../etc/passwd',
    '<script>x()</script>',
    'a--b',
    `a${'-b'.repeat(100)}`,
  ])('clears an invalid value (%j) and reads NO_CARS, other keys kept', (value) => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: value, 'otra-clave': 'valor' });
    expect(readStoredCars()).toBe(NO_CARS);
    expect(store.has(CAR_STORAGE_KEY)).toBe(false);
    expect(store.get('otra-clave')).toBe('valor');
  });

  it('names the key "mi-coche" and no site', () => {
    expect(CAR_STORAGE_KEY).toBe('mi-coche');
  });
});

describe('car-storage: list rules (S19.9 row 1)', () => {
  it('puts a pick first and selects it, storing only slugs and commas', () => {
    const store = stubStorage();
    storeCar(A);
    expect([...store.entries()]).toEqual([[CAR_STORAGE_KEY, A]]);
    storeCar(B);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${B},${A}`);
    expect(readStoredCars()).toEqual({ cars: [B, A], selected: B });
  });

  it('moves a held car to the front and never holds it twice', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `,${A},${B},${C}` });
    storeCar(C);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${C},${A},${B}`);
  });

  it('caps the list at four: a fifth pick drops the last', () => {
    expect(RECENT_CARS_MAX).toBe(4);
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${D},${C},${B},${A}` });
    storeCar(E);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${E},${D},${C},${B}`);
  });

  it('returns the same object for two reads of an unchanged value', () => {
    stubStorage({ [CAR_STORAGE_KEY]: `${A},${B}` });
    const first = readStoredCars();
    expect(readStoredCars()).toBe(first);
    storeCar(C);
    expect(readStoredCars()).not.toBe(first);
  });

  it('notifies a subscriber on a write, and not after it unsubscribes', () => {
    stubStorage();
    const listener = vi.fn();
    const unsubscribe = subscribeStoredCars(listener);
    storeCar(A);
    expect(listener).toHaveBeenCalledTimes(1);
    forgetCar(A);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    storeCar(B);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('refuses a pick that is not slug-shaped and stores nothing', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: A });
    storeCar('Not A Slug');
    expect(store.get(CAR_STORAGE_KEY)).toBe(A);
  });
});

describe('car-storage: retired slugs (S19.9 row 4)', () => {
  it('drops stored slugs outside a non-empty known set, keeping the picked one', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${A},${B},${C}` });
    storeCar(D, new Set([B]));
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${D},${B}`);
  });

  it('drops nothing when known is absent or empty', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${A},${B}` });
    storeCar(C);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${C},${A},${B}`);
    storeCar(D, new Set());
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${D},${C},${A},${B}`);
  });

  it('prunes on a forget too', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${A},${B},${C}` });
    forgetCar(C, new Set([A]));
    expect(store.get(CAR_STORAGE_KEY)).toBe(A);
  });
});

describe('car-storage: forgets (S19.9 row 5)', () => {
  it('forgetting a car that is not selected keeps the selection and the order', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${A},${B},${C}` });
    forgetCar(B);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${A},${C}`);
    expect(readStoredCar()).toBe(A);
  });

  it('forgetting with none selected keeps none selected', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `,${A},${B}` });
    forgetCar(B);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`,${A}`);
  });

  it('forgetCar of the stored selected car leaves none selected and the others kept', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${A},${B},${C}` });
    forgetCar(A);
    expect(readStoredCar()).toBeNull();
    expect(store.get(CAR_STORAGE_KEY)).toBe(`,${B},${C}`);
  });

  it('forgetSelectedCar of any car leaves none selected and the others kept', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${A},${B},${C}` });
    forgetSelectedCar(B);
    expect(readStoredCar()).toBeNull();
    expect(readStoredCars()).toEqual({ cars: [A, C], selected: null });
    expect(store.get(CAR_STORAGE_KEY)).toBe(`,${A},${C}`);
  });

  it('forgetting the last car removes the key and keeps otra-clave', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: SLUG, 'otra-clave': 'valor' });
    forgetSelectedCar(SLUG);
    expect(store.has(CAR_STORAGE_KEY)).toBe(false);
    expect(store.get('otra-clave')).toBe('valor');
    const second = stubStorage({ [CAR_STORAGE_KEY]: `,${A}`, 'otra-clave': 'valor' });
    forgetCar(A);
    expect([...second.entries()]).toEqual([['otra-clave', 'valor']]);
  });

  it('a forget of a car not held removes nothing', () => {
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${A},${B}` });
    forgetCar(C);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${A},${B}`);
  });
});

describe('car-storage: the unknown-car clear (S19.9 AC 17)', () => {
  it('forgets the unrecognised car only, and writes nothing when it is not held', () => {
    const known = new Set([A, B]);
    const R = 'marca-r-retirado-9-motor-9';
    const O = 'marca-o-otro-8-motor-8';
    const store = stubStorage({ [CAR_STORAGE_KEY]: `${R},${A},${O}` });

    forgetUnrecognisedCar(null, known);
    forgetUnrecognisedCar(C, known);
    expect(store.get(CAR_STORAGE_KEY)).toBe(`${R},${A},${O}`);

    forgetUnrecognisedCar(R, known);
    expect(readStoredCars()).toEqual({ cars: [A], selected: null });
  });
});

describe('car-storage: storage refused (S19.9 row 3)', () => {
  it('reads NO_CARS when getItem throws', () => {
    stubThrowing(['getItem']);
    expect(readStoredCars()).toBe(NO_CARS);
    expect(readStoredCar()).toBeNull();
  });

  it('reads NO_CARS when clearing a bad value throws', () => {
    stubThrowing(['removeItem'], 'NOT A SLUG');
    expect(readStoredCars()).toBe(NO_CARS);
  });

  it('reads NO_CARS when localStorage itself is not reachable', () => {
    stubUnreachable();
    expect(readStoredCars()).toBe(NO_CARS);
    expect(readStoredCar()).toBeNull();
  });

  it.each([[['getItem']], [['setItem']], [['removeItem']], [['getItem', 'setItem', 'removeItem']]] as const)(
    'no write throws when %j throws',
    (throwing) => {
      stubThrowing([...throwing], A);
      expect(() => storeCar(B)).not.toThrow();
      expect(() => forgetCar(A)).not.toThrow();
      expect(() => forgetSelectedCar(A)).not.toThrow();
    },
  );

  it('no write throws when localStorage is not reachable', () => {
    stubUnreachable();
    expect(() => storeCar(A)).not.toThrow();
    expect(() => forgetCar(A)).not.toThrow();
    expect(() => forgetSelectedCar(A)).not.toThrow();
    expect(() => subscribeStoredCars(() => undefined)()).not.toThrow();
  });
});

describe('car-storage: slug shape (M1)', () => {
  it('accepts a slug and refuses one past 120 characters', () => {
    expect(isSlugShaped(SLUG)).toBe(true);
    expect(isSlugShaped('a'.repeat(120))).toBe(true);
    expect(isSlugShaped('a'.repeat(121))).toBe(false);
  });
});
