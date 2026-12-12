import { and, asc, eq, ilike, ne, sql } from 'drizzle-orm';

import type { Database } from './client';
import { feeds } from './schema';

// US-10.3: how `feeds` holds a sealed address, and the step of `runMigrations` that seals the ones still
// stored in plain text. The sealing itself is handed in by the caller, so this file reads no key and
// imports no `server-only`, no src/server and no src/config (the test global setup loads it).
// It is the only code outside the admin writer that changes an address, and it changes nothing else.

/** How `feeds.url` starts when the address is in `feeds.sealed_url`. `url` alone decides what a row is. */
export const SEALED_PREFIX = 'sealed:';

/** True when the trimmed value starts https:// in any letter case. The one shape rule. */
export function isPlainFeedAddress(value: string): boolean {
  return /^https:\/\//i.test(value.trim());
}

/** What a sealed address stores: the stand-in (`sealed:` and the keyed fingerprint) and the encrypted text. */
export type SealedFeedColumns = { url: string; sealedUrl: string };
export type SealFeedAddress = (shopId: number, address: string) => Promise<SealedFeedColumns>;

/**
 * Seals every plain https address and returns how many, in one transaction: all of them or none. With
 * nothing to seal it takes no lock, writes nothing and never calls `seal`, so it needs no key.
 *
 * The lock is EXCLUSIVE on purpose: an admin edit locks its row first and the table second, and a weaker
 * mode would deadlock with it. Plain reads are not blocked. The statistics are refreshed last, so the old
 * addresses leave them too. Logs nothing; an error may hold a bound value, so callers print a code only.
 */
export async function sealPlainFeedAddresses(db: Database, seal: SealFeedAddress | undefined): Promise<number> {
  const plainFeeds = async (executor: Pick<Database, 'select'>) =>
    (
      await executor
        .select({ id: feeds.id, shopId: feeds.shopId, url: feeds.url })
        .from(feeds)
        .where(ilike(feeds.url, '%https://%'))
        .orderBy(asc(feeds.id))
    ).filter((feed) => isPlainFeedAddress(feed.url));

  if ((await plainFeeds(db)).length === 0) return 0;
  if (!seal) throw new Error('feed addresses to seal and no way to seal them');

  return db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${feeds} in exclusive mode`);
    // Read again under the lock: this is the read that counts.
    const plain = await plainFeeds(tx);
    for (const feed of plain) {
      const sealed = await seal(feed.shopId, feed.url);
      // The shop may hold the address twice (a hand-written statement, or an older version of the app). Both
      // feeds stay; the later one is kept apart by its id until its address is typed again.
      const [holder] = await tx
        .select({ id: feeds.id })
        .from(feeds)
        .where(and(eq(feeds.shopId, feed.shopId), eq(feeds.url, sealed.url), ne(feeds.id, feed.id)));
      await tx
        .update(feeds)
        .set({ url: holder ? `${SEALED_PREFIX}twin-${feed.id}` : sealed.url, sealedUrl: sealed.sealedUrl })
        .where(eq(feeds.id, feed.id));
    }
    await tx.execute(sql`analyze ${feeds}`);
    return plain.length;
  });
}
