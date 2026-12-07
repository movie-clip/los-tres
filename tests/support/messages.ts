// Helpers that turn a message-file string into what the page shows, so an e2e
// asserts the copy through messages/es-ES.json and never a literal.

/** Replaces U+00A0 with a plain space (es-ES prices put U+00A0 before the euro sign). */
export function normaliseSpaces(text: string): string {
  return text.replace(/ /g, ' ');
}

/**
 * Renders `{count, plural, one {# x} other {# xs}}` for `count` (only `one` and `other`). A branch may hold
 * `{countText}` (S19.5 C2), filled with the count grouped from four digits ("1.291"); `#` is written as ICU
 * writes it in es-ES, grouped only from five digits.
 */
export function icuPlural(message: string, count: number): string {
  const branch = (name: 'one' | 'other'): string | undefined => {
    const start = new RegExp(`${name}\\s*\\{`).exec(message);
    if (start === null) return undefined;
    // The branch ends at the brace that closes its own, so a nested `{countText}` stays inside it.
    let depth = 0;
    for (let index = start.index + start[0].length - 1; index < message.length; index += 1) {
      if (message[index] === '{') depth += 1;
      else if (message[index] === '}') depth -= 1;
      if (depth === 0) return message.slice(start.index + start[0].length, index);
    }
    return undefined;
  };
  const chosen = (count === 1 ? branch('one') : branch('other')) ?? branch('other');
  if (chosen === undefined) throw new Error('message has no plural branch');
  return chosen
    .replace(/\{countText\}/g, new Intl.NumberFormat('es-ES', { useGrouping: 'always' }).format(count))
    .replace(/#/g, new Intl.NumberFormat('es-ES').format(count));
}

/**
 * A regular expression for a message with one `{date, date, medium}`
 * placeholder, for example "Precio actualizado el 17 oct 2026". The date
 * itself changes per run, so only its shape is pinned.
 */
export function dateMessagePattern(message: string): RegExp {
  const [before, after] = message.split(/\{date, date, medium\}/);
  if (before === undefined || after === undefined) {
    throw new Error('message has no {date, date, medium} placeholder');
  }
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escape(before)}\\d{1,2} [\\p{L}]{3,5}\\.? \\d{4}${escape(after)}$`, 'u');
}
