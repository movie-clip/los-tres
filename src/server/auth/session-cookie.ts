import 'server-only';

import type { toCookieOptions } from 'better-auth/cookies';
import { makeSignature } from 'better-auth/crypto';

import { getAuth } from './auth';

export type CookieOptions = ReturnType<typeof toCookieOptions>;

/**
 * The session cookie for a token, as Better Auth itself would set it: its name, attributes, lifetime and
 * secret come from the framework's context, so `getSession` accepts it. Builds the cookie and writes
 * nothing. The value is not URL-encoded; Next encodes it when the action sets it.
 */
export async function sessionCookie(token: string): Promise<{ name: string; value: string; options: CookieOptions }> {
  const { authCookies, secret } = await getAuth().$context;
  const { name, attributes } = authCookies.sessionToken;
  return {
    name,
    value: `${token}.${await makeSignature(token, secret)}`,
    options: { ...attributes, sameSite: attributes.sameSite?.toLowerCase() as CookieOptions['sameSite'] },
  };
}
