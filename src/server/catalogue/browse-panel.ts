// The browse panel of the empty pages (S20.8, D-E): the public category tree,
// capped. Pure: no server-only, no database. The reader is browse-tree.ts.

import type { CategoryTreeGroup } from './category-tree';

export const BROWSE_GROUP_CAP = 3;
export const BROWSE_CHIP_CAP = 8;

export type BrowsePanel = {
  /** 1 to 3 groups in tree order; each with 0 to 8 children in tree order. */
  groups: CategoryTreeGroup[];
  /** True when the tree held more than 3 groups. */
  more: boolean;
};

/** The first 3 groups with their first 8 children each; null for an empty tree. */
export function toBrowsePanel(tree: readonly CategoryTreeGroup[]): BrowsePanel | null {
  if (tree.length === 0) return null;
  return {
    groups: tree
      .slice(0, BROWSE_GROUP_CAP)
      .map((group) => ({ ...group, children: group.children.slice(0, BROWSE_CHIP_CAP) })),
    more: tree.length > BROWSE_GROUP_CAP,
  };
}
