import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import nextConfig from '../../next.config';
import { getAuthSecret, getDataEncryptionKey, getSiteUrl } from '@/config/auth';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, SESSION_LIFETIME_HOURS } from '@/server/auth/config';

// The admin area's settings and response headers (AC 13, AC 23, AC 24, D-9, D-11).

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('admin response headers (AC 23, AC 24)', () => {
  async function rulesFor(source: string) {
    const rules = await nextConfig.headers?.();
    return (rules ?? []).filter((rule) => rule.source === source);
  }

  it.each(['/admin', '/admin/:path*'])('marks %s noindex and no-store', async (source) => {
    const rules = await rulesFor(source);
    expect(rules).toHaveLength(1);
    const headers = Object.fromEntries(rules[0].headers.map(({ key, value }) => [key.toLowerCase(), value]));
    expect(headers['x-robots-tag']).toMatch(/noindex/);
    expect(headers['x-robots-tag']).toMatch(/nofollow/);
    // Containment: Next may add directives of its own on a dynamic page.
    expect(headers['cache-control']).toMatch(/no-store/);
  });

  it('puts those headers on the admin paths only, never on a public path', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      // The public rules are the search page's (S5.4) and the car picker's (S5.7) referrer
      // policy, and set nothing else.
      if (rule.source === '/buscar' || rule.source === '/mi-coche') {
        expect(rule.headers).toEqual([{ key: 'Referrer-Policy', value: 'same-origin' }]);
        continue;
      }
      expect(rule.source.startsWith('/admin')).toBe(true);
    }
  });

  it('gives the car picker the same-origin referrer policy (S5.7)', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const picker = rules.filter((rule) => rule.source === '/mi-coche');
    expect(picker).toHaveLength(1);
    expect(picker[0].headers).toEqual([{ key: 'Referrer-Policy', value: 'same-origin' }]);
  });

  it('declares noindex in the admin layout metadata too', async () => {
    const layout = readFileSync(path.resolve(process.cwd(), 'src/app/admin/layout.tsx'), 'utf8');
    expect(layout).toMatch(/robots:\s*\{\s*index:\s*false/);
  });
});

describe('the session settings (D-9, D-11)', () => {
  it('fixes the lifetime at 8 hours and the password length at 12 to 128 (US-2.2)', () => {
    expect(SESSION_LIFETIME_HOURS).toBe(8);
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
  });

  it('offers no remember-me or longer lifetime anywhere in the auth code', () => {
    const root = process.cwd();
    const auth = readFileSync(path.join(root, 'src/server/auth/auth.ts'), 'utf8');
    const actions = readFileSync(path.join(root, 'src/server/auth/actions.ts'), 'utf8');
    expect(auth).toMatch(/disableSessionRefresh:\s*true/);
    expect(auth).toMatch(/cookieCache:\s*\{\s*enabled:\s*false/);
    expect(`${auth}${actions}`).not.toMatch(/rememberMe|dont_remember|updateAge/);
  });
});

describe('AUTH_SECRET and SITE_URL (src/config/auth.ts)', () => {
  it('reads the secret at call time and demands 32 characters', () => {
    vi.stubEnv('AUTH_SECRET', 'x'.repeat(32));
    expect(getAuthSecret()).toBe('x'.repeat(32));
    vi.stubEnv('AUTH_SECRET', 'x'.repeat(31));
    expect(() => getAuthSecret()).toThrow('AUTH_SECRET');
    vi.stubEnv('AUTH_SECRET', '');
    expect(() => getAuthSecret()).toThrow('AUTH_SECRET is not set');
  });

  it('never puts the secret in an error', () => {
    vi.stubEnv('AUTH_SECRET', 'short-sentinel');
    try {
      getAuthSecret();
    } catch (error) {
      expect((error as Error).message).not.toContain('short-sentinel');
    }
  });

  it('reduces SITE_URL to its origin and refuses anything that is not http or https', () => {
    vi.stubEnv('SITE_URL', 'https://example.test:8443/some/path?q=1');
    expect(getSiteUrl()).toBe('https://example.test:8443');
    vi.stubEnv('SITE_URL', 'ftp://example.test');
    expect(() => getSiteUrl()).toThrow('SITE_URL');
    vi.stubEnv('SITE_URL', 'not a url');
    expect(() => getSiteUrl()).toThrow('SITE_URL');
    vi.stubEnv('SITE_URL', '');
    expect(() => getSiteUrl()).toThrow('SITE_URL is not set');
  });
});

describe('DATA_ENCRYPTION_KEY (US-2.2, AC 16, AC 18)', () => {
  const SECRET = 'auth-'.repeat(8);

  /** The error the reader throws, or undefined when it accepts the setting. */
  function refusal(value: string): { code?: unknown; message: string } | undefined {
    vi.stubEnv('AUTH_SECRET', SECRET);
    vi.stubEnv('DATA_ENCRYPTION_KEY', value);
    try {
      getDataEncryptionKey();
      return undefined;
    } catch (error) {
      return error as { code?: unknown; message: string };
    }
  }

  it('is read at call time and accepts 32 characters', () => {
    const value = 'k'.repeat(32);
    expect(refusal(value)).toBeUndefined();
    expect(getDataEncryptionKey() === value).toBe(true);
  });

  it.each([
    ['missing', '', 'DATA_ENCRYPTION_KEY is not set'],
    ['blank', '   ', 'DATA_ENCRYPTION_KEY is not set'],
    ['too short', 'k'.repeat(31), 'DATA_ENCRYPTION_KEY is too short'],
    ['the same as AUTH_SECRET', SECRET, 'DATA_ENCRYPTION_KEY is the same as AUTH_SECRET'],
  ])('refuses a value that is %s, with one code and a message that holds no value', (_label, value, message) => {
    const error = refusal(value);
    expect(error?.code).toBe('KEY_SETTING');
    expect(error?.message === message).toBe(true);
  });
});

describe('the admin command entry points (AC 2, AC 3; US-2.2 AC 3, AC 77)', () => {
  const root = process.cwd();

  it.each(['create-admin', 'enrol-admin'])('%s is a verb of the image entrypoint and of npm, and of both usage lines', (verb) => {
    const entry = readFileSync(path.join(root, 'docker-entrypoint.sh'), 'utf8');
    expect(entry).toMatch(/migrate\|seed\|import-feeds\|create-admin\|enrol-admin\)/);
    expect(entry).toMatch(new RegExp(String.raw`usage: docker-entrypoint\.sh [^\n]*\|${verb}\b`));
    const scripts = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts as Record<string, string>;
    expect(scripts[verb]).toContain(`dist/cli/${verb}.js`);
  });

  it.each([
    ['create-admin', /readCredentials/],
    ['enrol-admin', /readEmail/],
  ])('%s reads nothing from the command line: the only argv use is the refusal of any argument', (verb, reader) => {
    const code = readFileSync(path.join(root, `src/cli/${verb}.ts`), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    const uses = code.split(/\r?\n/).filter((line) => /argv|parseArgs|--password|--email|commander|yargs/.test(line));
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatch(/process\.argv\.length\s*>\s*2/);
    // And the input is read from stdin, not the environment.
    expect(code).toMatch(reader);
    expect(code).not.toMatch(/process\.env/);
  });

  it('never passes the credentials to a logger', () => {
    const code = readFileSync(path.join(root, 'src/cli/create-admin.ts'), 'utf8');
    for (const line of code.split(/\r?\n/).filter((entry) => /console\.(log|error|warn|info)/.test(entry))) {
      expect(line).not.toMatch(/\$\{(email|password)\}|,\s*(email|password)\b/);
    }
  });
});
