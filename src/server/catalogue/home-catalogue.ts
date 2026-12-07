import 'server-only';

import { getPublicCategoryTree, type CategoryTreeGroup } from './category-tree';

// The backend/frontend contract for the home page's catalogue data (S17.4, S19.3 04-design § Contract C1).
// The home's one catalogue call: the category tree, unchanged, and the two figures of the subline, both
// derived from it. No SQL of its own and no read beyond the tree (S19.3 AC 51).

export type HomeFigures = {
  /**
   * Sum of productCount over every group of `tree`: the public products under every group the home
   * draws, each counted once (a product has one category; groups are disjoint subtrees). Equals the
   * sum of the counts on the department cards (S18.3 ACs 19, 20; S19.3 AC 10). A group the tree reader
   * drops (a malformed slug, a parent cycle) adds nothing (S18.3 D-18). Integer >= 1.
   */
  products: number;
  /** tree.length: the groups with a public product, one department card each (S19.3 AC 7). Integer >= 1. */
  groups: number;
};

export type HomeCatalogue = {
  /** getPublicCategoryTree(), unchanged. [] means the empty page (AC 33). */
  tree: CategoryTreeGroup[];
  /** null exactly when tree is []; never null otherwise. */
  figures: HomeFigures | null;
};

/**
 * Pure; exported for unit tests. `groups` are the tree's groups. null when there is no group; else
 * products is the sum of the groups' productCount and groups is their number.
 */
export function toHomeFigures(
  groups: ReadonlyArray<Pick<CategoryTreeGroup, 'productCount'>>,
): HomeFigures | null {
  if (groups.length === 0) return null;
  return {
    products: groups.reduce((sum, group) => sum + group.productCount, 0),
    groups: groups.length,
  };
}

/**
 * Runs getPublicCategoryTree() and nothing else. Takes no argument, so no figure can be car-filtered
 * (AC 29). No cache (AC 30) and no try/catch: a rejection reaches the page and its error boundary (AC 36).
 */
export async function getHomeCatalogue(): Promise<HomeCatalogue> {
  const tree = await getPublicCategoryTree();
  return { tree, figures: toHomeFigures(tree) };
}
