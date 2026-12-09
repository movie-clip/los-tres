import { GENERIC_ILLUSTRATION, ILLUSTRATION_KEYS, type IllustrationKey } from './CategoryIllustration';
import type { CompareOil, CompareRecord } from './compare-view';

/**
 * S19.7: the pick store (04-design § Pick store). One list per category in the tab's sessionStorage, under
 * `comparar:<categorySlug>`, as `{"v":1,"picks":[CompareRecord, ...]}` in tick order, at most three. Pure over an
 * injected storage; only CompareProvider names the browser's storage. Nothing about the visitor is stored.
 */

export const COMPARE_MAX = 3;

export type PickStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function compareStorageKey(categorySlug: string): string {
  return `comparar:${categorySlug}`;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GO_HREF = /^\/go\/[1-9][0-9]{0,8}$/;

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isStringOrNull = (value: unknown): value is string | null => value === null || isString(value);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function oilOf(value: unknown): CompareOil | null | undefined {
  if (value === null) return null;
  if (!isObject(value)) return undefined;
  const perLitreText = value.perLitreText;
  const approvals = value.approvals;
  const perLitreOk =
    perLitreText === null ||
    (isObject(perLitreText) && isString(perLitreText.text) && isString(perLitreText.spoken));
  const approvalsOk =
    approvals === null || (Array.isArray(approvals) && approvals.length > 0 && approvals.every(isString));
  const perLitreCents = value.perLitreCents;
  const centsOk =
    perLitreCents === null ||
    (typeof perLitreCents === 'number' && Number.isSafeInteger(perLitreCents) && perLitreCents >= 0);
  if (
    !perLitreOk ||
    !approvalsOk ||
    !centsOk ||
    !isStringOrNull(value.volumeText) ||
    !isStringOrNull(value.viscosity) ||
    !isStringOrNull(value.aceaText) ||
    !isStringOrNull(value.oilTypeText) ||
    !isStringOrNull(value.approvalsCountText)
  ) {
    return undefined;
  }
  return {
    volumeText: value.volumeText,
    perLitreCents: perLitreCents as number | null,
    perLitreText: perLitreText === null ? null : { text: perLitreText.text as string, spoken: perLitreText.spoken as string },
    viscosity: value.viscosity,
    aceaText: value.aceaText,
    oilTypeText: value.oilTypeText,
    approvals: approvals === null ? null : [...(approvals as string[])],
    approvalsCountText: value.approvalsCountText,
  };
}

function illustrationOf(value: unknown): IllustrationKey {
  return (ILLUSTRATION_KEYS as readonly unknown[]).includes(value) ? (value as IllustrationKey) : GENERIC_ILLUSTRATION;
}

/** A stored pick checked field by field; undefined when any field fails. */
function pickOf(value: unknown): CompareRecord | undefined {
  if (!isObject(value)) return undefined;
  const oil = oilOf(value.oil);
  if (
    oil === undefined ||
    !isString(value.slug) ||
    !SLUG.test(value.slug) ||
    !isString(value.title) ||
    !isStringOrNull(value.brand) ||
    !isCount(value.priceCents) ||
    !isString(value.priceText) ||
    !isString(value.shopName) ||
    !isString(value.goHref) ||
    !GO_HREF.test(value.goHref) ||
    !isCount(value.shopCount) ||
    !isString(value.shopCountText)
  ) {
    return undefined;
  }
  return {
    slug: value.slug,
    title: value.title,
    brand: value.brand,
    illustration: illustrationOf(value.illustration),
    priceCents: value.priceCents,
    priceText: value.priceText,
    shopName: value.shopName,
    goHref: value.goHref,
    shopCount: value.shopCount,
    shopCountText: value.shopCountText,
    oil,
  };
}

/**
 * The category's picks: a throw, no value, a JSON error, an unknown `v` or any bad pick read as none; a valid list
 * longer than three reads as its first three (AC 14).
 */
export function readPicks(storage: PickStorage, categorySlug: string): CompareRecord[] {
  let parsed: unknown;
  try {
    const text = storage.getItem(compareStorageKey(categorySlug));
    if (text === null) return [];
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isObject(parsed) || parsed.v !== 1 || !Array.isArray(parsed.picks)) return [];
  const picks: CompareRecord[] = [];
  for (const raw of parsed.picks.slice(0, COMPARE_MAX)) {
    const pick = pickOf(raw);
    if (pick === undefined || picks.some((held) => held.slug === pick.slug)) return [];
    picks.push(pick);
  }
  return picks;
}

/** Writes the list; an empty list removes the key; a storage that throws is ignored (AC 15). */
export function writePicks(storage: PickStorage, categorySlug: string, picks: readonly CompareRecord[]): void {
  try {
    const key = compareStorageKey(categorySlug);
    if (picks.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify({ v: 1, picks: picks.slice(0, COMPARE_MAX) }));
  } catch {
    // Refused storage: the picks live in memory for this page only, and nothing is said.
  }
}

/** Removes a held pick, else adds the record at the end while fewer than three are held. */
export function togglePick(picks: readonly CompareRecord[], record: CompareRecord): CompareRecord[] {
  if (picks.some((pick) => pick.slug === record.slug)) return removePick(picks, record.slug);
  return picks.length >= COMPARE_MAX ? [...picks] : [...picks, record];
}

export function removePick(picks: readonly CompareRecord[], slug: string): CompareRecord[] {
  return picks.filter((pick) => pick.slug !== slug);
}

/** Each pick on this page takes the page's record (AC 17); an off-list pick stays as stored (AC 16). */
export function refreshPicks(picks: readonly CompareRecord[], records: readonly CompareRecord[]): CompareRecord[] {
  return picks.map((pick) => records.find((record) => record.slug === pick.slug) ?? pick);
}

/** Picks with no card on this page. */
export function offListCount(picks: readonly CompareRecord[], records: readonly CompareRecord[]): number {
  return picks.filter((pick) => !records.some((record) => record.slug === pick.slug)).length;
}
