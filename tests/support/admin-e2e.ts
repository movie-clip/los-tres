import { createHmac, randomBytes } from 'node:crypto';

import { expect, test as base, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

import messages from '../../messages/es-ES.json';

import { totpCode, totpStep } from '../../src/server/auth/totp';

import { E2E_ADMIN, origin, psqlScalar, verb } from './e2e-stack';

// Sign-in for the admin e2e specs (#363, US-2.2). The e2e run creates `E2E_ADMIN` once, in its global
// setup, on a database that is fresh for the run; every admin spec is signed in as that account by
// `signInAsAdmin`, which makes a session directly: no form, no authenticator key, no code. No spec creates
// or enrols that email again: both commands end that admin's sessions, which would sign the other specs out.
// The tests whose subject is the sign-in itself (admin.spec.ts) use accounts of their own, enrol them with
// `enrolWithCommand` and fill the form with `signInAs`.
//
// An authenticator key lives in the command's answer and in one worker's memory, nowhere else. A failed run
// keeps and uploads what Playwright was given, so a key is never an argument to `fill`, `evaluate`, `expect`,
// a step title or an attachment, and never part of an error.

export const UNAVAILABLE_HINT =
  'admin e2e: the stack answered "unavailable". Set AUTH_SECRET and DATA_ENCRYPTION_KEY (32+ characters each, two different values) in .env and run the e2e again';

/**
 * Creates, or resets the password of, an admin through the `create-admin` verb inside the running e2e `app`
 * service, and returns the command's output. Only the test of the command itself calls this: it must never be
 * given `E2E_ADMIN`'s email, whose sessions the other specs hold.
 */
export function createAdminWithCommand(email: string, password: string, spec: string): string {
  expect(email, `${spec}: createAdminWithCommand must not touch the shared e2e admin`).not.toBe(E2E_ADMIN.email);
  const result = verb('app', ['create-admin'], { input: `${email}\n${password}\n`, timeout: 80_000 });
  const out = `${result.stdout}${result.stderr}`;
  if (result.status !== 0) {
    throw new Error(`${spec}: create-admin exited ${result.status ?? 'none'}\n${out.trim()}`);
  }
  expect(out).toMatch(/create-admin: (created|updated, sessions ended)/);
  return out;
}

/**
 * Gives an admin a new authenticator key through the `enrol-admin` verb inside the running e2e `app` service. Returns
 * the key, to be kept in a local variable, and everything the command printed, line by line, with the key written as
 * `<key>`. A failure says the exit code and nothing the command printed.
 */
export function enrolWithCommand(email: string): { key: string; lines: string[] } {
  if (email === E2E_ADMIN.email) throw new Error('admin e2e: enrolWithCommand must not touch the shared e2e admin');
  const result = verb('app', ['enrol-admin'], { input: `${email}\n`, timeout: 80_000 });
  if (result.status !== 0) throw new Error(`admin e2e: enrol-admin exited ${result.status ?? 'none'}`);
  const key = result.stdout.trim().split(/\r?\n/).at(-1) ?? '';
  if (!/^[A-Z2-7]{32}$/.test(key)) throw new Error('admin e2e: the last line of enrol-admin is not a key');
  const printed = `${result.stdout}${result.stderr}`.replaceAll(key, '<key>');
  return { key, lines: printed.trim().split(/\r?\n/) };
}

/** The code an authenticator app shows for a key at an instant. */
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

/** Waits for the admin identity on the page; when the stack answered "unavailable" instead, the error says what to set. */
async function expectSignedIn(page: Page): Promise<void> {
  await expect(page.getByTestId('admin-identity')).toBeVisible({ timeout: 20_000 }).catch(async (error) => {
    const { SignIn, Unavailable } = messages.Admin;
    for (const text of [SignIn.unavailable, Unavailable.heading]) {
      if (await page.getByText(text).count()) throw new Error(UNAVAILABLE_HINT);
    }
    throw error;
  });
}

/** Signs in through the sign-in form and waits for the admin identity. */
export async function signInAs(page: Page, email: string, password: string, code: string): Promise<void> {
  await page.goto('/admin/acceso');
  await page.locator('#admin-email').fill(email);
  await page.locator('#admin-password').fill(password);
  await page.locator('#admin-code').fill(code);
  await page.getByTestId('sign-in-submit').click();
  await expectSignedIn(page);
}

/**
 * Starts a session for `E2E_ADMIN` and returns its cookie, the one the sign-in action would set: the row goes in with
 * psql, and the token is signed with the AUTH_SECRET the e2e app was started with. Every call makes its own session,
 * so a test that signs out ends only its own. Nothing of the token is in an error.
 */
function adminSessionCookie() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error(UNAVAILABLE_HINT);
  const token = randomBytes(24).toString('hex');
  let inserted = '';
  try {
    inserted = psqlScalar(
      `with added as (
        insert into admin_sessions (id, token, user_id, expires_at, created_at, updated_at)
        select gen_random_uuid()::text, '${token}', id, now() + interval '8 hours', now(), now()
        from admin_users where email = '${E2E_ADMIN.email}' returning 1
      ) select count(*) from added`,
    );
  } catch {
    // psql repeats the statement it refuses, and the statement holds the token.
    throw new Error('admin e2e: psql could not start a session for the shared e2e admin');
  }
  if (inserted !== '1') throw new Error('admin e2e: the shared e2e admin does not exist, so it has no session');
  const signature = createHmac('sha256', secret).update(token).digest('base64');
  return {
    name: 'admin.session_token',
    value: encodeURIComponent(`${token}.${signature}`),
    domain: new URL(origin('app')).hostname,
    path: '/',
    httpOnly: true,
    sameSite: 'Strict' as const,
  };
}

/** Opens the admin home signed in as the shared e2e admin, with a session of this call's own. */
export async function signInAsAdmin(page: Page): Promise<void> {
  await page.context().addCookies([adminSessionCookie()]);
  await page.goto('/admin');
  await expectSignedIn(page);
}

// One session per worker (#339). `adminTest` is `test` with a worker-scoped fixture, `adminSession`, that signs in as
// `E2E_ADMIN` once in a context of its own and keeps `context.storageState()` in memory only: it is never written to
// disk, because `test-results/` is uploaded when a run fails on CI (#361) and a session token has no place there. Each
// test then gets a `page` whose context starts from that state, already signed in. Use it for a test that only needs
// an admin page open; a test that signs out, or whose subject is the sign-in (admin.spec.ts), starts its own session.
// The session is shared by every test of the worker, so no test using `adminTest` may sign `E2E_ADMIN` out or create
// or enrol that email again: each ends the session for the rest of the worker.

type AdminSession = Awaited<ReturnType<BrowserContext['storageState']>>;

// The fixture callbacks name their second argument `provide`: Playwright calls it `use`, which the React hooks
// lint rule mistakes for the React hook of that name.
export const adminTest = base.extend<{ publicRequest: APIRequestContext }, { adminSession: AdminSession }>({
  adminSession: [
    async ({ browser }, provide) => {
      const context = await browser.newContext({ baseURL: origin('app') });
      try {
        await signInAsAdmin(await context.newPage());
        await provide(await context.storageState());
      } finally {
        await context.close();
      }
    },
    { scope: 'worker' },
  ],
  storageState: async ({ adminSession }, provide) => {
    await provide(adminSession);
  },
  // The public site as an anonymous visitor sees it: the `request` fixture can carry the signed-in state above, so a
  // test that reads public answers beside an admin page asks for this one, which holds no cookie.
  publicRequest: async ({ playwright, baseURL }, provide) => {
    const context = await playwright.request.newContext({ baseURL });
    try {
      await provide(context);
    } finally {
      await context.dispose();
    }
  },
});
