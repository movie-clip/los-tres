import 'server-only';

import { errorCode } from '../error-code';
import { type BrowsePanel, toBrowsePanel } from './browse-panel';
import { getPublicCategoryTree } from './category-tree';

/**
 * The browse panel of the empty pages (S20.8, D-E), a supplementary read: the
 * public tree of getPublicCategoryTree() (its visibility, never restated here),
 * capped by toBrowsePanel. Never throws: a failed read logs one fixed line with
 * the code only and returns null, as an empty tree does. Null draws no panel.
 */
export async function getBrowsePanel(): Promise<BrowsePanel | null> {
  try {
    return toBrowsePanel(await getPublicCategoryTree());
  } catch (error) {
    const cause = typeof error === 'object' && error !== null ? (error as { cause?: unknown }).cause : undefined;
    console.error(`browse: tree failed (${errorCode(cause ?? error)})`);
    return null;
  }
}
