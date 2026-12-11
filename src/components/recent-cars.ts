// The recent cars seen through the picker tree (S19.9). Pure: no storage, no window.

import type { PickerMake } from '@/server/car/picker';

/** Every engine slug of the tree; an empty tree gives an empty set (which prunes nothing). */
export function knownCarSlugs(tree: readonly PickerMake[]): ReadonlySet<string> {
  const slugs = new Set<string>();
  for (const make of tree) for (const model of make.models) for (const engine of model.engines) slugs.add(engine.slug);
  return slugs;
}
