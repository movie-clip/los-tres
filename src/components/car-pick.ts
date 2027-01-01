// The one pick path of the public site (S5.7, S17.4 D-H): the header car control and the
// home car action both call `pickCar`. Browser only: every function reads `window` or `document`, so
// call them from an event handler or an effect, never during render.

import { forgetSelectedCar, storeCar } from './car-storage';

/** The key in `history.state` that asks the next load to focus the header's car change control. */
export const FOCUS_KEY = 'carFocus';

/** The id of the header's car change control, on its link form and its button form alike (S20.3). */
export const CAR_CHANGE_ID = 'header-car-change';

/**
 * Focuses the header's car change control. False when the page draws none (no car, or the
 * picker page), so the caller can choose its own target.
 */
export function focusHeaderCarChange(): boolean {
  const control = document.getElementById(CAR_CHANGE_ID);
  if (control === null) return false;
  control.focus();
  return true;
}

function queryParamName(part: string): string {
  const raw = part.split('=')[0].replace(/\+/g, ' ');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The current page address with `coche` set once, last; every other parameter and the fragment kept. */
export function hrefWithCar(slug: string): string {
  const { pathname, search, hash } = window.location;
  const kept = search
    .replace(/^\?/, '')
    .split('&')
    .filter((part) => part !== '' && queryParamName(part) !== 'coche');
  kept.push(`coche=${slug}`);
  return `${pathname}?${kept.join('&')}${hash}`;
}

/**
 * A car chosen in the picker dialog: put it first in the stored recent cars (pruned by
 * `known` when given), put the car in the address (with the focus key in the history entry)
 * and reload, so the header and the page are rendered again with the car. A full document
 * load, never a soft navigation.
 */
export function pickCar(slug: string, known?: ReadonlySet<string>): void {
  storeCar(slug, known);
  const state = window.history.state as Record<string, unknown> | null;
  window.history.replaceState({ ...state, [FOCUS_KEY]: 'car' }, '', hrefWithCar(slug));
  window.location.reload();
}

/**
 * The x of the address car does what the header's "×" does (S19.9 AC 15, D-34): when `slug` is the
 * address car, forget it with none selected after and load `remove`, the page's own address
 * without `coche` (the fragment is not carried), and return true. Any other slug: nothing, false.
 */
export function forgetAddressCar(
  slug: string,
  addressSlug: string | null,
  remove: string | null,
  known?: ReadonlySet<string>,
): boolean {
  if (slug !== addressSlug) return false;
  forgetSelectedCar(slug, known);
  window.location.assign(remove ?? '/');
  return true;
}
