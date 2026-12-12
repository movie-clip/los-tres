import { symmetricEncrypt } from 'better-auth/crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SEALED_PREFIX, isPlainFeedAddress } from '@/db/feed-addresses';
import { feedHost } from '@/server/admin/feed-host';
import { readFeedAddress, sealFeedAddress } from '@/server/auth/feed-address';
import { isCatalogueFileName } from '@/server/catalogue-file-name';

// US-10.3 (T10.3.4), test targets 1 and 2: how a feed address is sealed and opened, and the keyed
// fingerprint that stands in for it. Pure calls: no database. Every address and key here is invented.

const KEY = 'unit-data-encryption-key-0123456789abcdef';
const OTHER_KEY = 'unit-another-encryption-key-0123456789abc';
const AUTH = 'unit-auth-secret-0123456789abcdef0123456789';
const ADDRESS = 'https://feeds.example/privado/KEY-SENTINEL-u1/f.csv?apikey=KEY-SENTINEL-u1';

beforeEach(() => {
  vi.stubEnv('DATA_ENCRYPTION_KEY', KEY);
  vi.stubEnv('AUTH_SECRET', AUTH);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const sealedRow = async (shopId: number, address: string) => ({ shopId, ...(await sealFeedAddress(shopId, address)) });

/** The three settings that are no usable key, and the problem each one is. */
const BAD_SETTINGS: [string, string | undefined][] = [
  ['not set', undefined],
  ['too short', 'corta'],
  ['equal to AUTH_SECRET', AUTH],
];

describe('the one shape rule: what counts as a plain address (AC 1, 3)', () => {
  it.each(['https://a.example', 'HTTPS://a.example', 'Https://a.example/x', '  https://a.example/x \n'])('%j is one', (value) => {
    expect(isPlainFeedAddress(value)).toBe(true);
  });

  it.each(['demo-feed:uno.csv', 'catalogo.csv', 'http://a.example', 'x https://a.example', '', `${SEALED_PREFIX}${'a'.repeat(64)}`])(
    '%j is not',
    (value) => {
      expect(isPlainFeedAddress(value)).toBe(false);
    },
  );
});

describe('sealing and opening (AC 1, 2, 17)', () => {
  it.each([
    ['a plain address', ADDRESS],
    ['an upper-case scheme', 'HTTPS://Feeds.example/F.csv'],
    ['2,048 characters with non-ASCII in the path', `https://feeds.example/${'ñ'.repeat(2048 - 'https://feeds.example/'.length)}`],
  ])('opens to the trimmed text it was made from: %s', async (_label, address) => {
    const row = await sealedRow(7, `  ${address}\n`);
    expect(await readFeedAddress(row)).toEqual({ ok: true, value: address });
  });

  it('keeps the address, its host and its key out of both columns', async () => {
    const { url, sealedUrl } = await sealFeedAddress(7, ADDRESS);
    expect(url).toMatch(/^sealed:[0-9a-f]{64}$/);
    expect(sealedUrl).toMatch(/^[0-9a-f]+$/);
    for (const part of [ADDRESS, 'feeds.example', 'KEY-SENTINEL', 'privado']) {
      for (const needle of [part, Buffer.from(part).toString('hex')]) expect(`${url} ${sealedUrl}`).not.toContain(needle);
    }
  });

  it('does not open as another shop, shop 1 against shop 11 included', async () => {
    const row = await sealedRow(1, ADDRESS);
    for (const shopId of [2, 11]) {
      expect(await readFeedAddress({ ...row, shopId })).toEqual({ ok: false, reason: 'address_unreadable' });
    }
  });

  it('does not open under another key', async () => {
    const row = await sealedRow(1, ADDRESS);
    vi.stubEnv('DATA_ENCRYPTION_KEY', OTHER_KEY);
    expect(await readFeedAddress(row)).toEqual({ ok: false, reason: 'address_unreadable' });
  });

  it('does not open a changed text, or a text sealed for another purpose', async () => {
    const row = await sealedRow(1, ADDRESS);
    const last = row.sealedUrl.slice(-1) === '0' ? '1' : '0';
    const admin = await symmetricEncrypt({ key: KEY, data: `admin-totp:1:${ADDRESS}` });
    for (const sealedUrl of [`${row.sealedUrl.slice(0, -1)}${last}`, 'no-es-hex', '', admin]) {
      expect(await readFeedAddress({ ...row, sealedUrl })).toEqual({ ok: false, reason: 'address_unreadable' });
    }
  });

  it.each(BAD_SETTINGS)('with the key %s, sealing throws the setting error and reading answers key_setting', async (_label, value) => {
    const row = await sealedRow(1, ADDRESS);
    vi.stubEnv('DATA_ENCRYPTION_KEY', value);
    await expect(sealFeedAddress(1, ADDRESS)).rejects.toMatchObject({ name: 'KeySettingError' });
    expect(await readFeedAddress(row)).toEqual({ ok: false, reason: 'key_setting' });
  });

  it('answers with no key set for a value that is not sealed, a stray plain address and a sealed row with no text', async () => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', undefined);
    for (const url of ['demo-feed:uno.csv', 'catalogo.csv', 'http://viejo.example/f.csv']) {
      expect(await readFeedAddress({ shopId: 1, url, sealedUrl: null }), url).toEqual({ ok: true, value: url });
    }
    for (const url of [ADDRESS, 'HTTPS://feeds.example/f.csv', `${SEALED_PREFIX}${'a'.repeat(64)}`]) {
      expect(await readFeedAddress({ shopId: 1, url, sealedUrl: null }), url).toEqual({ ok: false, reason: 'address_unreadable' });
    }
  });

  it('never uses a sealed text left beside a newer plain value', async () => {
    const { sealedUrl } = await sealFeedAddress(1, ADDRESS);
    expect(await readFeedAddress({ shopId: 1, url: 'https://nuevo.example/f.csv', sealedUrl })).toEqual({
      ok: false,
      reason: 'address_unreadable',
    });
    expect(await readFeedAddress({ shopId: 1, url: 'nuevo.csv', sealedUrl })).toEqual({ ok: true, value: 'nuevo.csv' });
  });

  it('the stand-in is neither a host, nor a file name, nor an address', async () => {
    const { url } = await sealFeedAddress(1, ADDRESS);
    for (const value of [url, `${SEALED_PREFIX}twin-12`]) {
      expect(feedHost(value), value).toBeNull();
      expect(isCatalogueFileName(value), value).toBe(false);
      expect(isPlainFeedAddress(value), value).toBe(false);
    }
  });
});

describe('the fingerprint (AC 16, 18)', () => {
  const standIn = async (shopId: number, address: string) => (await sealFeedAddress(shopId, address)).url;

  it('is the same for the same shop and trimmed text, while the sealed text differs each time', async () => {
    const one = await sealFeedAddress(1, ADDRESS);
    const two = await sealFeedAddress(1, ` ${ADDRESS} `);
    expect(two.url).toBe(one.url);
    expect(two.sealedUrl).not.toBe(one.sealedUrl);
  });

  it('differs by shop, text, letter case, trailing slash and key', async () => {
    const values = [
      await standIn(1, 'https://feeds.example/f'),
      await standIn(11, 'https://feeds.example/f'),
      await standIn(1, 'https://feeds.example/g'),
      await standIn(1, 'https://FEEDS.example/f'),
      await standIn(1, 'https://feeds.example/f/'),
    ];
    vi.stubEnv('DATA_ENCRYPTION_KEY', OTHER_KEY);
    values.push(await standIn(1, 'https://feeds.example/f'));
    expect(new Set(values).size).toBe(values.length);
  });
});
