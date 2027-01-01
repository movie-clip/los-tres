// The year of the public footer (S20.3 AC 64). Pure: it reads no clock, the caller passes the instant.
import { LOCALE, TIME_ZONE } from './locale';

const format = new Intl.DateTimeFormat(LOCALE, { year: 'numeric', timeZone: TIME_ZONE });

/** The year of an instant in Europe/Madrid, as text ("2027"), so a message never groups it as a number ("2.027"). */
export function yearInMadrid(now: Date): string {
  return format.format(now);
}
