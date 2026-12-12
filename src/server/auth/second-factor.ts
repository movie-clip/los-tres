import 'server-only';

import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { getDataEncryptionKey } from '../../config/auth';
import type { Database, Executor } from '../../db/client';
import { adminSecondFactors, adminSessions, adminUsers } from '../../db/schema';
import { AdminInputError, checkAdminEmail, normalizeEmail } from './accounts';
import { newTotpKey } from './totp';

// The second factor of an admin (US-2.2): the only writer of `admin_second_factors`. The enrol-admin
// command loads this file, so it imports neither auth.ts nor next/*, and takes better-auth/crypto by a
// dynamic import (accounts.ts says why). Nothing here logs; no error thrown here holds a key or an email.

/** Thrown by `enrolAdmin` when no account has the email. Carries no email. */
export class AdminNotFoundError extends Error {
  constructor() {
    super('no such admin');
    this.name = 'AdminNotFoundError';
  }
}

/** Ties a sealed key to its purpose and its admin, so one copied to another row does not open. */
const sealPrefix = (userId: string) => `admin-totp:${userId}:`;

async function sealTotpKey(userId: string, key: string): Promise<string> {
  const { symmetricEncrypt } = await import('better-auth/crypto');
  return symmetricEncrypt({ key: getDataEncryptionKey(), data: `${sealPrefix(userId)}${key}` });
}

/**
 * The key in an admin's stored row, or null when it does not open: the setting was changed, or the value
 * was sealed for another admin or purpose. A bad setting throws `KeySettingError` instead.
 */
export async function openTotpKey(userId: string, sealed: string): Promise<string | null> {
  const secret = getDataEncryptionKey();
  const { symmetricDecrypt } = await import('better-auth/crypto');
  let opened: string;
  try {
    opened = await symmetricDecrypt({ key: secret, data: sealed });
  } catch {
    return null;
  }
  const prefix = sealPrefix(userId);
  return opened.startsWith(prefix) ? opened.slice(prefix.length) : null;
}

/**
 * Clears an admin's lock and count of wrong codes and replaces the stamp, so a sign-in begun earlier
 * cannot finish. Keeps the key and the last used step. True when a lock was in force; false also when the
 * admin has no second factor. The caller holds the admin's row lock and ends the sessions afterwards.
 */
export async function clearSecondFactorLock(tx: Executor, userId: string, now: Date): Promise<boolean> {
  const [held] = await tx
    .select({ locks: adminSecondFactors.locks, lockedUntil: adminSecondFactors.lockedUntil })
    .from(adminSecondFactors)
    .where(eq(adminSecondFactors.userId, userId))
    .for('no key update');
  if (!held) return false;
  await tx
    .update(adminSecondFactors)
    .set({ failedCodes: 0, locks: 0, lockedUntil: null, stamp: randomUUID(), updatedAt: now })
    .where(eq(adminSecondFactors.userId, userId));
  return held.locks >= 3 || (held.lockedUntil !== null && held.lockedUntil > now);
}

export type EnrolAdminResult = {
  /** The new key. Shown once by the command and never readable again. */
  key: string;
  outcome: 'enrolled' | 'replaced';
  lockCleared: boolean;
};

/**
 * Gives an existing admin a new authenticator key, in place of any earlier one, clears the lock and ends
 * that admin's sessions, in one transaction; the key is returned only after the commit. Throws
 * `AdminInputError` for a bad address, `KeySettingError` for a bad setting (both before any lookup) and
 * `AdminNotFoundError` for an address with no account.
 *
 * The order of the writes matters (06-design § Sign-in sequence). The admin row is locked `for no key
 * update`: a sign-in's session insert takes a key-share lock on that row, which a plain `for update` would
 * deadlock with. The sessions are deleted last, so a sign-in that finished first loses its session here.
 */
export async function enrolAdmin(db: Database, email: string, now: Date = new Date()): Promise<EnrolAdminResult> {
  const problem = checkAdminEmail(email);
  if (problem) throw new AdminInputError(problem);
  getDataEncryptionKey();

  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(eq(adminUsers.email, normalizeEmail(email)))
      .for('no key update');
    if (!user) throw new AdminNotFoundError();

    const key = newTotpKey();
    const sealedKey = await sealTotpKey(user.id, key);
    const lockCleared = await clearSecondFactorLock(tx, user.id, now);
    const replaced = await tx
      .update(adminSecondFactors)
      .set({ sealedKey, lastStep: null })
      .where(eq(adminSecondFactors.userId, user.id))
      .returning({ userId: adminSecondFactors.userId });
    if (replaced.length === 0) {
      await tx
        .insert(adminSecondFactors)
        .values({ userId: user.id, sealedKey, stamp: randomUUID(), createdAt: now, updatedAt: now });
    }
    await tx.delete(adminSessions).where(eq(adminSessions.userId, user.id));
    return { key, outcome: replaced.length === 0 ? 'enrolled' : 'replaced', lockCleared };
  });
}
