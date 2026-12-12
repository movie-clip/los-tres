import 'server-only';

import { verifyPassword } from 'better-auth/crypto';

import type { Database } from '../../db/client';
import { checkAdminEmail, normalizeEmail } from './accounts';
import { PASSWORD_MAX_LENGTH } from './config';
import { acceptCode, dummySealedKey, openTotpKey, readSignInFacts, reserveCodeCheck } from './second-factor';
import { matchTotpStep, newTotpKey, totpStep } from './totp';

// The sign-in with a password and a code (US-2.2). Every attempt runs one password hash, opens one sealed
// key, checks one code and sends three statements, whatever the outcome, so a refusal's cost does not tell
// which part was wrong (AC 44). Keep it so: no early return between the first statement and the last.

/** A hash of the right shape that no password matches, checked when there is no stored one. */
const NO_PASSWORD_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

/** Checked in place of a password too long to be anyone's; what it answers is ignored. */
const STAND_IN_PASSWORD = 'too long';

/** A key nobody holds, checked when the real one may not be. Made once per process and never stored. */
const DUMMY_KEY = newTotpKey();

export type SignInResult = { kind: 'signed-in'; token: string } | { kind: 'rejected' };

/**
 * Signs an admin in with email, password and a six-digit code, and returns the token of the new session.
 * The session exists only when both were right and the code was unused: one statement uses the code up and
 * inserts the session. `now` is the one time the whole attempt uses. Logs a short code when a stored key
 * does not open or a lock starts, never a value. Database and setting errors are thrown.
 */
export async function signInWithCode(
  db: Database,
  input: { email: string; password: string; code: string },
  now: Date,
): Promise<SignInResult> {
  // An address no account can have is looked up as '', which matches nothing, at the same cost.
  const facts = await readSignInFacts(db, checkAdminEmail(input.email) === null ? normalizeEmail(input.email) : '');
  // The check normalises the password on the thread that serves every request, in time that can grow with
  // the square of its length, so a long one never reaches it: it is a wrong password, at the usual cost.
  const tooLong = input.password.length > PASSWORD_MAX_LENGTH;
  const matches = await verifyPassword({
    hash: facts?.passwordHash ?? NO_PASSWORD_HASH,
    password: tooLong ? STAND_IN_PASSWORD : input.password,
  });
  const passwordRight = matches && !tooLong;

  const userId = facts?.userId ?? '';
  const opened = await openTotpKey(userId, facts?.sealedKey ?? (await dummySealedKey()));
  if (passwordRight && facts?.sealedKey && opened === null) {
    console.error('admin-sign-in: refused (KEY_UNREADABLE)');
  }

  const attempt = { userId, stamp: facts?.stamp ?? '', now };
  const reserved = await reserveCodeCheck(db, { ...attempt, counts: passwordRight && opened !== null });
  const step = matchTotpStep(reserved && opened !== null ? opened : DUMMY_KEY, input.code, totpStep(now));
  const token = await acceptCode(db, { ...attempt, step: reserved ? step : null });
  if (token !== null) return { kind: 'signed-in', token };
  // A count of 0 after a reservation means this attempt, the fifth, started a lock.
  if (reserved?.failedCodes === 0) {
    console.error(`admin-sign-in: locked (${reserved.locks === 3 ? 'LOCK_HARD' : 'LOCK'})`);
  }
  return { kind: 'rejected' };
}
