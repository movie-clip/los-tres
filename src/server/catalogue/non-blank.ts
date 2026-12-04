// The catalogue readers' one trim-to-null rule for optional product text. Pure:
// no db, no `server-only`, no import, so unit tests import it.

/** Trimmed text, or null when the value is null or blank. */
export function nonBlank(value: string | null): string | null {
  return value?.trim() || null;
}
