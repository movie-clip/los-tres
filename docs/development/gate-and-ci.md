# Gate and CI

`npm run gate` is `npm run check` (`db:up`, then `lint`, `typecheck` and `test`
side by side through `scripts/run-parallel.mjs`, which prints each step's output
as one block when the step ends and exits 1 if any step failed), then
`test:e2e`. It has no `stack:up` step: it neither starts, rebuilds nor leaves up
the development app, and the development database is not read or written by the
e2e (`check` still runs `db:up`, so the `db` service is up after it, for the
integration tests below). The e2e project is the development project's name
followed by `-e2e`, and its image that name followed by `-app`: `los-tres-e2e`
and `los-tres-e2e-app` unless `.env` sets `COMPOSE_PROJECT_NAME`, `<name>-e2e`
and `<name>-e2e-app` when it does. The e2e global setup (#363) builds the app
image (a cache hit when the development image is current), then
starts the e2e Compose project from `compose.yaml` plus
`tests/e2e/compose.e2e.yaml`: a fresh database on a fresh volume (no host port),
the app on `127.0.0.1:<E2E_APP_PORT>` and three variant apps on the next three
ports (no database, local flag off, local flag on). It imports the demo feeds
into each database that needs them and creates the two e2e admins (`E2E_ADMIN`
and `E2E_CODE_ADMIN`). The e2e run needs `AUTH_SECRET` and `DATA_ENCRYPTION_KEY`
in `.env`, which Compose passes to the app; without either the admin specs fail.
The global
teardown writes `test-results/e2e-stack.log`, removes the project with its volume
(`down --volumes --remove-orphans`) and fails if any container, volume or network
of the project is left. It runs after a green run, a failed test, a setup that
threw and Ctrl-C, so the run leaves nothing behind. After a run that was killed
(a second Ctrl-C, a closed terminal) the next run's setup removes the leftovers
first; by hand: `docker compose -p <e2e project> down --volumes --remove-orphans`
(`los-tres-e2e`, or the `COMPOSE_PROJECT_NAME` of `.env` followed by `-e2e`).
No spec starts or stops a container between the first and the last browser test:
verbs and probes run by `docker compose exec` in the running stack, through
`tests/support/e2e-stack.ts`. Playwright has two projects, `chromium` (every
spec that does not write the main e2e database, in parallel) and then `serial`
(the specs that write it, one worker; `SERIAL_SPECS` in `playwright.config.ts`
lists five: `admin`, `admin-categories`, `admin-feeds`, `admin-products` and
`catalogue-file-flow`). A spec that only runs verbs in the no-database app or
writes only the database of a flag variant app is `chromium`. `typecheck` in the
gate covers both `tsconfig.json` and `tsconfig.cli.json`. Its two cost tests
(`category-fit-cost`, `sitemap-performance`) assert a query-count ceiling
instead of a time, and their timings run on demand with `npm run test:timing`,
which writes them to `timing-results/`. `test:timing` runs six files in
`tests/timing/` (`search-cost` (five tables, five tests: `search-cost` and `search-six-shops-cost`, the default search at two and at six shops per product; `search-filters-cost` and `search-filters-six-shops-cost`, S17.8, each of the three sorts, a brand, a shop and a brand with a shop, page 1 and last, with and without a car, a row read against 250 ms and 3 times the no-car median; and `search-spread-cost`, the four-shop spread fixture with the default sort, whose with-car median is read against the unchanged search, not against a limit; it runs in about 80 to 85 s, and `npm run test:timing -- search-cost` selects this file only), `search-panel-cost` (the `/api/buscar` route, S19.4),
`category-fit-cost` (seven tables: the 5,000-product category, the engine-oil category and a
six-shop table, S19.6, seeded with `seedEngineOilCostCategory({ shopsPerProduct: 6 })`; the default stays two shops; and the two shop-filter tables of S19.12, `category-shop-filter-two-offers-cost` and `category-shop-filter-six-shops-cost`, each with no shop, one shop and three shops chosen, page 1 and last, with and without a car; and the two price-range tables of S17.7, `category-price-range-plain-cost` (the 5,000-product listing) and `category-price-range-six-shops-cost` (the engine-oil listing and its group with six shops), each with a range of one end and of both), `sitemap`, `admin-sources-cost` (`listSourcesForAdmin()`, the two reads of `/admin/tiendas`, at 10,000 and at 50,000 invented offers, #383; it prints a 500 ms threshold and a growth ratio for a person to read, and asserts only the 3,000 ms ceiling and its row counts), and `category-page-weight`, which writes the bytes of one
category page of 24 cards at two and at six shops per product, with no shop and with one shop chosen (the `shop chosen` and `chosen read` columns), and asserts no size); in the first
three and in `admin-sources-cost` every measured call is checked against `CEILING_MS` (3,000 ms), and the
first call at or over it ends that test after the table is written, with every
row kept and the rows not finished marked `cut short` or `not measured`. The gate has no
migrate step, and the app container migrates on start. The integration tests
use their own databases on the same `db` service (0010): each run drops and
migrates a template, `<DB_NAME>_tpl_test`, from nothing and clones it into one
database per Vitest worker, `<DB_NAME>_w<n>_test` (n = 1 to the worker count).
The template and the clones stay in PostgreSQL after a run; the next run drops
them (and any old `<DB_NAME>_test`), so a failed run can be inspected. Test
files run in parallel, one per worker. The default worker count is
`min(8, CPUs - 1)`, at least 1; the optional `INTEGRATION_WORKERS=<n>` set in
the shell (Bash: `INTEGRATION_WORKERS=2 npm run test:integration`; PowerShell:
`$env:INTEGRATION_WORKERS=2; npm run test:integration`) sets it; `.env` is
not read for it. A value that is not a positive whole number fails the run.

Autovacuum is off on the migrated tables of these databases (system catalogs
keep it), and each test file starts from the template's rows and planner
statistics (`tests/support/planner-state.ts`), so its query plans do not depend
on the files before it. This setup answers two CI timeouts (#761). Planner
statistics left on a worker's tables by an earlier file are their best-supported
cause; it was not proven on the runner. A file's start waits at most 10 s for a
lock. Any lock wait over that bound on the worker's database fails the file
with "An earlier test file on this worker left a statement running". The usual
cause is a statement the file before it on that worker left running, so look
there first; a session opened by hand on that database that holds a lock gives
the same message. The database log names the process that holds the lock. The
worker databases log statements over 1 s and lock waits,
and an autovacuum pass that still runs on one of those tables (anti-wraparound)
is logged too. These lines are in the `db` container's log. The CI
`integration` job prints the whole database log when it fails.

Budgets on the dev machine (0006 rules 13 to 15): `check` 90 s, integration
60 s, e2e 90 s, full gate 4 min, an alarm that never blocks a story: the
integration review wraps its one `npm run check` in `time` and reports that wall
time next to its budget, and over it is one line in the close-out report and the pull request
body, with no separate timing runs (0006 amendment 2026-12-04); it also reports
the tests added and removed per level (the e2e and full-gate times are not
measured in every run, 0006 amendment 2026-12-03).

**Time in tests (0006, § Amendment 2026-11-23).** The unit, integration and
support test files do not use `Date.now()`, `performance.now()`,
`process.hrtime`, `process.uptime()` or `new Date()` with no argument, except on
a line marked `// eslint-disable-next-line no-restricted-syntax -- clock:
<reason>`. ESLint flags exactly those forms; aliased or computed access, SQL
time functions and sleeps are not flagged and fall to the integration review
(0006 names them). Real timings are `npm run test:timing`, never a gate step.
The e2e tests are outside that rule.

**CI (D-5, D-6).** `.github/workflows/gate.yml` runs on every pull request, on
`ubuntu-latest`, as three parallel jobs and an aggregator, each working job with
a fresh `.env` from `npm run env:init` (random secrets, `SEED_DEMO_DATA=true`,
blank owner identity): `static` (`npm run lint`, `typecheck`, `test:unit`),
`integration` (`npm run db:up`, `test:integration`) and `e2e` (the Playwright
browser, then `npm run test:e2e`). CI runs no `npm run gate` or `npm run check`:
it runs the same steps as the local gate, split across the three jobs, and the
same browser tests; no test is tagged and no project filters by grep. The fourth
job, `gate`, is the required check: it needs the other three, always runs, and
fails unless all three succeeded (a failed, cancelled or skipped job fails it).
Do not make `static`, `integration` or `e2e` required checks. The `e2e` job
caches the Playwright browser (`~/.cache/ms-playwright`) on the
`@playwright/test` version locked in `package-lock.json`, with no `restore-keys`;
`gate.yml` runs only on pull requests, so the cache is scoped to each pull
request's own ref: its first run misses and its later pushes hit. The full
browser suite is the `e2e` job of this check; a red one is fixed on the pull
request. When the e2e job fails, it
uploads `test-results/` (the trace and screenshot of each
failing test, which `playwright.config.ts` keeps on failure only, and
`e2e-stack.log`, the e2e stack's logs) as a workflow
artifact for 7 days; the `e2e` copies of `gate-repeat.yml` do the same from an
identical step (#361). A trace may hold the ephemeral CI admin session and test credentials, in
a public repository's artifacts (#361).
