'use server';

import 'server-only';

import { isAPIError } from 'better-auth/api';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { getAuthSecret, getDataEncryptionKey, getSiteUrl } from '../../config/auth';
import { getDb } from '../../db/client';
import { driverErrorCode } from '../error-code';
import { getAuth } from './auth';
import { isSameSiteOrigin } from './origin';
import { sessionCookie } from './session-cookie';
import { signInWithCode, type SignInResult } from './sign-in';

// Sign-in and sign-out, called by the sign-in page and the admin shell. These
// are the only places a cookie is ever set (AC 12). Neither mounts a Better
// Auth HTTP route. Both refuse a missing or different Origin before anything
// is looked up (D-16, AC 16). Nothing here logs an email, a password, a code
// from the app or a token: only a short fixed word or an error code.

type SignInFieldErrors = {
  email?: 'required' | 'invalid';
  password?: 'required';
  code?: 'required' | 'malformed';
};

export type SignInState =
  | { status: 'idle' }
  | {
      status: 'invalid';
      email: string;
      fieldErrors: SignInFieldErrors;
    }
  // Every refusal is this one state, whichever of the three fields was wrong, and for an admin who is
  // locked or not enrolled (US-2.2, AC 29, 30).
  | { status: 'rejected'; email: string }
  // The store is down, the origin was refused, or anything unexpected.
  | { status: 'unavailable'; email: string };

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

/** A short upper-case code for a log line, or UNKNOWN. Never a message. */
function codeOf(error: unknown): string {
  if (isAPIError(error)) {
    const code = (error.body as { code?: unknown } | undefined)?.code;
    if (typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code)) return code;
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(code)) return code;
  }
  return 'UNKNOWN';
}

/** Whether this request came from the site's own origin. Reads no body. */
async function originAllowed(): Promise<boolean> {
  const requestHeaders = await headers();
  return isSameSiteOrigin(requestHeaders.get('origin'), getSiteUrl());
}

/** Applies Better Auth's Set-Cookie headers (the clears of a sign-out) to this response. */
async function forwardCookies(responseHeaders: Headers): Promise<void> {
  const raw = responseHeaders.get('set-cookie');
  if (!raw) return;
  const store = await cookies();
  for (const [name, attributes] of parseSetCookieHeader(raw)) {
    store.set(name, attributes.value, toCookieOptions(attributes));
  }
}

/**
 * Signs an admin in. Validation first (no lookup for an invalid field), then the
 * Origin check and the two secret settings, then the password and the code together
 * (sign-in.ts). Success sets the session cookie and redirects to `/admin`; a
 * refusal returns a state and sets no cookie.
 */
export async function signInAction(_previous: SignInState, form: FormData): Promise<SignInState> {
  const typedEmail = field(form, 'email').trim();
  const password = field(form, 'password');
  // Apps show the code in two groups, so whitespace anywhere in it is dropped.
  const code = field(form, 'code').replace(/\s/gu, '');

  const fieldErrors: SignInFieldErrors = {};
  if (typedEmail === '') fieldErrors.email = 'required';
  else if (!/^[^\s@]+@[^\s@]+$/.test(typedEmail)) fieldErrors.email = 'invalid';
  if (password === '') fieldErrors.password = 'required';
  if (code === '') fieldErrors.code = 'required';
  else if (!/^[0-9]{6}$/.test(code)) fieldErrors.code = 'malformed';
  if (fieldErrors.email || fieldErrors.password || fieldErrors.code) {
    return { status: 'invalid', email: typedEmail, fieldErrors };
  }

  let result: SignInResult;
  try {
    if (!(await originAllowed())) {
      console.error('admin-sign-in: refused (ORIGIN)');
      return { status: 'unavailable', email: typedEmail };
    }
    // A bad setting is the same for everyone, so it is answered before any lookup. Without AUTH_SECRET
    // the cookie cannot be signed, and a right code would be used up for nothing.
    getAuthSecret();
    getDataEncryptionKey();
    result = await signInWithCode(getDb(), { email: typedEmail, password, code }, new Date());
  } catch (error) {
    console.error(`admin-sign-in: unavailable (${driverErrorCode(error)})`);
    return { status: 'unavailable', email: typedEmail };
  }
  if (result.kind === 'rejected') return { status: 'rejected', email: typedEmail };

  try {
    const { name, value, options } = await sessionCookie(result.token);
    (await cookies()).set(name, value, options);
  } catch {
    console.error('admin-sign-in: unavailable (COOKIE)');
    return { status: 'unavailable', email: typedEmail };
  }
  redirect('/admin');
}

/**
 * Signs the admin out: ends the session row, clears the cookie, and always ends
 * at the sign-in page. A missing or different Origin skips Better Auth, so
 * another site cannot sign an admin out.
 */
export async function signOutAction(): Promise<void> {
  try {
    if (await originAllowed()) {
      const result = await getAuth().api.signOut({
        headers: await headers(),
        returnHeaders: true,
      });
      await forwardCookies(result.headers);
    } else {
      console.error('admin-sign-out: refused (ORIGIN)');
    }
  } catch (error) {
    console.error(`admin-sign-out: failed (${codeOf(error)})`);
  }
  redirect('/admin/acceso?aviso=salida');
}
