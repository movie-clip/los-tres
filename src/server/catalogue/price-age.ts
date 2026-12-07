// The age of a shown price (S19.13, 06-design § Price age; AC 30). Pure: no clock, "now" is an input read
// once per request by the page. Elapsed time only; Europe/Madrid applies when the page writes a date.

export type PriceAge =
  | { kind: 'now' }
  | { kind: 'minutes'; count: number }
  | { kind: 'hours'; count: number }
  | { kind: 'date'; date: Date };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Floors each tier; a time ahead of the clock reads as now, never as a negative age. */
export function priceAge(updatedAt: Date, now: Date): PriceAge {
  const elapsed = now.getTime() - updatedAt.getTime();
  if (elapsed < MINUTE_MS) return { kind: 'now' };
  if (elapsed < HOUR_MS) return { kind: 'minutes', count: Math.floor(elapsed / MINUTE_MS) };
  if (elapsed < DAY_MS) return { kind: 'hours', count: Math.floor(elapsed / HOUR_MS) };
  return { kind: 'date', date: updatedAt };
}
