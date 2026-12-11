// The recent cars seen through the picker tree (S19.9). Pure: no storage, no window.

import type { PickerMake } from '@/server/car/picker';

/** Every engine slug of the tree; an empty tree gives an empty set (which prunes nothing). */
export function knownCarSlugs(tree: readonly PickerMake[]): ReadonlySet<string> {
  const slugs = new Set<string>();
  for (const make of tree) for (const model of make.models) for (const engine of model.engines) slugs.add(engine.slug);
  return slugs;
}

/** One chip of the row: the labels as the tree holds them, and the tile's two letters. */
export type RecentCarChip = { slug: string; make: string; model: string; engine: string; letters: string };

/** The tile letters: the first two characters of the make, in es-ES capitals; a shorter make gives what it has. */
export function tileLetters(make: string): string {
  return [...make].slice(0, 2).join('').toLocaleUpperCase('es-ES');
}

/** The stored order kept; a slug the tree misses gets no chip; an empty tree gives none. */
export function recentCarChips(slugs: readonly string[], tree: readonly PickerMake[]): RecentCarChip[] {
  const bySlug = new Map<string, RecentCarChip>();
  for (const make of tree) {
    for (const model of make.models) {
      for (const engine of model.engines) {
        bySlug.set(engine.slug, {
          slug: engine.slug,
          make: make.label,
          model: model.label,
          engine: engine.label,
          letters: tileLetters(make.label),
        });
      }
    }
  }
  return slugs.flatMap((slug) => {
    const chip = bySlug.get(slug);
    return chip === undefined ? [] : [chip];
  });
}

export type HomeCarView = 'row' | 'line' | 'select';

/** D-24: chips draw the row; no chips and a car in the address draw today's car line; else the select block. */
export function homeCarView(chipCount: number, hasAddressCar: boolean): HomeCarView {
  if (chipCount > 0) return 'row';
  return hasAddressCar ? 'line' : 'select';
}

export type CarSlots = Partial<Record<'make' | 'model' | 'engine' | 'car', string>>;

/** Fills {make}, {model}, {engine} and {car} in one pass: a value holding a placeholder is never expanded. */
export function fillCarSlots(template: string, values: CarSlots): string {
  return template.replace(/\{(make|model|engine|car)\}/g, (whole, name: keyof CarSlots) => values[name] ?? whole);
}
