import 'server-only';

import { randomBytes, randomUUID } from 'node:crypto';

import { and, eq, sql } from 'drizzle-orm';

import { getDataEncryptionKey } from '../../config/auth';
import type { Database, Executor } from '../../db/client';
import { adminAccounts, adminSecondFactors, adminSessions, adminUsers } from '../../db/schema';
import { AdminInputError, checkAdminEmail, normalizeEmail } from './accounts';
import { SESSION_LIFETIME_SECONDS } from './config';
import { newTotpKey } from './totp';

// The second factor of an admin (US-2.2): the only writer of `admin_second_factors` and the only code in
// src that inserts a session. The enrol-admin command loads this file, so it imports neither auth.ts nor
// next/*, and takes better-auth/crypto by a dynamic import (accounts.ts says why). Nothing here logs. The
// errors made here hold no key and no email; a Drizzle error holds bound values, so callers log a code only.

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

let dummySealed: string | undefined;

/** A sealed key that opens for the empty user id, for an attempt that has no stored one. Sealed once per process. */
export async function dummySealedKey(): Promise<string> {
  dummySealed ??= await sealTotpKey('', newTotpKey());
  return dummySealed;
}

// The three statements of a sign-in, in order. Each is sent on every attempt with the same text, and none
// opens a transaction. sign-in.ts composes them; nothing else calls them.

export type SignInFacts = {
  userId: string;
  passwordHash: string | null;
  /** Null for an admin who is not enrolled. */
  sealedKey: string | null;
  stamp: string | null;
};

/** S1: what a sign-in needs to know about an address, or undefined when no account has it. */
export async function readSignInFacts(db: Database, email: string): Promise<SignInFacts | undefined> {
  const [facts] = await db
    .select({
      userId: adminUsers.id,
      passwordHash: adminAccounts.password,
      sealedKey: adminSecondFactors.sealedKey,
      stamp: adminSecondFactors.stamp,
    })
    .from(adminUsers)
    .leftJoin(adminAccounts, and(eq(adminAccounts.userId, adminUsers.id), eq(adminAccounts.providerId, 'credential')))
    .leftJoin(adminSecondFactors, eq(adminSecondFactors.userId, adminUsers.id))
    .where(eq(adminUsers.email, email));
  return facts;
}

type Attempt = { userId: string; stamp: string; now: Date };

/**
 * S2: takes one code check before the code is looked at, and counts it as wrong until S3 takes it back, so
 * simultaneous requests queue on the row and no more than five are checked. The fifth starts a lock of 15
 * minutes (`failedCodes` comes back 0), and the third lock in a row holds until a command clears it. Null
 * when the code may not be checked: the password was wrong or the key did not open (`counts` is false), a
 * lock is in force, or a command replaced the stamp.
 */
export async function reserveCodeCheck(
  db: Database,
  { userId, stamp, now, counts }: Attempt & { counts: boolean },
): Promise<{ locks: number; failedCodes: number } | null> {
  const at = now.toISOString();
  // The message makes every attempt wait for the disk. Without it only the attempt that writes a row would,
  // about 2.6 ms, which tells a caller the password was right.
  const { rows } = await db.execute<{ locks: number | null; failed_codes: number | null }>(sql`
    with reserved as (
      update admin_second_factors set
        failed_codes = case when failed_codes + 1 >= 5 then 0 else failed_codes + 1 end,
        locks = case when failed_codes + 1 >= 5 then locks + 1 else locks end,
        locked_until = case when failed_codes + 1 >= 5 then ${at}::timestamptz + interval '15 minutes' else null end,
        updated_at = ${at}::timestamptz
      where ${counts}::boolean and user_id = ${userId}::text and stamp = ${stamp}::text
        and locks < 3 and (locked_until is null or locked_until <= ${at}::timestamptz)
      returning locks, failed_codes)
    select (select locks from reserved) as locks, (select failed_codes from reserved) as failed_codes,
      pg_logical_emit_message(true, 'admin-sign-in', '')`);
  const { locks, failed_codes: failedCodes } = rows[0];
  return locks === null || failedCodes === null ? null : { locks, failedCodes };
}

/**
 * S3: uses a matched code up and starts the session, in one statement, and returns the session's token.
 * Null, with nothing written, when no step matched (`step` is null), the step is not newer than the last one
 * used, or a command replaced the stamp. Success clears the counts and any lock its own reservation started.
 * Two requests with one code queue on the row and the second is refused.
 */
export async function acceptCode(
  db: Database,
  { userId, stamp, now, step }: Attempt & { step: number | null },
): Promise<string | null> {
  const at = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_SECONDS * 1000).toISOString();
  const token = randomBytes(24).toString('hex');
  const { rows } = await db.execute(sql`
    with claimed as (
      update admin_second_factors set
        last_step = ${step}::integer, failed_codes = 0, locks = 0, locked_until = null, updated_at = ${at}::timestamptz
      where ${step !== null}::boolean and user_id = ${userId}::text and stamp = ${stamp}::text
        and (last_step is null or last_step < ${step}::integer)
      returning user_id)
    insert into admin_sessions (id, token, user_id, expires_at, created_at, updated_at)
    select ${randomUUID()}::text, ${token}::text, user_id, ${expiresAt}::timestamptz, ${at}::timestamptz, ${at}::timestamptz
    from claimed returning user_id`);
  return rows.length > 0 ? token : null;
}
