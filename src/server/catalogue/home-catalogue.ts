import 'server-only';

import { getPublicCategoryTree, type CategoryTreeGroup } from './category-tree';
import { countPublicShops } from './shop-count';

// The backend/frontend contract for the home page's catalogue data (S17.4,
// 06-design § Contract). The home's one catalogue call: the category tree,
// unchanged, and the two figures. No SQL of its own.

/** The fewest shops for which the home draws the shops figure (D-2). */
export const SHOPS_FIGURE_MIN = 2;

export type HomeFigures = {
  /**
   * Sum of productCount over every group of `tree`: the public products under every group the home
   * draws, each counted once (a product has one category; groups are disjoint subtrees). Equals the
   * sum of the counts beside the group links (S18.3 ACs 19, 20). A group the tree reader drops (a
   * malformed slug, a parent cycle) adds nothing (S18.3 D-18). Integer >= 1.
   */
  products: number;
  /** countPublicShops() when >= SHOPS_FIGURE_MIN, else null: the figure is not drawn (AC 26, 27). */
  shops: number | null;
};

export type HomeCatalogue = {
  /** getPublicCategoryTree(), unchanged. [] means the empty page (AC 33). */
  tree: CategoryTreeGroup[];
  /** null exactly when tree is []; never null otherwise. */
  figures: HomeFigures | null;
};

/**
 * Pure; exported for unit tests. `groups` are the tree's groups, `shopCount`
 * is countPublicShops(). null when there is no group; else products is the
 * sum of the groups' productCount; shops null below SHOPS_FIGURE_MIN.
 */
export function toHomeFigures(
  groups: ReadonlyArray<Pick<CategoryTreeGroup, 'productCount'>>,
  shopCount: number,
): HomeFigures | null {
  if (groups.length === 0) return null;
  return {
    products: groups.reduce((sum, group) => sum + group.productCount, 0),
    shops: shopCount >= SHOPS_FIGURE_MIN ? shopCount : null,
  };
}

/**
 * Runs getPublicCategoryTree() and countPublicShops() in parallel. Takes no
 * argument, so no figure can be car-filtered (AC 29). No cache (AC 30) and no
 * try/catch: a rejection reaches the page and its error boundary (AC 36).
 */
export async function getHomeCatalogue(): Promise<HomeCatalogue> {
  const [tree, shopCount] = await Promise.all([getPublicCategoryTree(), countPublicShops()]);
  return { tree, figures: toHomeFigures(tree, shopCount) };
}
