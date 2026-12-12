import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// The authenticator code (US-2.2): RFC 6238 with SHA-1, 6 digits, 30 seconds, the settings every
// authenticator app assumes. Pure, and no `server-only` marker: the browser-test support imports it.
// Nothing here logs or throws a key or a code.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const KEY_BYTES = 20;
const STEP_MS = 30_000;

/** A new random key as the 32 base-32 characters an admin types into the app. */
export function newTotpKey(): string {
  let bits = '';
  for (const byte of randomBytes(KEY_BYTES)) bits += byte.toString(2).padStart(8, '0');
  let key = '';
  for (let at = 0; at < bits.length; at += 5) key += ALPHABET[parseInt(bits.slice(at, at + 5), 2)];
  return key;
}

function keyBytes(key: string): Buffer {
  let bits = '';
  for (const char of key) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new Error('not a base-32 key');
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let at = 0; at + 8 <= bits.length; at += 8) bytes.push(parseInt(bits.slice(at, at + 8), 2));
  return Buffer.from(bytes);
}

/** The number of the 30-second step an instant falls in. */
export function totpStep(now: Date): number {
  return Math.floor(now.getTime() / STEP_MS);
}

/** The six digits of one step. */
export function totpCode(key: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', keyBytes(key)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const number = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

/**
 * The step a code belongs to, out of the previous, the current and the next one, or null. Always
 * compares all three. When two of them share a code the newest is returned: the older one would let
 * the same code pass a second time.
 */
export function matchTotpStep(key: string, code: string, step: number): number | null {
  const given = Buffer.from(code);
  let matched: number | null = null;
  for (const candidate of [step - 1, step, step + 1]) {
    const expected = Buffer.from(totpCode(key, candidate));
    if (given.length === expected.length && timingSafeEqual(given, expected)) matched = candidate;
  }
  return matched;
}
