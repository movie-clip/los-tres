import { randomBytes, randomUUID } from 'node:crypto';

import { verifyPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { adminAccounts, adminSessions, adminUsers } from '@/db/schema';
import { createAdminForTest } from '@/server/auth/accounts';
import { SESSION_LIFETIME_SECONDS } from '@/server/auth/config';
import { enrolAdmin } from '@/server/auth/second-factor';
import { sessionCookie } from '@/server/auth/session-cookie';
import { totpCode, totpStep } from '@/server/auth/totp';

// Support for the admin sign-in tests (US-2.1, US-2.2). Accounts and authenticator keys are made
// through the same code the commands run. A test that only needs a signed-in admin gets a session row
// made directly, with no key and no code; its cookie is the one the sign-in action would set. Nothing
// here puts a key, a code or a token into an error.

export const ADMIN_EMAIL = 'admin@tests.example';
export const ADMIN_PASSWORD = 'correct-horse-9';
export const COOKIE_NAME = 'admin.session_token';

/** SITE_URL as set by tests/support/test-database-env.ts. */
export const SITE_ORIGIN = 'http://127.0.0.1:3000';

export async function createAdmin(email = ADMIN_EMAIL, password = ADMIN_PASSWORD): Promise<string> {
  return createAdminForTest(getDb(), email, password);
}

export type TestSession = {
  /** `name=value`, ready for a Cookie request header. */
  cookie: string;
  /** The raw session token (the part of the value before the signature). */
  token: string;
};

/**
 * Starts a session for an admin and returns its cookie. Creates the row directly: no key, no code, and no
 * password check unless a password is passed, which is then compared with the stored hash and rejected
 * when it is wrong. The sign-in itself is tested through `signInAction`.
 */
export async function signInForCookie(email = ADMIN_EMAIL, password?: string): Promise<TestSession> {
  const [admin] = await getDb()
    .select({ userId: adminUsers.id, hash: adminAccounts.password })
    .from(adminUsers)
    .innerJoin(adminAccounts, eq(adminAccounts.userId, adminUsers.id))
    .where(eq(adminUsers.email, email.toLowerCase()));
  if (!admin) throw new Error('signInForCookie: no such admin');
  if (password !== undefined && !(await verifyPassword({ hash: admin.hash ?? '', password }))) {
    throw new Error('signInForCookie: wrong password');
  }
  // eslint-disable-next-line no-restricted-syntax -- clock: a session starts at the present of the test, which may have set it
  const now = new Date();
  const token = randomBytes(24).toString('hex');
  await getDb()
    .insert(adminSessions)
    .values({
      id: randomUUID(),
      token,
      userId: admin.userId,
      expiresAt: new Date(now.getTime() + SESSION_LIFETIME_SECONDS * 1000),
      createdAt: now,
      updatedAt: now,
    });
  const { name, value } = await sessionCookie(token);
  return { cookie: `${name}=${encodeURIComponent(value)}`, token };
}

/** Enrols an admin through the function the enrol-admin command calls. Compare the key only as a boolean. */
export async function enrolForTest(email = ADMIN_EMAIL): Promise<string> {
  return (await enrolAdmin(getDb(), email)).key;
}

/** The code an authenticator app shows for a key at an instant. Never hand it to `expect`. */
export function codeFor(key: string, at: Date): string {
  return totpCode(key, totpStep(at));
}

/** A six-digit code that fits no step from three before the instant to three after it. */
export function wrongCodeFor(key: string, at: Date): string {
  const near = [-3, -2, -1, 0, 1, 2, 3].map((offset) => totpCode(key, totpStep(at) + offset));
  let candidate = 0;
  while (near.includes(String(candidate).padStart(6, '0'))) candidate += 1;
  return String(candidate).padStart(6, '0');
}

/** Request headers carrying a cookie (or none). */
export function requestWith(cookie?: string): Headers {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  return headers;
}

export async function sessionRows() {
  return getDb().select().from(adminSessions);
}

export async function accountRows() {
  return getDb().select().from(adminAccounts);
}

export async function userRows() {
  return getDb().select().from(adminUsers);
}

/** Moves a session's end into the past, the way eight hours going by would. */
export async function expireSessionRow(token: string): Promise<void> {
  await getDb()
    .update(adminSessions)
    .set({ expiresAt: new Date(0) })
    .where(eq(adminSessions.token, token));
}

/** The same cookie with its signature changed: a forged value. */
export function forge(cookie: string): string {
  const [name, ...rest] = cookie.split('=');
  const value = rest.join('=');
  const first = value[0] === 'a' ? 'b' : 'a';
  return `${name}=${first}${value.slice(1)}`;
}

export const consoleMethods = ['log', 'info', 'warn', 'error', 'debug'] as const;
