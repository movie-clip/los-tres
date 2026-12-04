import 'server-only';

import { cache } from 'react';

import { getCarContext } from '../car/context';
import { selectedVehicleId } from '../car/state';
import { toSearchParamsShape } from './missing-page';
import { resolveOwnPath } from './own-path';
import { loadCategoryPage, loadSearchPage } from './page-loads';

/**
 * This request's page's own address (#517), once per request, or null when the
 * proxy forwarded no path. Parsed from the forwarded path (`x-car-path`, through
 * getCarContext) with the page's own parsers, and read through the page's own cached
 * loaders, so it adds no database read. Kept apart from page-loads.ts so the pages
 * do not import missing-page.ts.
 */
export const getOwnPath = cache(async (): Promise<string | null> => {
  const car = await getCarContext();
  if (car.path === null) return null;
  const queryAt = car.path.indexOf('?');
  const pathname = queryAt === -1 ? car.path : car.path.slice(0, queryAt);
  const query = toSearchParamsShape(new URLSearchParams(queryAt === -1 ? '' : car.path.slice(queryAt + 1)));
  return resolveOwnPath(pathname, query, selectedVehicleId(car), {
    category: loadCategoryPage,
    search: loadSearchPage,
  });
});
