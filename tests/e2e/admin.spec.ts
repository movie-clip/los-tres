import { expect, test, type Page } from '@playwright/test';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import {
  codeFor,
  createAdminWithCommand,
  enrolWithCommand,
  signInAs,
  signInAsAdmin,
  UNAVAILABLE_HINT,
  wrongCodeFor,
} from '../support/admin-e2e';
import { E2E_ADMIN, E2E_CODE_ADMIN } from '../support/e2e-stack';

// US-2.1 and US-2.2 against the e2e stack: the two admin commands, sign in with email, password and code,
// see the Spanish shell, sign out, and prove the cookie, header and refusal rules (US-2.1 AC 3, 9, 10, 12,
// 13, 15, 17, 23, 24, 25, 26, 27, 28; US-2.2 AC 10, 24, 27 to 31, 34, 35, 38). The e2e `app` gets SITE_URL
// from the stack (the address the browser opens, or the Origin check refuses the sign-in by design, D-16)
// and AUTH_SECRET and DATA_ENCRYPTION_KEY from .env.
//
// Serial within the file, and in the `serial` project: the commands write the admin tables. Only the command
// test creates an account (its own email). The three other tests that sign in through the form enrol
// E2E_CODE_ADMIN first: a new key has no used code, so none waits for the next 30 seconds and none depends
// on another. A key stays in a local variable (the rule is in admin-e2e.ts).
test.describe.configure({ mode: 'serial', timeout: 90_000 });

const EMAIL = E2E_ADMIN.email;
const CODE_EMAIL = E2E_CODE_ADMIN.email;
const CODE_PASSWORD = E2E_CODE_ADMIN.password;
const COOKIE = 'admin.session_token';

const admin = messages.Admin;
const signInT = createTranslator({ locale: 'es-ES', messages, namespace: 'Admin.SignIn' });

test.describe('the admin commands', () => {
  test('create-admin prints neither the email nor the password, enrol-admin prints one key, and its code signs in once (AC 3, AC 28; US-2.2 AC 1, 5, 10, 38)', async ({
    page,
    context,
  }) => {
    const email = 'e2e-create-admin@example.test';
    const password = 'e2e-create-admin-password-1';
    const out = createAdminWithCommand(email, password, 'admin e2e');
    // The command never echoes what it was given.
    expect(out).not.toContain(email);
    expect(out).not.toContain(password);

    const { key, lines } = enrolWithCommand(email);
    expect(lines).toEqual([
      'enrol-admin: enrolled, sessions ended',
      'enrol-admin: the key below is shown once and cannot be shown again',
      'enrol-admin: enter it in the authenticator app as a time-based key, 6 digits every 30 seconds',
      '<key>',
    ]);

    const code = codeFor(key, new Date());
    await signInAs(page, email, password, code);
    await expect(page.getByTestId('admin-identity')).toContainText(email);

    // The same three values again, as someone who saw them typed would send them.
    await context.clearCookies();
    await page.goto('/admin/acceso');
    await fill(page, email, password, code);
    const refusal = await submitRefused(page, email);
    expect(refusal).toContain(admin.SignIn.invalidCredentials);
    expect(await context.cookies()).toEqual([]);
  });
});

async function fill(page: Page, email: string, password: string, code: string): Promise<void> {
  await page.locator('#admin-email').fill(email);
  await page.locator('#admin-password').fill(password);
  await page.locator('#admin-code').fill(code);
}

/**
 * Submits the filled form, waits for the refusal and returns its text. The emptied fields mark the new
 * answer: a block from an earlier refusal stays on the page while the next one is on its way.
 */
async function submitRefused(page: Page, email: string): Promise<string> {
  await page.getByTestId('sign-in-submit').click();
  await expect(page.locator('#admin-password')).toHaveValue('', { timeout: 20_000 });
  await expect(page.locator('#admin-code')).toHaveValue('');
  await expect(page.locator('#admin-email')).toHaveValue(email);
  const block = page.getByTestId('admin-error');
  await expect(block).toBeVisible();
  if (await block.getByText(admin.SignIn.unavailable).count()) throw new Error(UNAVAILABLE_HINT);
  return block.innerText();
}

test.describe('anonymous visitors', () => {
  test('an anonymous request for the shell is sent to sign-in, with no cookie and nothing from the admin area (AC 17, D-10)', async ({
    request,
    page,
    context,
  }) => {
    const raw = await request.get('/admin', { maxRedirects: 0 });
    expect(raw.status()).toBeGreaterThanOrEqual(300);
    expect(raw.status()).toBeLessThan(400);
    expect(raw.headers().location).toContain('/admin/acceso');
    expect(raw.headers()['set-cookie']).toBeUndefined();
    // The redirect body may carry the page title (static copy); it carries no
    // shell content, identity or admin data.
    const body = await raw.text();
    for (const shown of [admin.Home.emptyBody, admin.Meta.homeTitle.split('{siteName}')[0], admin.Chrome.signedInAs, admin.Nav.feeds, EMAIL, 'admin-identity', 'admin-nav']) {
      expect(body).not.toContain(shown);
    }

    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/acceso/);
    await expect(page.getByTestId('admin-notice')).toHaveText(signInT('signInRequired', { hours: 8 }));
    await expect(page.getByTestId('admin-identity')).toHaveCount(0);
    await expect(page.getByTestId('admin-nav')).toHaveCount(0);
    expect(await context.cookies()).toEqual([]);
  });

  test('the sign-in page is Spanish, labelled, noindex, no-store and sets no cookie (AC 8, 12, 23, 24, 27)', async ({
    page,
    context,
    request,
  }) => {
    const response = await page.goto('/admin/acceso');
    expect(response?.status()).toBe(200);
    const headers = response?.headers() ?? {};
    expect(headers['set-cookie']).toBeUndefined();
    expect(headers['x-robots-tag']).toMatch(/noindex/);
    expect(headers['cache-control']).toMatch(/no-store/);

    await expect(page.locator('html')).toHaveAttribute('lang', /^es/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('heading', { level: 1, name: admin.SignIn.heading })).toBeVisible();
    await expect(page.getByLabel(admin.SignIn.emailLabel)).toBeVisible();
    await expect(page.getByLabel(admin.SignIn.passwordLabel)).toHaveAttribute('type', 'password');
    await expect(page.getByRole('button', { name: admin.SignIn.submit })).toBeVisible();

    // No sign-up, recovery, remember-me, public link, footer or checkbox (AC 1, ux check 6 and 1).
    await expect(page.getByRole('contentinfo')).toHaveCount(0);
    await expect(page.locator('main a')).toHaveCount(0);
    await expect(page.locator('input[type="checkbox"]')).toHaveCount(0);
    expect(await page.locator('body').innerText()).not.toMatch(/olvid|registr|recuérd|recuerd/i);
    expect(await context.cookies()).toEqual([]);

    const raw = await request.get('/admin/acceso');
    expect(raw.headers()['set-cookie']).toBeUndefined();
  });

  test('an anonymous sign-up or reset looking path under /admin goes to sign-in, outside /admin it is the ordinary 404, and no cookie (AC 1)', async ({
    request,
  }) => {
    for (const url of ['/admin/registro', '/admin/registrarse', '/admin/olvide-contrasena', '/admin/restablecer']) {
      const response = await request.get(url, { maxRedirects: 0 });
      expect(response.status(), url).toBe(307);
      expect(response.headers()['location'], url).toMatch(/\/admin\/acceso/);
      expect(response.headers()['set-cookie'], url).toBeUndefined();
    }
    for (const url of ['/registro', '/api/auth/sign-up/email', '/api/auth/forget-password']) {
      const response = await request.get(url, { maxRedirects: 0 });
      expect(response.status(), url).toBe(404);
      expect(response.headers()['set-cookie'], url).toBeUndefined();
    }
  });

  test('an anonymous unmatched /admin path goes to sign-in and reveals no admin 404 (AC 1)', async ({ request }) => {
    const response = await request.get('/admin/no-existe', { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers()['location']).toMatch(/\/admin\/acceso/);
    expect(response.headers()['set-cookie']).toBeUndefined();
    const body = await response.text();
    // Only the body copy is unique to the admin 404: its heading and link text equal the public 404's,
    // and Next embeds the public not-found payload in every admin redirect body.
    expect(body).not.toContain(admin.NotFound.body);
  });
});

test.describe('a failed sign-in', () => {
  test('a wrong password, an unknown email and a right password with a wrong code show the same message and start nothing (AC 10, 12; US-2.2 AC 24, 29, 30, 34)', async ({
    page,
    context,
  }) => {
    const setCookies: string[] = [];
    page.on('response', (response) => {
      const value = response.headers()['set-cookie'];
      if (value) setCookies.push(value);
    });
    const { key } = enrolWithCommand(CODE_EMAIL);
    await page.goto('/admin/acceso');

    // After each refusal the email stays, and the password and the code are cleared (submitRefused).
    await fill(page, CODE_EMAIL, 'definitely-wrong', codeFor(key, new Date()));
    const wrongPasswordText = await submitRefused(page, CODE_EMAIL);
    expect(wrongPasswordText).toContain(admin.SignIn.errorTitle);
    expect(wrongPasswordText).toContain(admin.SignIn.invalidCredentials);

    await fill(page, 'nobody-here@example.test', 'definitely-wrong', '123456');
    expect(await submitRefused(page, 'nobody-here@example.test')).toBe(wrongPasswordText);

    await fill(page, CODE_EMAIL, CODE_PASSWORD, wrongCodeFor(key, new Date()));
    expect(await submitRefused(page, CODE_EMAIL)).toBe(wrongPasswordText);

    expect(await context.cookies()).toEqual([]);
    expect(setCookies).toEqual([]);
    await expect(page).toHaveURL(/\/admin\/acceso/);
  });

  test('empty and malformed input show the field messages and no error block (AC 11)', async ({ page, context }) => {
    await page.goto('/admin/acceso');
    await page.getByTestId('sign-in-submit').click();
    await expect(page.locator('#admin-email-error')).toHaveText(admin.SignIn.emailRequired);
    await expect(page.locator('#admin-password-error')).toHaveText(admin.SignIn.passwordRequired);
    await expect(page.locator('#admin-code-error')).toHaveText(admin.SignIn.codeRequired);
    await expect(page.getByTestId('admin-error')).toHaveCount(0);

    await fill(page, 'no-at-sign', 'x', '12345');
    await page.getByTestId('sign-in-submit').click();
    await expect(page.locator('#admin-email-error')).toHaveText(admin.SignIn.emailInvalid);
    await expect(page.locator('#admin-code-error')).toHaveText(admin.SignIn.codeInvalid);
    expect(await context.cookies()).toEqual([]);
  });

  test('a sign-in posted with another Origin, or none, is refused and sets no cookie; the site origin succeeds (AC 16, D-16)', async ({
    playwright,
    request,
    baseURL,
  }) => {
    // The no-JavaScript form post, as another site's page would make it: the
    // action's hidden fields are public in the sign-in page, the Origin is not
    // ours to choose when a browser sends it, so it is set here directly.
    const html = await (await request.get('/admin/acceso')).text();
    const hidden: Record<string, string> = {};
    for (const match of html.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)) {
      hidden[match[1].replace(/&amp;/g, '&')] = (match[2] ?? '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    }
    expect(Object.keys(hidden).length).toBeGreaterThan(0);

    // One right code for every post. The control comes last: it shows that the code was still good and not
    // used, so the Origin alone refused the posts before it.
    const { key } = enrolWithCommand(CODE_EMAIL);
    const code = codeFor(key, new Date());

    // A fresh client per post, so no answer depends on a cookie from an earlier one.
    const post = async (origin: string | null) => {
      const client = await playwright.request.newContext({ baseURL });
      try {
        const response = await client.post('/admin/acceso', {
          headers: origin === null ? {} : { origin },
          multipart: { ...hidden, email: CODE_EMAIL, password: CODE_PASSWORD, code },
          maxRedirects: 0,
        });
        return { status: response.status(), headers: response.headers(), text: await response.text() };
      } finally {
        await client.dispose();
      }
    };

    const site = new URL(baseURL ?? 'http://127.0.0.1');
    const refused: (string | null)[] = [
      'http://evil.example',
      'null',
      `${site.protocol}//${site.hostname}:1`,
      `${site.protocol === 'https:' ? 'http:' : 'https:'}//${site.host}`,
      null,
    ];
    for (const origin of refused) {
      const response = await post(origin);
      expect(response.headers['set-cookie'], String(origin)).toBeUndefined();
      expect(response.headers.location ?? '', String(origin)).not.toMatch(/\/admin\/?$/);
    }

    // Control: from the site's own origin the same post signs in, as a browser with no script would send it.
    const own = await post(site.origin);
    if (own.status === 200 && own.text.includes(admin.SignIn.unavailable)) throw new Error(UNAVAILABLE_HINT);
    expect(own.headers['set-cookie'] ?? '').toContain(COOKIE);
    expect(own.headers.location ?? '').toMatch(/\/admin\/?$/);
  });
});

test.describe('signing in and out', () => {
  test('lands in the Spanish shell with one HttpOnly, same-site, 8-hour cookie (AC 9, 12, 13, 25, 27)', async ({
    page,
    context,
  }) => {
    const { key } = enrolWithCommand(CODE_EMAIL);
    await signInAs(page, CODE_EMAIL, CODE_PASSWORD, codeFor(key, new Date()));
    await expect(page).toHaveURL(/\/admin\/?$/);

    // The shell: header, identity, nav, heading, sign-out.
    await expect(page.getByTestId('admin-header')).toBeVisible();
    await expect(page.getByTestId('admin-identity')).toContainText(admin.Chrome.signedInAs);
    await expect(page.getByTestId('admin-identity')).toContainText(CODE_EMAIL);
    await expect(page.getByRole('heading', { level: 1, name: admin.Home.heading })).toBeVisible();
    await expect(page.getByText(admin.Home.emptyBody)).toBeVisible();
    await expect(page.getByTestId('admin-sign-out')).toHaveText(admin.Chrome.signOut);
    await expect(page.getByRole('contentinfo')).toHaveCount(0);

    // Nothing in the menu leads nowhere: the live links are the shell's own home, the shops page, since
    // S4.2 (AC 9) the category mapping screen, since S18.1 the category tree and since S2.4 (AC 7) the
    // products screen; the review entry has no page and is still a placeholder.
    const nav = page.getByTestId('admin-nav');
    expect(await nav.locator('a').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual([
      '/admin',
      '/admin/tiendas',
      '/admin/categorias',
      '/admin/arbol',
      '/admin/productos',
    ]);
    await expect(nav.getByRole('link', { name: admin.Nav.products })).toHaveAttribute('href', '/admin/productos');
    await expect(nav.getByText(admin.Nav.review)).toBeVisible();
    await expect(nav.getByRole('link', { name: admin.Nav.review })).toHaveCount(0);

    // The one cookie.
    const cookies = await context.cookies();
    expect(cookies.map((cookie) => cookie.name)).toEqual([COOKIE]);
    const [cookie] = cookies;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Strict');
    expect(cookie.path).toBe('/');
    const lifetime = cookie.expires - Date.now() / 1000;
    expect(lifetime).toBeGreaterThan(7.9 * 3600);
    expect(lifetime).toBeLessThan(8.1 * 3600);
    // Opaque: nothing readable in the value.
    const value = decodeURIComponent(cookie.value);
    expect(value).not.toContain('@');
    expect(value.toLowerCase()).not.toContain('example');
    expect(value).not.toContain(CODE_PASSWORD);
    // Not reachable from script.
    expect(await page.evaluate(() => document.cookie)).toBe('');
  });

  test('admin pages are noindex and no-store, and a signed-in visit to sign-in goes on to the shell (AC 23, 24)', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    const response = await page.goto('/admin');
    expect(response?.headers()['x-robots-tag']).toMatch(/noindex/);
    expect(response?.headers()['cache-control']).toMatch(/no-store/);
    expect(response?.headers()['set-cookie']).toBeUndefined();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

    await page.goto('/admin/acceso');
    await expect(page).toHaveURL(/\/admin\/?$/);
  });

  test('a signed-in visit to an unmatched /admin address shows the admin 404 with admin chrome and no public footer (AC 1)', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    for (const url of ['/admin/registro', '/admin/no-existe']) {
      const response = await page.goto(url);
      expect(response?.status(), url).toBe(404);
      await expect(page.getByRole('heading', { name: admin.NotFound.heading }), url).toBeVisible();
      await expect(page.getByText(admin.NotFound.body), url).toBeVisible();
      await expect(page.getByTestId('admin-identity'), url).toBeVisible();
      await expect(page.getByRole('contentinfo'), url).toHaveCount(0);
      await expect(page.getByText(messages.NotFound.body), url).toHaveCount(0);
    }
  });

  test('signing out ends the session on the server, clears the cookie and lands on sign-in (AC 15, 20)', async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    await signInAsAdmin(page);
    const [live] = await context.cookies();
    expect(live.name).toBe(COOKIE);

    await page.getByTestId('admin-sign-out').click();
    await expect(page).toHaveURL(/\/admin\/acceso\?aviso=salida/);
    await expect(page.getByTestId('admin-notice')).toHaveText(admin.SignIn.signedOut);
    expect((await context.cookies()).filter((cookie) => cookie.name === COOKIE)).toEqual([]);

    // The back button never redisplays the shell from cache.
    await page.goBack();
    await expect(page.getByTestId('admin-identity')).toHaveCount(0);

    // Another browser holding the old value is anonymous (the session is gone on the server).
    const other = await browser.newContext({ baseURL });
    await other.addCookies([{ name: live.name, value: live.value, domain: live.domain, path: '/', httpOnly: true, sameSite: 'Strict' }]);
    const otherPage = await other.newPage();
    await otherPage.goto('/admin');
    await expect(otherPage).toHaveURL(/\/admin\/acceso/);
    await expect(otherPage.getByTestId('admin-identity')).toHaveCount(0);
    await other.close();
  });

  test('a forged cookie is treated as no cookie (AC 19)', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    const host = new URL(baseURL ?? 'http://127.0.0.1').hostname;
    await context.addCookies([{ name: COOKIE, value: 'forged.value', domain: host, path: '/' }]);
    const page = await context.newPage();
    const response = await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/acceso/);
    expect(response?.headers()['set-cookie']).toBeUndefined();
    await expect(page.getByTestId('admin-identity')).toHaveCount(0);
    await context.close();
  });
});

test.describe('the public site is unchanged (AC 26)', () => {
  test('shows no link to the admin area and keeps its header, footer and no cookie', async ({ page, context }) => {
    // The two pages that need no owner identity (the others answer 500 while it is blank).
    for (const url of ['/', '/como-nos-financiamos']) {
      const response = await page.goto(url);
      expect(response?.headers()['set-cookie'], url).toBeUndefined();
      await expect(page.locator('a[href^="/admin"]'), url).toHaveCount(0);
      await expect(page.getByRole('contentinfo'), url).toHaveCount(1);
    }
    expect(await context.cookies()).toEqual([]);
  });
});
