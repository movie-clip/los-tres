import { sql } from 'drizzle-orm';

import type { Database } from './client';
import type { FilterSet } from './filter-sets';
import { categories } from './schema';

/**
 * The starting data of the category tree (S18.1, decision 0019): one group and
 * five categories, created only on a database whose `categories` table is
 * empty. After that the tree is data the admin edits, and no code rewrites
 * these rows. The constant keeps its name and values because the shipped
 * addresses (`/categoria/<slug>`) and tests read it; it is not the tree as it
 * stands in a database. A unit test pins the whole constant on purpose. Each
 * child carries its filter set (S18.4): the starting data of an empty database,
 * where migration 0013 has no row to update. The root gets the store's default.
 */
export const FIXED_CATEGORY_TREE = {
  slug: 'mantenimiento-del-coche',
  name: 'Mantenimiento del coche',
  position: 0,
  children: [
    { slug: 'aceite-de-motor', name: 'Aceite de motor', position: 0, filterSet: 'engine_oil' },
    { slug: 'filtros-de-aceite', name: 'Filtros de aceite', position: 1, filterSet: 'none' },
    { slug: 'filtros-de-aire', name: 'Filtros de aire', position: 2, filterSet: 'none' },
    { slug: 'filtros-de-combustible', name: 'Filtros de combustible', position: 3, filterSet: 'none' },
    { slug: 'filtros-de-habitaculo', name: 'Filtros de habitáculo', position: 4, filterSet: 'none' },
  ],
} as const satisfies {
  slug: string;
  name: string;
  position: number;
  children: readonly { slug: string; name: string; position: number; filterSet: FilterSet }[];
};

export type FixedCategorySlug =
  | typeof FIXED_CATEGORY_TREE.slug
  | (typeof FIXED_CATEGORY_TREE.children)[number]['slug'];

/**
 * Creates the starting tree on an empty `categories` table, and does nothing on
 * a table that holds any row (S18.1 R7, ACs 41 to 43). One transaction under
 * the table lock every tree writer takes, so the emptiness check and the
 * inserts cannot interleave with an admin write. The root is inserted before
 * its children, so a fresh database numbers the six 1 to 6. Insert only: it
 * never updates or deletes a category. Imports no `server-only` and no client:
 * `runMigrations` calls it on every start path.
 */
export async function ensureStartingCategoryTree(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${categories} in share row exclusive mode`);
    const held = await tx.select({ id: categories.id }).from(categories).limit(1);
    if (held.length > 0) return;

    const root = FIXED_CATEGORY_TREE;
    const [rootRow] = await tx
      .insert(categories)
      .values({ slug: root.slug, name: root.name, parentId: null, position: root.position })
      .returning({ id: categories.id });
    for (const child of root.children) {
      await tx
        .insert(categories)
        .values({
          slug: child.slug,
          name: child.name,
          parentId: rootRow.id,
          position: child.position,
          filterSet: child.filterSet,
        });
    }
  });
}
