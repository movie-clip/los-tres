import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb } from '@/db/client';
import { AdminUnavailableError } from '@/server/auth/guard';

import { SITE_ORIGIN } from '../support/admin';
import { resetDatabase } from '../support/db';
import { startAdminRequest } from '../support/next-request';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// US-2.2, AC 18 at the sign-in page: with a bad DATA_ENCRYPTION_KEY nobody could sign in, so the page
// throws and src/app/admin/error.tsx draws the Unavailable screen in place of the form. The guard's own
// cases are in admin-guard.test.ts; here it is the real page that must ask.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
  };
});

const SHARED = 'the-same-value-in-both-settings-0123456789';

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await resetDatabase();
  startAdminRequest({ origin: SITE_ORIGIN });
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

async function signInPage() {
  const { default: Page } = await import('@/app/admin/acceso/page');
  return Page({ searchParams: Promise.resolve({}) });
}

describe('the sign-in page and the key setting (US-2.2, AC 18)', () => {
  it('draws the form when the setting is good', async () => {
    const html = renderToStaticMarkup(await signInPage());
    expect(html).toContain('data-testid="sign-in-form"');
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', ''],
    ['too short', 'short'],
    ['the same as AUTH_SECRET', SHARED],
  ])('throws Unavailable before anything else when the setting is %s', async (_name, value) => {
    vi.stubEnv('AUTH_SECRET', SHARED);
    vi.stubEnv('DATA_ENCRYPTION_KEY', value);

    await expect(signInPage()).rejects.toBeInstanceOf(AdminUnavailableError);
    // One line: the page stopped at the setting and did not go on to the session check, which logs its own.
    expect(logged.mock.calls).toEqual([['admin-guard: unavailable (KEY_SETTING)']]);
  });
});
