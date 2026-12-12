import 'server-only';

import { createHmac, hkdfSync } from 'node:crypto';

import { KeySettingError, getDataEncryptionKey } from '../../config/auth';
import { SEALED_PREFIX, isPlainFeedAddress, type SealedFeedColumns } from '../../db/feed-addresses';

// The only code that seals or opens a feed address (US-10.3), which may hold a network API key (guardrail
// 5). The migrate and import commands load this file, so it takes better-auth/crypto by a dynamic import,
// as second-factor.ts does. Nothing here logs, and no error made here holds an address or the key.

/** Ties a sealed address to its purpose and its shop, so one copied to another shop's feed does not open. */
const sealPrefix = (shopId: number) => `feed-address:${shopId}:`;

/**
 * The keyed fingerprint of one shop's address: equal for equal text, so the unique rule on shop and `url`
 * refuses the same address twice. Its key is derived from the setting and is not the encryption key.
 */
function fingerprint(secret: string, shopId: number, address: string): string {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'feed-address-fingerprint', 32));
  return createHmac('sha256', key).update(`${shopId}:${address}`, 'utf8').digest('hex');
}

/**
 * What to store for an address of a shop. The address is trimmed and nothing else: two that differ by a
 * letter's case or a trailing slash are two addresses. Throws `KeySettingError` for a bad setting.
 */
export async function sealFeedAddress(shopId: number, address: string): Promise<SealedFeedColumns> {
  const secret = getDataEncryptionKey();
  const text = address.trim();
  const { symmetricEncrypt } = await import('better-auth/crypto');
  return {
    url: `${SEALED_PREFIX}${fingerprint(secret, shopId, text)}`,
    sealedUrl: await symmetricEncrypt({ key: secret, data: `${sealPrefix(shopId)}${text}` }),
  };
}

/** `reason` is also the importer's failure code. */
export type FeedAddressRead =
  | { ok: true; value: string }
  | { ok: false; reason: 'key_setting' | 'address_unreadable' };

/**
 * The value a feed stores, opened when it is sealed. `url` decides: anything that is not sealed (a demo
 * value, a file name) comes back as it is, and a plain https address, which nothing should have left
 * there, is refused; neither reads the key. Never throws for a bad setting or a value that does not open.
 */
export async function readFeedAddress(row: {
  shopId: number;
  url: string;
  sealedUrl: string | null;
}): Promise<FeedAddressRead> {
  if (isPlainFeedAddress(row.url)) return { ok: false, reason: 'address_unreadable' };
  if (!row.url.startsWith(SEALED_PREFIX)) return { ok: true, value: row.url };
  if (row.sealedUrl === null) return { ok: false, reason: 'address_unreadable' };

  let secret: string;
  try {
    secret = getDataEncryptionKey();
  } catch (error) {
    if (error instanceof KeySettingError) return { ok: false, reason: 'key_setting' };
    throw error;
  }
  // Outside the try below, so a broken install is not reported as an address that does not open.
  const { symmetricDecrypt } = await import('better-auth/crypto');
  let opened: string;
  try {
    opened = await symmetricDecrypt({ key: secret, data: row.sealedUrl });
  } catch {
    return { ok: false, reason: 'address_unreadable' };
  }
  const prefix = sealPrefix(row.shopId);
  return opened.startsWith(prefix)
    ? { ok: true, value: opened.slice(prefix.length) }
    : { ok: false, reason: 'address_unreadable' };
}
