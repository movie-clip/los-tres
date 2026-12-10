import 'server-only';

import { and, eq, isNotNull } from 'drizzle-orm';

import type { Database } from '../../db/client';
import { categories, feedCategoryMappings, feeds, networks, shops } from '../../db/schema';
import { demoCategoryMappings, demoNetwork, demoShops } from './demo-data';

export type SeedReport = {
  networks: number;
  shops: number;
  feeds: number;
  categoryMappings: number;
};

/**
 * Loads the demo network, the four demo shops with one demo feed each and each demo
 * feed's category mappings onto the tree. Creates no category: the tree comes
 * from `ensureStartingCategoryTree` at the end of migrate, and a table with no
 * category throws. A demo mapping whose category is gone is skipped (S18.1).
 * Loads no products: the first import is manual (TD-22).
 *
 * Insert-only: every insert is `on conflict do nothing` on the natural key, so
 * running it again changes nothing and an admin's un-approve or hide survives a
 * restart (TD-21, guardrail 1). It approves only the demo shops and the
 * `is_demo` feeds it creates. The report counts rows inserted by this run.
 */
export async function seedDemoData(db: Database): Promise<SeedReport> {
  return db.transaction(async (tx) => {
    const report: SeedReport = {
      networks: 0,
      shops: 0,
      feeds: 0,
      categoryMappings: 0,
    };

    const insertedNetworks = await tx
      .insert(networks)
      .values(demoNetwork)
      .onConflictDoNothing({ target: networks.slug })
      .returning({ id: networks.id });
    report.networks = insertedNetworks.length;
    // The tree comes from migrate, not from this seed: a table with no category
    // means migrate has not run, so fail before writing anything.
    const anyCategory = await tx.select({ id: categories.id }).from(categories).limit(1);
    if (anyCategory.length === 0) {
      throw new Error('seed: category tree missing; run migrate first');
    }

    const [network] = await tx
      .select({ id: networks.id })
      .from(networks)
      .where(eq(networks.slug, demoNetwork.slug));

    // One insert per shop and feed, in order, so a fresh database numbers them 1 to 4.
    for (const shop of demoShops) {
      const insertedShops = await tx
        .insert(shops)
        .values({ slug: shop.slug, name: shop.name, isApproved: true })
        .onConflictDoNothing({ target: shops.slug })
        .returning({ id: shops.id });
      report.shops += insertedShops.length;
      const [row] = await tx.select({ id: shops.id }).from(shops).where(eq(shops.slug, shop.slug));

      const insertedFeeds = await tx
        .insert(feeds)
        .values({
          shopId: row.id,
          networkId: network.id,
          sourceType: 'affiliate_network',
          url: `demo-feed:${shop.feedFile}`,
          isApproved: true,
          isDemo: true,
        })
        .onConflictDoNothing({ target: [feeds.shopId, feeds.url] })
        .returning({ id: feeds.id });
      report.feeds += insertedFeeds.length;
    }

    for (const mapping of demoCategoryMappings) {
      const [feed] = await tx
        .select({ id: feeds.id })
        .from(feeds)
        .where(and(eq(feeds.url, `demo-feed:${mapping.feedFile}`), eq(feeds.isDemo, true)));
      const [category] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.slug, mapping.categorySlug), isNotNull(categories.parentId)));
      // A category an admin removed is skipped and not counted (S18.1 D-9), so
      // a demo container still starts after the tree was edited. A group that
      // holds the address is no category: a mapping lands on a category only (#562).
      if (!feed || !category) continue;
      report.categoryMappings += (
        await tx
          .insert(feedCategoryMappings)
          .values({
            feedId: feed.id,
            feedCategory: mapping.feedCategory,
            categoryId: category.id,
          })
          .onConflictDoNothing({
            target: [feedCategoryMappings.feedId, feedCategoryMappings.feedCategory],
          })
          .returning({ id: feedCategoryMappings.id })
      ).length;
    }
    return report;
  });
}
