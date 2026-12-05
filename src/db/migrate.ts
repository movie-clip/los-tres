import path from 'node:path';

import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { ensureStartingCategoryTree } from './category-tree';
import type { Database } from './client';
import { ensureVehicleCatalogue } from './vehicle-catalogue';

/**
 * Applies every pending migration in src/db/migrations, relative to the
 * working directory (the repo root on the host, /app in the image), then
 * creates the starting category tree when the table is empty (S18.1) and makes
 * the vehicle list exist (S5.5). Applying twice is a no-op: the tree step
 * writes nothing once any category exists, and the list is an upsert, so the
 * same rows keep their ids; a vehicle that left the list is flagged retired,
 * never deleted. Imports no `server-only` and no client, so the test global
 * setup calls this same function on its own database.
 */
export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'src/db/migrations') });
  await ensureStartingCategoryTree(db);
  await ensureVehicleCatalogue(db);
}
