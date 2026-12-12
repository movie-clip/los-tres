import { describe, expect, it } from 'vitest';

import { matchTotpStep, newTotpKey, totpCode, totpStep } from '@/server/auth/totp';

// The authenticator code (US-2.2, RFC 6238 with SHA-1, 6 digits, 30 seconds). The expected codes are
// the RFC's own test vectors (Appendix B, last six of its eight digits), not a second computation. A
// generated key is compared as a boolean, so a failure never prints one.

/** The RFC's published test secret, the ASCII text 12345678901234567890, in base 32. */
const RFC_KEY = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('the code of a moment (RFC 6238)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('at %i seconds is the published one', (seconds, code) => {
    expect(totpCode(RFC_KEY, totpStep(new Date(seconds * 1000)))).toBe(code);
  });

  it('changes step every 30 seconds', () => {
    expect(totpStep(new Date(29_999))).toBe(0);
    expect(totpStep(new Date(30_000))).toBe(1);
  });
});

describe('which codes match', () => {
  const STEP = 37037037;

  it.each([
    [-2, null],
    [-1, STEP - 1],
    [0, STEP],
    [1, STEP + 1],
    [2, null],
  ])('a code %i steps away gives %s', (offset, matched) => {
    expect(matchTotpStep(RFC_KEY, totpCode(RFC_KEY, STEP + offset), STEP)).toBe(matched);
  });

  it.each(['', '05047', '0504711', 'abcdef'])('"%s" matches nothing and does not throw', (code) => {
    expect(matchTotpStep(RFC_KEY, code, STEP)).toBeNull();
  });

  // Steps found by search with a separate implementation: the RFC key gives one code in both.
  it.each([
    [40628458, 40628459, '669470'],
    [40515428, 40515430, '259026'],
  ])('returns the newest step when steps %i and %i of one window share a code', (older, newer, shared) => {
    expect(totpCode(RFC_KEY, older)).toBe(shared);
    expect(totpCode(RFC_KEY, newer)).toBe(shared);
    expect(matchTotpStep(RFC_KEY, shared, newer - 1)).toBe(newer);
  });
});

describe('a new key', () => {
  it('is 32 characters of A-Z and 2-7, and differs each time', () => {
    const keys = Array.from({ length: 50 }, () => newTotpKey());
    expect(keys.every((key) => /^[A-Z2-7]{32}$/.test(key))).toBe(true);
    expect(new Set(keys).size).toBe(50);
  });
});
