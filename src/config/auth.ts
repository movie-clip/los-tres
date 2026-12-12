import 'server-only';

import { readOptionalEnv, readRequiredEnv } from './env';

/** The shortest AUTH_SECRET accepted; `npm run env:init` writes 48 hex characters. */
const AUTH_SECRET_MIN_LENGTH = 32;

/** The shortest DATA_ENCRYPTION_KEY accepted; `npm run env:init` writes 48 hex characters. */
const DATA_ENCRYPTION_KEY_MIN_LENGTH = 32;

/**
 * What is wrong with DATA_ENCRYPTION_KEY. The message is one of three fixed
 * sentences, so the CLI may print it; it never holds the value.
 */
export class KeySettingError extends Error {
  readonly code = 'KEY_SETTING';

  constructor(problem: 'is not set' | 'is too short' | 'is the same as AUTH_SECRET') {
    super(`DATA_ENCRYPTION_KEY ${problem}`);
    this.name = 'KeySettingError';
  }
}

/**
 * The secret that signs the admin session cookie (AUTH_SECRET). Read on every
 * call, never at module load. Throws `Error("AUTH_SECRET is not set")` when
 * missing or blank, and a message naming only the variable when it is too
 * short. Never log the value.
 */
export function getAuthSecret(): string {
  const secret = readRequiredEnv('AUTH_SECRET');
  if (secret.length < AUTH_SECRET_MIN_LENGTH) {
    throw new Error('AUTH_SECRET is too short');
  }
  return secret;
}

/**
 * The secret that encrypts the admins' authenticator keys (US-2.2) and the feed
 * addresses (US-10.3) in the database (DATA_ENCRYPTION_KEY). Read on every call, never at module load. A
 * value of its own: one that equals AUTH_SECRET is refused, so a leak of one
 * does not give the other. Throws `KeySettingError`. Never log the value.
 */
export function getDataEncryptionKey(): string {
  const key = readOptionalEnv('DATA_ENCRYPTION_KEY');
  if (key === undefined) throw new KeySettingError('is not set');
  if (key.length < DATA_ENCRYPTION_KEY_MIN_LENGTH) throw new KeySettingError('is too short');
  if (key === readOptionalEnv('AUTH_SECRET')) throw new KeySettingError('is the same as AUTH_SECRET');
  return key;
}

/**
 * The origin the site is served from (SITE_URL, for example
 * `http://127.0.0.1:3000`): scheme, host and port only. It is the one origin
 * the sign-in and sign-out actions accept, and it decides whether the session
 * cookie is marked Secure. Throws `Error("SITE_URL is not set")` when missing or
 * blank, and a message naming only the variable when it is not an http(s) URL.
 */
export function getSiteUrl(): string {
  const raw = readRequiredEnv('SITE_URL');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('SITE_URL is not a URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('SITE_URL is not a URL');
  }
  return url.origin;
}
