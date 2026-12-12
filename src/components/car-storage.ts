// The browser's memory of the recent cars (S5.7 D4, S19.9). Client only: it touches
// `localStorage` and nothing else. No cookie, no server storage, no log, and the only
// value ever written is vehicle slugs and commas (guardrail 5). Every access is wrapped:
// a browser that refuses storage, or a throwing one, behaves as an empty one and the
// picker still works through the URL.
//
// Stored form under the one key: up to four distinct slugs, newest first, joined by
// commas. A leading comma means no car is selected; otherwise the first is the selected
// car, the one the header restores. Today's bare slug is the one-car-selected form.

/** The one storage key. It names no site: a visitor can read it in devtools. */
export const CAR_STORAGE_KEY = 'mi-coche';

/** The most cars the list holds. */
export const RECENT_CARS_MAX = 4;

// Same shape as the server's slug check (a component never imports src/server).
const SLUG_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SLUG_MAX_LENGTH = 120;

/** Whether `value` is shaped like a vehicle slug. Shape only: the server decides if it is a car. */
export function isSlugShaped(value: string): boolean {
  return value.length <= SLUG_MAX_LENGTH && SLUG_FORMAT.test(value);
}

export type StoredCars = { readonly cars: readonly string[]; readonly selected: string | null };

/** No cars: the server snapshot, and what an empty, invalid or refused storage reads as. */
export const NO_CARS: StoredCars = Object.freeze({ cars: Object.freeze([]) as readonly string[], selected: null });

const listeners = new Set<() => void>();
let cached: { raw: string; value: StoredCars } | null = null;

/** The list in `raw`, or null when it is not exactly the stored form. Nothing is repaired. */
function parse(raw: string): StoredCars | null {
  const noneSelected = raw.startsWith(',');
  const cars = (noneSelected ? raw.slice(1) : raw).split(',');
  if (cars.length > RECENT_CARS_MAX) return null;
  if (!cars.every(isSlugShaped)) return null;
  if (new Set(cars).size !== cars.length) return null;
  return Object.freeze({ cars: Object.freeze(cars), selected: noneSelected ? null : cars[0] });
}

function serialise(cars: readonly string[], selected: boolean): string {
  return `${selected ? '' : ','}${cars.join(',')}`;
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** Drops slugs outside a non-empty `known`, except `keep`. Absent or empty `known` drops nothing. */
function prune(cars: readonly string[], known: ReadonlySet<string> | undefined, keep?: string): string[] {
  if (known === undefined || known.size === 0) return [...cars];
  return cars.filter((slug) => slug === keep || known.has(slug));
}

/** Writes the list; an empty list removes the key. A refusing storage is ignored. */
function write(cars: readonly string[], selected: boolean): void {
  try {
    if (cars.length === 0) window.localStorage.removeItem(CAR_STORAGE_KEY);
    else window.localStorage.setItem(CAR_STORAGE_KEY, serialise(cars, selected));
  } catch {
    // Nothing to do: the car lives in the URL for this visit.
  }
  notify();
}

/**
 * The stored list. An invalid value is cleared and reads as NO_CARS. Returns the same
 * object while the raw value is unchanged (a `useSyncExternalStore` snapshot).
 */
export function readStoredCars(): StoredCars {
  try {
    const raw = window.localStorage.getItem(CAR_STORAGE_KEY);
    if (raw === null) return NO_CARS;
    if (cached !== null && cached.raw === raw) return cached.value;
    const value = parse(raw);
    if (value === null) {
      window.localStorage.removeItem(CAR_STORAGE_KEY);
      return NO_CARS;
    }
    cached = { raw, value };
    return value;
  } catch {
    return NO_CARS;
  }
}

/** The car to restore: the selected car of the list, or null. */
export function readStoredCar(): string | null {
  return readStoredCars().selected;
}

/** A pick: the slug goes first and is selected, held once, at most four kept; prunes by `known`. */
export function storeCar(slug: string, known?: ReadonlySet<string>): void {
  if (!isSlugShaped(slug)) return;
  const others = prune(readStoredCars().cars, known, slug).filter((held) => held !== slug);
  write([slug, ...others].slice(0, RECENT_CARS_MAX), true);
}

/** Forgets one car in place; if it was the stored selected car, none is selected after. Prunes by `known`. */
export function forgetCar(slug: string, known?: ReadonlySet<string>): void {
  const stored = readStoredCars();
  const cars = prune(stored.cars, known).filter((held) => held !== slug);
  const selected = stored.selected !== null && stored.selected !== slug && cars[0] === stored.selected;
  write(cars, selected);
}

/** Forgets the selected car ("Quitar", the x of the address chip): removes it and leaves none selected. Prunes by `known`. */
export function forgetSelectedCar(slug: string, known?: ReadonlySet<string>): void {
  const cars = prune(readStoredCars().cars, known).filter((held) => held !== slug);
  write(cars, false);
}

/** The header's unknown-car clear (S19.9 AC 17): forgets that car only, and writes nothing when it is not held. */
export function forgetUnrecognisedCar(slug: string | null, known?: ReadonlySet<string>): void {
  if (slug !== null && readStoredCars().cars.includes(slug)) forgetCar(slug, known);
}

/** Same-tab change notification for `useSyncExternalStore`; returns the unsubscribe. */
export function subscribeStoredCars(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
