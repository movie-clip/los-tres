import 'server-only';

import { cache } from 'react';

import { getPublicCategoryPage } from './category-page';
import { getPublicSearchPage } from './search-page';

// The one cached read of each listing page per request (#517). The page, its
// generateMetadata and the chrome's own address (current-own-path.ts) all call these
// instances with the same positional primitives, so React cache() shares one read
// between them. There is no other cache() of either reader.

/** getPublicCategoryPage, once per request for one argument tuple (categoryPageArgs). */
export const loadCategoryPage = cache(getPublicCategoryPage);

/**
 * getPublicSearchPage, once per request for one argument tuple. Always called with the six of
 * searchPageArgs: cache() keys on the number of arguments too (S17.8).
 */
export const loadSearchPage = cache(getPublicSearchPage);
