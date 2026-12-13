import { randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';

import messages from '../../messages/es-ES.json';
import { DEMO_SHARED, DEMO_SHOP_HOSTS, DEMO_SHOPS } from '../fixtures/demo';
import { execIn, origin, serviceLogs } from '../support/e2e-stack';

// US-5.4 ACs 31 and 32 (guardrail 5, D-3): the search term is never logged and never stored.
// Proved against the running e2e stack (#363) with a marker nobody else types:
//   - the `app` service's output after a successful search and a no-result search,
//   - the output of the `app-no-db` service, whose database is unreachable, and its error page,
//   - a full data-only pg_dump after a click-through from the results to a shop.
// Every assertion is "absent" or "contains"; the failing search logs its fixed line several times
// per request (proxy, metadata, page), so no count is pinned.
//
// If the production server ever prints request URLs, the first test fails and the run goes to the
// human (decision D-A9); the test is not to be weakened.

test.describe.configure({ mode: 'serial', timeout: 180_000 });

const marker = `zq${[...randomBytes(10)].map((byte) => String.fromCharCode(97 + (byte % 26))).join('')}`;
// The demo part number "OC 1234" with a dot after every character: it finds the demo product
// through the part-number route, and this exact text occurs nowhere else.
const dotted = [...DEMO_SHARED.partNumber.replace(/[^A-Za-z0-9]/g, '')].join('.');
const secrets = [marker, dotted];
// S17.8 (AC 54): the keys of a search that finds the shared product (its brand and Tienda Demo Dos, one of its two
// shops), and a search that leaves nothing: Tienda Demo Cuatro has no Purflux among its "filtro" products.
const KEYED = { brand: 'marcademo', shop: DEMO_SHOPS[1].slug } as const;
const EMPTY_TERM = 'filtro';
const EMPTY = { brand: 'purflux', shop: DEMO_SHOPS[3].slug } as const;

/** The raw text, and the URL-encoded spellings of it, that must appear nowhere. */
const spellings = (term: string): string[] => [
  term,
  encodeURIComponent(term),
  term.replace(/\./g, '%2E'),
  new URLSearchParams({ q: term }).toString(),
];
const forbidden = secrets.flatMap(spellings);

const appLogs = () => serviceLogs('app');

function expectNoSecret(text: string, where: string): void {
  for (const spelling of forbidden) {
    expect(text.includes(spelling), `${where} holds ${spelling === marker ? 'the marker' : 'a spelling of a search term'}`).toBe(
      false,
    );
  }
}

test.describe('the search term is never logged or stored (AC 31, 32)', () => {
  let logBefore = '';

  test('the success and no-result searches and a click-through leave no trace in the app container output', async ({
    page,
    context,
    request,
  }) => {
    logBefore = appLogs();
    expect(logBefore, 'docker compose logs answered').toContain('Ready');

    // No result.
    const none = await request.get(`/buscar?q=${marker}`);
    expect(none.status()).toBe(200);
    // Success, through the part-number route (found only because normalisation drops the dots).
    const found = await request.get(`/buscar?q=${dotted}`);
    expect(found.status()).toBe(200);
    expect(await found.text()).toContain(DEMO_SHARED.title);

    // S17.8 (AC 54): the same searches with the three keys. The brand and the shop are the shared product's own, so
    // the keyed part-number search still finds it, and the marker still finds nothing.
    const keys = `&marca=${KEYED.brand}&tienda=${KEYED.shop}&orden=precio-desc`;
    const noneKeyed = await request.get(`/buscar?q=${marker}${keys}`);
    expect(noneKeyed.status()).toBe(200);
    const foundKeyed = await request.get(`/buscar?q=${dotted}${keys}`);
    expect(foundKeyed.status()).toBe(200);
    expect(await foundKeyed.text()).toContain(DEMO_SHARED.title);
    // A choice that leaves nothing: a real term, a shop and a brand no product of it has together. The answer is the
    // filter-empty page, so the state really was reached.
    const empty = await request.get(`/buscar?q=${EMPTY_TERM}&tienda=${EMPTY.shop}&marca=${EMPTY.brand}&orden=nombre`);
    expect(empty.status()).toBe(200);
    expect((await empty.text()).replace(/<script\b[\s\S]*?<\/script>/gi, '')).toContain(messages.Search.filterEmptyHeading);

    // A click from a filtered search: the card's shop link, with the keys in the address. The demo feeds are not
    // counted, so the click row (its source page is `/buscar`, never the query) is proved in integration
    // (tests/integration/go-counting.test.ts); here the click must leave the page and set no cookie, and the logs and
    // the dump below must hold nothing of the term or the keys.
    await page.goto(`/buscar?q=${dotted}${keys}`);
    await expect(page.getByTestId('category-card')).toHaveCount(1);
    const keyedShop = page.waitForRequest((req) => DEMO_SHOP_HOSTS.some((host) => new URL(req.url()).hostname === host));
    await page.getByTestId('category-card').locator('a[href^="/go/"]').first().click();
    await keyedShop;
    expect(await context.cookies()).toEqual([]);

    // A browser path as well: results, a card, the product page, the shop link.
    await page.goto(`/buscar?q=${dotted}`);
    await expect(page.getByTestId('category-card')).toHaveCount(1);
    await page.getByTestId('card-title').click();
    await expect(page).toHaveURL(new RegExp(`/producto/${DEMO_SHARED.slug}$`));
    const shop = page.waitForRequest((req) => DEMO_SHOP_HOSTS.some((host) => new URL(req.url()).hostname === host));
    await page.getByTestId('offer-go').first().click();
    await shop;
    expect(await context.cookies()).toEqual([]);

    // Let the container flush before reading.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const after = appLogs();
    expectNoSecret(after, 'the app container output');
    // The filter-empty term is a real word, so it is read in the slice this test added, and only there.
    expect(after.slice(after.startsWith(logBefore) ? logBefore.length : 0).toLowerCase(), 'the filtered search term').not.toContain(
      EMPTY_TERM,
    );

    // D-A9: the production server must print no request URL at all. The slice is the output written
    // since the first read; if the output was rotated, the whole of it is read.
    const added = after.startsWith(logBefore) ? after.slice(logBefore.length) : after;
    expect(added, 'the production server prints a request line').not.toMatch(/\b(GET|POST|HEAD|OPTIONS)\s+\//);
    expect(added, 'the production server prints a request path').not.toMatch(/\/(buscar|producto|go)\b/);
  });

  test('a failing search shows the generic error page and logs only a fixed code', async ({ browser }) => {
    // The `app-no-db` service is the Compose app's image with its own port and a database nobody listens on,
    // started by the global setup; it already runs, so this test starts and removes nothing.
    const failing = origin('app-no-db');
    // HTTP level: a 500 (the body is Next's empty error shell until the page hydrates).
    for (const term of secrets) {
      const response = await fetch(`${failing}/buscar?q=${encodeURIComponent(term)}`);
      expect(response.status, term).toBe(500);
      expect(response.headers.get('set-cookie')).toBeNull();
      const markup = (await response.text()).replace(/<script\b[\s\S]*?<\/script>/gi, '');
      expectNoSecret(markup, 'the error response outside script');
    }

    // Browser level: the site's generic error page, not the framework's English default.
    const context = await browser.newContext();
    const page = await context.newPage();
    const response = await page.goto(`${failing}/buscar?q=${marker}`);
    expect(response?.status()).toBe(500);
    const error = page.getByTestId('public-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText(messages.Error.heading);
    await expect(error).toContainText(messages.Error.body);
    expectNoSecret((await page.locator('body').innerText()).trim(), 'the visible error page');
    expect(await context.cookies()).toEqual([]);
    await context.close();

    const logs = serviceLogs('app-no-db');
    expect(logs, 'the failure is logged as a code').toContain('search: failed (');
    expectNoSecret(logs, 'the failing container output');
    expect(logs, 'the connection string reached the log').not.toContain('postgres://');
    expect(logs).not.toMatch(/\b(GET|POST|HEAD)\s+\//);
  });

  test('no database row holds the term after the searches and the click-through (AC 32)', async () => {
    const dump = execIn('db', ['sh', '-c', 'pg_dump --data-only -U "$POSTGRES_USER" "$POSTGRES_DB"'], { timeout: 120_000 });
    expect(dump.status, dump.stderr.slice(0, 300)).toBe(0);
    // The dump is real: it holds the demo catalogue, so an empty answer cannot pass this test.
    expect(dump.stdout).toContain(DEMO_SHARED.title);
    expectNoSecret(dump.stdout, 'the database dump');
  });
});
