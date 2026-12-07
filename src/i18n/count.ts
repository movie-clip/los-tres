// The one count writer of the public listings (US-19.5 AC 34, 36; 05-design § C2). Pure: no server-only, no
// next-intl, so a page and a component may both import it.
import { LOCALE } from './locale';

// es-ES leaves four digits ungrouped ("1291") unless asked; a count is grouped from four digits ("1.291").
const format = new Intl.NumberFormat(LOCALE, { useGrouping: 'always' });

/** A count as es-ES text, grouped from four digits: 999 -> "999", 1000 -> "1.000", 12345 -> "12.345". */
export function formatCount(count: number): string {
  return format.format(count);
}

/**
 * The two ICU arguments of a count message: the raw number picks the plural, the text prints. The message's
 * `one` branch keeps `#`; its `other` branch prints `{countText}`.
 */
export function countArgs(count: number): { count: number; countText: string } {
  return { count, countText: formatCount(count) };
}
