import path from 'node:path';

import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { ensureStartingCategoryTree } from './category-tree';
import type { Database } from './client';
import { sealPlainFeedAddresses, type SealFeedAddress } from './feed-addresses';
import { ensureVehicleCatalogue } from './vehicle-catalogue';

/**
 * Applies every pending migration in src/db/migrations, relative to the
 * working directory (the repo root on the host, /app in the image), then
 * creates the starting category tree when the table is empty (S18.1), makes
 * the vehicle list exist (S5.5) and seals every feed address still stored in
 * plain text (US-10.3). Applying twice is a no-op: the tree step writes nothing
 * once any category exists, the list is an upsert, so the same rows keep their
 * ids (a vehicle that left the list is flagged retired, never deleted), and a
 * sealed address is not plain.
 *
 * The sealing is handed in and comes last, so nothing can fail between its
 * commit and the count the caller prints. Without it a plain address is an
 * error, never left in place. Imports no `server-only` and no client, so the
 * test global setup calls this same function on its own database.
 */
export async function runMigrations(
  db: Database,
  options: { sealFeedAddress?: SealFeedAddress } = {},
): Promise<{ sealedFeedAddresses: number }> {
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'src/db/migrations') });
  await ensureStartingCategoryTree(db);
  await ensureVehicleCatalogue(db);
  return { sealedFeedAddresses: await sealPlainFeedAddresses(db, options.sealFeedAddress) };
}
