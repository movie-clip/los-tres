import 'server-only';

import { errorCode } from '../error-code';
import { getPublicCategoryTree } from './category-tree';

export type FooterCategory = {
  /** categories.slug; link target /categoria/<slug>. Always well-formed. */
  slug: string;
  /** categories.name. Never empty. */
  name: string;
};

export type FooterCategoryGroup = FooterCategory & {
  /** The group's public categories in tree order. Empty array when none. */
  categories: FooterCategory[];
};

/**
 * The category list of the public footer (S20.3), a supplementary read: every
 * group and category of getPublicCategoryTree() (its visibility, never restated
 * here), in tree order, with no cap and no count. Never throws: a failed read
 * logs one fixed line with the code only and returns [], as an empty tree does.
 * [] draws no category list.
 */
export async function getFooterCategories(): Promise<FooterCategoryGroup[]> {
  try {
    return (await getPublicCategoryTree()).map(({ slug, name, children }) => ({
      slug,
      name,
      categories: children.map((child) => ({ slug: child.slug, name: child.name })),
    }));
  } catch (error) {
    const cause = typeof error === 'object' && error !== null ? (error as { cause?: unknown }).cause : undefined;
    console.error(`footer: categories failed (${errorCode(cause ?? error)})`);
    return [];
  }
}
