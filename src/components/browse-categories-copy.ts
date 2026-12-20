// The view of the browse panel of the empty pages (S20.8, D-E): finished strings and
// hrefs from the capped public tree. Pure: the panel and the car slug come in.

import { countArgs } from '@/i18n/count';
import type { BrowsePanel } from '@/server/catalogue/browse-panel';
import { categoryPath, withCar } from '@/server/catalogue/paths';

import type { BrowseCategoriesProps } from './BrowseCategories';

/** Home.productCount (with countArgs) and Home.departmentCategories ({name}). */
export type HomeTranslator = (
  key: 'productCount' | 'departmentCategories',
  values: Record<string, string | number>,
) => string;
/** Empty.browseHeading and Empty.browseAll. */
export type EmptyTranslator = (key: 'browseHeading' | 'browseAll') => string;

/** The panel's props: every group and chip links with the car; "Ver todo" only past the cap. */
export function browseCategoriesView(
  t: { home: HomeTranslator; empty: EmptyTranslator },
  panel: BrowsePanel,
  carSlug: string | null,
): BrowseCategoriesProps {
  return {
    heading: t.empty('browseHeading'),
    groups: panel.groups.map((group) => ({
      key: group.slug,
      href: withCar(categoryPath(group.slug), carSlug),
      name: group.name,
      count: t.home('productCount', countArgs(group.productCount)),
      chipsLabel: t.home('departmentCategories', { name: group.name }),
      chips: group.children.map((child) => ({
        key: child.slug,
        href: withCar(categoryPath(child.slug), carSlug),
        name: child.name,
      })),
    })),
    more: panel.more ? { href: withCar('/', carSlug), label: t.empty('browseAll') } : null,
  };
}
