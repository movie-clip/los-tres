# 0006 — Quality gate: ESLint, tsc, Vitest, Playwright

Status: accepted, 2026-10-12. Revised 2026-10-16 for the price-comparison
scope. Amended 2026-11-23: time in tests (below). Amended 2026-11-24: test
levels, the fast check and budgets (the last section). Amended 2026-11-24
(issue #363, owner rulings D-3 to D-6, D-9 to D-11 of run
2026-11-24-363-e2e-own-stack): the e2e run builds, starts and removes a Compose
project of its own, and the gate is `check` then the e2e run, with no
`stack:up` step (rules 7, 8 and 13, and the closing section). Amended
2026-11-26 (issue #398, owner ruling #397 D-14): the browser-test ceiling, rule
16 (the last section). Amended 2026-12-03 (run 2026-12-03-e2e-on-pull-request):
the full browser suite is the pull request's gate (rules 8, 13 and 14, and the
section "Amendment 2026-12-03"). Amended 2026-12-04 (issue #519): tests ride
with the build lane (rules 8, 10, 13 and 14, and the last section).
Amended 2026-12-12 (issue #669): what journeys J5, J6 and J7 walk today (the
section "Amendment 2026-12-12: what journeys J5, J6 and J7 walk").
Amended 2026-12-12 (issue #669): `check` runs its steps side by side (rule 8, and
the section "Amendment 2026-12-12: the check runs its steps side by side").

## Decision

The gate every slice must pass:

- **ESLint** for lint
- **`tsc --noEmit`** for types
- **Vitest** for unit and integration tests, integration tests against a real
  PostgreSQL
- **Playwright** for what only a browser or the built server can show, as the
  2026-11-24 amendment lists (rule 12); it replaces the key flows first listed
  here.

The first slice that adds code puts the exact commands in `CLAUDE.md` §
Commands.

## Why

`CLAUDE.md` requires a lint and a test command as the gate. These are the
standard tools for TypeScript and Next.js, and agents know them well.

## Consequences

Each guardrail gets tests of its own:

- offers from an unapproved feed, and hidden products or offers, are never
  public;
- the importer refuses any source that is not a registered feed;
- admin routes reject anonymous requests on the server;
- money stays in integer cents;
- the click log holds no IP, user agent or cookie.

Tests import from local fixture feed files and never call a live network.

## Amendment 2026-11-23: time in tests

Owner ruling, run 2026-11-23-no-clock-in-gate (issue #348). The gate's result
must not depend on how fast or how loaded the machine is.

**Scope.** Rules 1 to 4 apply to the `unit` and `integration` Vitest projects
(`tests/unit`, `tests/integration`, and the shared files in `tests/support`).
The e2e tests are outside rules 1 to 4. Rule 5 is pinned over `vitest.config.mts`,
the `package.json` scripts and `gate.yml`, and, to keep the timing suite out of
every other job, over the text of every file in `.github/workflows/`. The rule 6
pin also reads both Vitest configs, `playwright.config.ts`, the sources in
`tests/e2e` and `tests/timing`, and every workflow. Rule 7 applies to pull
requests, not to test files, and no pin reads it.

1. **No test decides its result by reading the clock.** `Date.now()`,
   `performance.now()`, `process.hrtime`, `process.uptime()` and `new Date()`
   with no argument are not used, and no assertion compares an elapsed time with
   a limit. A cost is asserted on what the machine's speed cannot change, such as
   the number of queries or the bytes pulled from a source.
2. **A stored time compared with the present** (a click time, a session end)
   uses fake timers, or a window of at least one minute, and the line carries
   exactly this directive, with a reason of at least ten characters:
   `// eslint-disable-next-line no-restricted-syntax -- clock: <why load cannot reach it>`.
   No other way of switching the rule off is accepted: not a same-line or
   file-level directive, not a bare one, not a rule list, not an inline
   `eslint no-restricted-syntax` setting.
3. **No fixed sleep decides a result.** A test waits for a state it can observe,
   such as a lock wait in `pg_stat_activity` or a promise the code under test
   resolves.
4. **A timeout guards against a hang; it is not a speed requirement.** It is set
   at least ten times above the test's duration on the development machine. A
   file-level `testTimeout` setting (`vi.setConfig`) counts, as does a number on
   one test.
5. **Real timings live in `tests/timing/`** and run with `npm run test:timing`
   (`vitest.timing.config.mts`, one worker), on demand. No gate step runs them,
   and the required `gate.yml` workflow does not. The one workflow job that runs
   them is the `timing` job of the manual `gate-repeat.yml` workflow (rule 7): it
   prints the tables in its summary and does not fail on a slow or failing
   timing, only when its own setup fails. A change to a query they measure runs
   them and records the table in its report.
6. **No test is retried automatically**, locally or on CI: no Vitest `retry`, no
   Playwright `retries` above 0, no retry flag in a script, no retry or
   `continue-on-error` in a workflow. No job lets a failing command pass (a
   shell `||`, `set +e`, a trailing `; true`), except the `timing` job of
   `gate-repeat.yml`, which keeps the exit code of `test:timing` to report it,
   and one line of its `plan` job whose next lines fail the job on anything but
   a 40-character commit. The copies of `gate-repeat` are independent runs the
   owner starts, and its timing job runs the suite twice as two measurements
   (alone, then beside busy loops): neither is a retry.
7. **A pull request that changes how tests execute is repeated before it is
   merged.** The owner starts `gate-repeat` on it (input `pr`): five copies of
   the gate, all green; ten copies when the change touches the worker count, the
   test-database setup or reset, or the CI job layout. The pull request body
   links that run. A red copy is a finding to explain, not a run to start again
   until it passes. "How tests execute" means `vitest.config.mts`,
   `vitest.timing.config.mts`, `playwright.config.ts`,
   `tests/support/global-setup.ts`, `tests/support/test-database-env.ts`,
   `tests/support/env.ts`, `tests/support/db.ts`,
   `tests/support/planner-state.ts`, `tests/support/e2e-stack.ts`,
   `tests/e2e/global-setup.ts`, `tests/e2e/global-teardown.ts`,
   `tests/e2e/compose.e2e.yaml`, the files in `tests/e2e/db-init/`, any file in
   `.github/workflows/`, the `test*`,
   `gate*`, `check*`, `db:*` and `stack:*` scripts in `package.json`, and the `db` service
   in `compose.yaml`. Nothing enforces rule 7 by machine: the owner checks it
   before merging and the integration review checks it, and no pin reads a pull
   request's body or diff. A change from a file outside that list that alters
   execution (a test that opens its own connection pool, for example) is not
   caught by the list; the integration review names it.

   **The case rule 7 cannot cover.** Two pull requests cannot be repeated
   before they are merged: the one that adds `gate-repeat.yml` while the file is
   not yet on `main` (a manual workflow cannot be started until its file is on
   the default branch), and a pull request from a fork that changes
   `gate-repeat.yml` or `gate.yml`. For those the owner merges on the `gate`
   check and starts the repeat run on `main` afterwards.

   A same-repository pull request that changes `gate-repeat.yml`, or the steps or
   job settings of `gate.yml` (the drift pin requires `gate-repeat.yml` to change
   with them), is repeated by starting `gate-repeat` on the pull request's own
   branch with `pr` set to its number. The jobs run as written in the file the
   dispatch started from, so that branch's `gate-repeat.yml` runs, and every job
   checks out the pull request's merge commit, so the copies run that commit's
   code, tests, `package.json` scripts and pins. Started on `main` instead, the
   jobs run `main`'s `gate-repeat.yml`, not the pull request's. That a dispatch
   uses the workflow file at the branch it is started from is expected from
   GitHub's documentation; neither the repository nor a run has shown it, and
   the first such dispatch will confirm it.

**What enforces them.**

| Rule | Checked by |
|---|---|
| 1, 2 | ESLint, the `no-restricted-syntax` block for `tests/unit`, `tests/integration` and `tests/support` in `eslint.config.mjs`, with `reportUnusedDisableDirectives` as an error; `tests/timing` and `tests/e2e` are left out of the block. Pinned by `tests/unit/eslint-guardrails.test.ts`. |
| 2 | The directive form is also held by `tests/unit/gate-determinism.test.ts`, which fails on any other `eslint-disable` or inline setting that covers the rule. |
| 5 | `tests/unit/gate-determinism.test.ts`, pinned: no project of `vitest.config.mts` includes `tests/timing`; no script the gate reaches, by a call, a `pre` or `post` hook or an install step, runs the timing config; `gate.yml` does not name it; and no job of any workflow but the `timing` job of `gate-repeat.yml` runs or names the timing suite (`test:timing`, `vitest.timing`, `tests/timing`, `.timing.test`), while that job does run `npm run test:timing`. The pins read `package.json` and workflow text only. |
| 5 (the `timing` job) | Review, not pinned: that the job is report-only. The pin lets the job swallow a failure; none requires it to. A job that reaches the suite through a script the pins do not walk (a workflow step calling another npm script) is not seen. |
| 6 | `tests/unit/gate-determinism.test.ts`, pinned: neither Vitest config sets `retry`, `playwright.config.ts` sets no `retries` above 0, no `package.json` script has a retry flag, no test source (`tests/unit`, `integration`, `support`, `e2e`, `timing`) asks for a retry, and no line of any workflow has `retry`, `retries`, `rerun` or `continue-on-error`. In every job of every workflow but `gate-repeat.yml`'s `timing`, no line has a shell `\|\|`, `set +e`, a trailing `; true`, `; :` or `; exit 0`, a bare `exit 0` or a custom `shell: ... {0}`; the one line allowed is the `\|\| sha=''` of `plan`, and a second pin holds the check after it. |
| 6 (limits) | Review, not pinned: a failure swallowed with no pinned word (a pipe into `tee`, `cmd &` then `wait`, a `trap` that changes the status, `if cmd; then :; fi`, a script file a step calls). |
| 7 (copies equal the gate) | `tests/unit/gate-determinism.test.ts`, pinned: `gate.yml` has three working jobs, `static`, `integration` and `e2e`, and `gate-repeat.yml` has one copy job for each (`copy-static`, `copy-integration`, `copy-e2e`, no working job without a copy); the steps of each copy job equal those of its `gate.yml` job, step by step, the checkout `ref` from `plan` being the one allowed difference and present once; every other job setting but `name`, `needs` and `strategy` is equal, `timeout-minutes` included; the steps of the three jobs together are the steps of the local `npm run gate`, with `test` as `test:unit` and `test:integration`, and no `gate.yml` line runs `npm run gate` or `npm run check`; neither workflow sets top-level `env` or `defaults`. The pins read text with no YAML parser. |
| 7 (the check name, the trigger) | `tests/unit/gate-determinism.test.ts`, pinned: `gate.yml` has four checks, `static`, `integration`, `e2e` and `gate`, and `gate` is the aggregator (it needs the other three, runs always, and fails unless all three are `success`); the copy jobs are named `repeat <n> static`, `repeat <n> integration` and `repeat <n> e2e`; no job of `gate-repeat.yml` has the id or the name `gate`, and the workflow is not named `gate`; its only trigger is `workflow_dispatch`. Review, not pinned: a check name built by an expression, a job named `gate` through a YAML anchor or merge key, a reusable-workflow job, another workflow that dispatches this one, an `on:` written as an inline mapping (the pin fails closed on it). |
| 7 (what `pr` tests) | `tests/unit/gate-determinism.test.ts`, pinned: `plan` writes its outputs (`attempts`, `ref`) from two lines only, assigns `ref` only as `''` or, after the merge-commit check and its `exit 1`, the 40-character commit, and writes no `GITHUB_ENV`, `GITHUB_PATH` or `set-output`; the `ref` output is wired from `plan`'s own step; and every checkout of every job but `plan` takes exactly `ref: ${{ needs.plan.outputs.ref }}`, so all jobs test one commit. Review, not pinned: that this merge ref is what `gate` tests, that `git ls-remote` works on a real pull request, and a `ref` set by `read`, `printf -v`, `eval` or a script file a step calls. |
| 7 (inputs) | `tests/unit/gate-determinism.test.ts`, pinned: `plan` tests `runs` and `pr` with a bash `[[ $X =~ ^...$ ]]` over the whole value, and the pattern, run as a JavaScript RegExp, takes and refuses the sample values listed in the test; no input goes through `grep`; each check is followed by an `::error` line and `exit 1`, in the order `runs`, `pr`, `git ls-remote`, matrix. Review, not pinned: that bash `=~` behaves as the RegExp does; no test runs bash, so the first dispatch is the check. |
| 7 (permissions, secrets) | `tests/unit/gate-determinism.test.ts`, pinned: `gate-repeat.yml` has one top-level `permissions` block that is exactly `contents: read`, no job sets its own, and no line names `secrets`. Review, not pinned: the repository's own Actions settings on GitHub (fork pull request approval, default token permissions), which the owner holds. |
| 7 (copies run side by side) | `tests/unit/gate-determinism.test.ts`, pinned: the strategy of each of the three copy jobs has `fail-fast: false` and its matrix from `plan`, and sets no `max-parallel`. Review, not pinned: `matrix.include`, `matrix.exclude` or an extra matrix axis, a matrix job beyond the three copy jobs, and the workflow `concurrency` setting. |
| 7 (never required) | Review, not pinned: that `gate-repeat` is not a required check and `gate` is. That is the branch ruleset on GitHub, which the owner holds. |
| 7 (the rule itself) | The owner before merging, and the integration review. Nothing is checked by machine: no pin reads a pull request's diff or body, and a repeat run is never a gate step. |
| 3, 4 | The integration review only. Nothing machine-checks a sleep or a timeout. |
| 5 (the table in the report) | The integration review only. |

**Known limits.** The lint matches the five forms by name, so it has false
negatives (aliased or computed access such as `Date['now']` or
`const { now } = Date`, SQL time functions such as `now()`, and sleeps); the
integration review covers them.

## Amendment 2026-11-24: test levels, the fast check and budgets

Owner rulings of 2026-11-22 (the body of issue #338), 2026-11-23 (the comment
"growth control") and 2026-11-23 (the comment "UI test rule"); issue #338. The
rules continue the numbering of the amendment above.

8. **The fast check.** `npm run check` runs `db:up`, then `lint`, `typecheck` and
   all of Vitest (`npm test`, both projects, every file) side by side (amendment
   2026-12-12): no image build, no Playwright, no changed-files subset. While they build, backend, frontend and test lanes run the
   tests their change affects: `npm run db:up`, then
   `npx vitest related <every changed or added file> --run`, and any browser spec
   they changed; they run `npm run check` once before they report (amendment
   2026-12-04, last section). `vitest related` selects every test when
   `vitest.config.mts`, `package.json`, `.env` or a file the integration global
   setup imports changes, and a related set holding any integration file needs
   the database up. It does not select a test that reads source as text (such as
   `seams.test.ts`) for the file it reads; the one `npm run check` runs it. The
   integration review runs `npm run check` once and its review; the full
   browser suite runs on the pull request, as the `e2e` job of the required
   check `gate` (amendment 2026-12-03). `gate` starts with
   `npm run check`, so the shared steps have one definition. The scripts read:
   `"check": "npm run db:up && node scripts/run-parallel.mjs lint typecheck test"`
   and `"gate": "npm run check && npm run test:e2e"`. CI runs the same
   steps as the local gate in three jobs and the same browser tests (#339
   removed `gate:ci` and `test:e2e:ci`). There is no
   `stack:up` step (#363): the e2e run's global setup builds the app image and
   starts its own Compose project, and its global teardown removes it.
9. **The test level.** A behaviour is tested at the lowest level that can
   observe it.
   - Unit: pure logic, static renders and repository scans.
   - Integration: anything observable by calling a page, handler, action or CLI
     in-process against PostgreSQL.
   - E2E: what needs a browser, or the built server or image: headers from
     `next.config.ts`, proxy rewrites, Set-Cookie on the wire, entrypoint
     verbs.
10. **One test per behaviour, and only a test target owes one.** A behaviour
    named as a test target (amendment 2026-12-04, last section) is proved once,
    at the lowest level rule 9 allows; a second test of it at a higher level
    needs a reason written in the lane's report. An acceptance criterion no
    longer owes a test: the acceptance review accepts it by reading the code.
    The standing exception is one smoke e2e per page family (rule 11).
11. **UI tests assert behaviour and structure, not presentation.** The site is
    an MVP whose look will change often: a UI test fails only when a visitor or
    admin would lose something, never because a page was restyled or
    rearranged. An e2e test may be:
    - a smoke test, one per page family: the page loads with the right status,
      the ARIA snapshot (`toMatchAriaSnapshot`) of its main region matches, and
      the browser console has no error. A snapshot covers one region, never the
      whole page, and uses patterns for values that change (prices, counts,
      dates). The page families are home, category, product, search, car
      picker, legal pages, 404, admin sign-in, admin shops and feeds, admin
      products and admin categories;
    - a journey (rule 12);
    - a built-server check, as rule 9 describes;
    - a guardrail e2e, frozen: `admin.spec.ts`, `search-privacy.spec.ts` and the
      unapproved-feed mapping test of `admin-categories.spec.ts` (issue #339);
    - one reflow check per public page family: no sideways scroll at 390 px.
      It is the only geometry assertion allowed.

    An e2e test may not be a pixel or geometry assertion (a height, width,
    position, line count or same-row check); a test of one element's presence,
    label or text, which the ARIA snapshot of its region covers; or a second
    copy of behaviour a lower level already proves. Locators go by role and
    accessible name first; `data-testid` only where no role or name identifies
    the element. Message text that is logic (plurals, formatting) stays tested
    at unit level. Outside this rule, for a later owner call: screenshot
    comparison, until the design settles, and an automated accessibility scan
    (axe), because it is a new dependency. Existing specs are brought under the
    rule by issue #339: the `@layout` tag, `test:e2e:ci` and `gate:ci` are gone,
    and CI runs the same `npm run gate` as the local gate.
12. **The journeys.** The e2e journeys are the list below, 14 entries; a new
    journey is added by a story that names it. This list corrects the key flows
    the Decision first named: it keeps the first, corrects the second and
    removes two entries whose features are deferred.
13. **Budgets.** On the dev machine: `check` 90 s, integration 60 s, e2e 90 s,
    full gate 4 min. The four numbers are an alarm, not a gate. Since the
    amendment of 2026-12-04 (last section) the integration review wraps its one
    `npm run check` in `time` and reports that wall time, and no separate timing
    run is made.
    The e2e and full-gate times are measured only when an order asks (amendment
    2026-12-03); in that order `npm run gate` runs first, then
    `npm run test:e2e` alone (each builds and removes its own stack; the image
    build is cached by the second, so the e2e time is the run alone), with
    nothing else heavy running, and the report records the CPU count and
    `INTEGRATION_WORKERS`. The e2e and full-gate budgets were provisional until
    issue #363 merged, and all four were met when measured after #339 and #340.
14. **Budgets are an alarm.** The integration review reports the wall time of
    its one `npm run check`, wrapped in `time`, next to its budget (amendments 2026-12-03 and
    2026-12-04). A step over its budget is one line in the close-out report and
    the pull request body. It never blocks a story and needs no trim or owner
    ruling.
15. **Counts per story.** The integration review states the tests added and
    removed per level (unit, integration, e2e). Runner totals at HEAD come from
    the `Test Files` and `Tests` lines of the one Vitest summary that the
    review's one `npm run check` prints, all projects combined, and from the
    `Total` line of `npx playwright test --list`; the review runs no
    `npm run test:unit` or `npm run test:integration` after the check. Added
    and removed per level come from the
    declarations in the diff against `main`, which undercount parametrised
    tests; the report says so beside the numbers.

### Journeys

Each entry names the spec that holds it today.

| # | Journey | Today in |
|---|---|---|
| J1 | search, product page, offers sorted by price, `/go/<offer>` logs the click and redirects | `search.spec.ts` (demo offers are never counted, so the counted click is in J12 and in an integration test) |
| J2 | home, category, product through the category tree | `home.spec.ts` |
| J3 | header search from a public page to `/buscar` | `header-search.spec.ts` |
| J4 | car selection in the dialog, by mouse and keyboard, then a listing for that car | `car-dialog.spec.ts` |
| J5 | car selection with JavaScript off through `/mi-coche` and back | `car-picker-nojs.spec.ts` |
| J6 | the stored car restored on a later visit, and removed | `car-storage.spec.ts` |
| J7 | with a car: listing to product with its fit banner, `coche` kept on links and through the click-out | `car-links.spec.ts` |
| J8 | admin sign-in, a refused sign-in, sign-out (also a guardrail e2e) | `admin.spec.ts` |
| J9 | an admin registers a network, a shop and a feed through the forms, approves them, disables them again and deletes the feed (S3.9) | `admin-feeds.spec.ts` |
| J10 | an admin maps a feed category | `admin-categories.spec.ts` |
| J11 | an admin hides and unhides a product, and the public page follows | `admin-products.spec.ts` |
| J12 | catalogue file: file placed, feed registered, two approvals, `import-feeds`, mapping, public product, removal | `catalogue-file-flow.spec.ts` |
| J13 | theme: a first visit follows a dark system setting, a press of the switch, a reload keeps the choice (#398) | `theme.spec.ts` |
| J14 | engine oil: the category filter narrows the list by one value, says what it left out, and clears again (S15.5, #404); it replaces the category page smoke, whose duties it keeps | `category.spec.ts` |

J9 corrects the earlier second flow: approving a feed is live, but "Import now"
and the stored import report are deferred (`CLAUDE.md` § Stack, data source;
`docs/product/mvp.md`, S3.2); the import is the `import-feeds` command.

Two entries of the earlier key flows are removed because their features are
deferred:

- "an admin resolves a matching-queue item": the review queue is deferred (0008;
  `docs/product/mvp.md`, S7.2).
- "an admin uploads a product image": product images are deferred
  (`docs/product/mvp.md`, S8.1).

**Not weakened.** Each of the five guardrails keeps its failing-if-broken tests
at their current levels. The guardrails, money, visibility, import and matching
keep their tests at integration level, and message text that is logic stays at
unit level. `gate` keeps every step it has today except `stack:up` (#363, owner
ruling D-4): the app image build moved into the e2e global setup, and the gate
no longer starts, refreshes or leaves up the development app.

**What enforces them.**

| Rule | Checked by |
|---|---|
| 8 (the steps) | `tests/unit/gate-determinism.test.ts`, pinned: `check` expands to `db:up`, then `lint`, `typecheck`, `test`; nothing reached from it, hooks included, is `stack:up`, an e2e run, `build`, `dev` or text with `playwright` or `--build`; `scripts.test` is `vitest run`; `gate` expands to the steps of `check` plus `test:e2e`, 5 steps; `gate` is bare npm calls joined by `&&`, and the text of `check` is exact; `gate` does not reach `stack:up` or `stack:down`, and `test:e2e` is `playwright test` and nothing more. A second describe, "CI and the local gate run the same browser tests (#339)", fails on a `grep` or `grepInvert` setting in `playwright.config.ts`, on `@layout` in a spec, on a `gate:ci` or `test:e2e:ci` script, and on either name in a non-comment line of a workflow. The walk of rule 5 now also starts from `check`, so no timing run is reachable from it. A change to the gate's step list updates those literals on purpose. |
| 7, 8 (the e2e stack, #363) | `tests/unit/gate-determinism.test.ts`, pinned, describe "the e2e run owns its stack: one project, set in the config (#363)", items (a) to (g): `playwright.config.ts` has one `globalSetup` and one `globalTeardown`, both files existing, and assigns `COMPOSE_PROJECT_NAME` once, as the development project's name followed by `-e2e` (so `los-tres-e2e` unless `.env` names the development project; two checkouts that name it differently get two e2e projects), with the default equal to the `name:` of `compose.yaml`, the name read once from the text of the `.env` file with no other line of code naming the variable (a worker runs the config again with the e2e name already in the environment), the validation (lowercase letters and digits joined by single `-` or `_`, not ending in `-e2e`) and its one message line, which never repeats the value, before the assignment, and every `image:` of `tests/e2e/compose.e2e.yaml` equal to `${COMPOSE_PROJECT_NAME}-app`; and `COMPOSE_FILE` naming `compose.yaml` and the override; `tests/support/e2e-stack.ts` refuses a project name that does not end in `-e2e`; no file in `tests/e2e` or `tests/support` assigns those variables, names `E2E_BASE_URL` or passes `-p`, `--project-name`, `-f` or `--file`, and only `tests/support/e2e-stack.ts` reads the project name or spawns `docker`; the files holding a lifecycle command (`run`, `rm`, `create`, `start`, `stop`, `kill`, `restart`, `up`, `down`, `build`, `pause`, `unpause`, or `--network`) are exactly `global-setup.ts` and `global-teardown.ts`, so no spec starts or stops a container; `SERIAL_SPECS` is a literal list of existing spec stems, with every spec that writes the main e2e database in it (a bare `psql(` call, `createAdminWithCommand(`, or `verb(` whose first argument is not the literal `'app-no-db'`, `'app-flag-off'` or `'app-flag-on'`), at least five stems; the projects are exactly `chromium` (`testIgnore: SERIAL`, no `dependencies`, no `workers`) and `serial` (`testMatch: SERIAL`, `dependencies: ['chromium']`, `workers: 1`); `tests/support/isolated-app.ts` does not exist and `createAdminWithCommand(` is called once in the specs, in `admin.spec.ts`. Review, not pinned: that a lifecycle command built from a variable or joined string, or a `compose exec` that changes a container's state, is not seen (the `docker events` check of the integration review covers it). |
| 8 (what lanes run) | The work orders and the integration review. Nothing machine-checks which command a lane ran. |
| 9, 10, 11, 12 | The integration review only. Nothing machine-checks the level of a test, its locators or the journey list. |
| 13, 14, 15 | The integration review only. Nothing machine-checks a time or a count; the duration is the one `npm run check` prints and rule 13 names the rest, as amended 2026-12-03 and 2026-12-04. |

## Amendment 2026-11-26: the browser-test ceiling

Owner ruling of 2026-11-26 (#397 D-14, carried into #398 as D-2 and D-3); issue
#398. The rule continues the numbering above.

16. **The browser-test ceiling is 76.** At most 76 browser tests exist, counted
    as the `Total` line of `npx playwright test --list`. A story adds one only
    by removing one or by an owner ruling. The ceiling was 75; the owner raised
    it to 76 on 2026-11-26 for the one test of #398's theme journey (J13,
    `tests/e2e/theme.spec.ts`: first visit under a dark system setting, a press
    of the switch, a reload). `npx playwright test --list` printed
    `Total: 76 tests in 26 files` after that test was added. No other rule of
    this decision changes: budgets (13, 14), no retry, no sleep and no clock
    stand.

**What enforces it.**

| Rule | Checked by |
|---|---|
| 16 | The integration review only. Nothing machine-checks the count; the review reads the `Total` line of `npx playwright test --list` (rule 15). |

## Amendment 2026-12-03: the full browser suite is the pull request's gate

Owner ruling of 2026-12-03 (run 2026-12-03-e2e-on-pull-request). It changes
where the full browser suite runs and which times are measured. It changes no
rule number and no budget number; rules 8, 13 and 14 and the enforcement row
"13, 14, 15" are edited in place to match what follows.

**What changes.**

- The integration review runs `npm run check` and its review. It no longer runs
  `npm run test:e2e` or `npm run gate`, except to reproduce a red check the
  orchestrator sends it.
- A test lane runs only the browser specs it added or changed, not the whole
  suite.
- The full browser suite runs on the pull request, as the `e2e` job of the
  required check `gate`. The orchestrator reads that check without waiting for
  it (agentic-core v0.10.19, `orchestrator.md` § 8). A pull request can
  therefore be red after the run closes; the owner accepts that for now.
- Budgets (rules 13 and 14): the four numbers stay. The integration review
  measures and reports `check` and integration only. The e2e and full-gate
  times are no longer measured in every run.
- Counts (rule 15) and the browser-test ceiling (rule 16) do not change. Both
  use `npx playwright test --list`, which starts no stack.

**What does not change.** `package.json`, `npm run gate`, `gate.yml`,
`gate-repeat.yml`, every test, every budget number and how any test executes.

**The owner's evidence.**

- Of 96 integration reviews on record, one failed on a browser test; the other
  13 failures were review findings.
- Test lanes ran the whole suite or the gate themselves in 61 of 98 artifacts,
  so the suite ran locally several times per run.
- CI ran the same suite 200 times from 2026-11-20 to 2026-12-03: median 4 min
  13 s, two runs failed on a real test.
- The `main` ruleset requires the `gate` check with the branch up to date, so a
  red suite cannot merge.
- 34 of the last 60 merged pull requests changed a browser test, which is why
  runs of the touched specs stay local.

**What enforces it.**

| Rule | Checked by |
|---|---|
| 8, 13, 14 (as amended) | The orchestrator, which reads the `gate` check on the pull request, and the integration review, which runs `npm run check` and reports its time. Nothing is checked by machine: no pin reads which command a lane or a review ran. |

## Amendment 2026-12-04: tests ride with the build lane

Owner rulings of 2026-12-04 (issue #519, test targets from agentic-core v0.10.21
and the build lanes' tests from v0.10.22). It changes who writes the tests, which
behaviours owe one, what build lanes run and what a budget does. It changes no
rule number and no budget number; rules 8, 10, 13 and 14 and the enforcement rows
for them are edited in place to match what follows. Rules 15 and 16 (counts per
story, the ceiling of 76) do not change.

**What changes.**

- **A test target owes a test; an acceptance criterion does not.** A behaviour
  named as a test target is proved once, at the lowest level rule 9 allows
  (rule 10). The acceptance review accepts a criterion by reading the code.
- **A test target is** one of: a guardrail, or a rule the testing pack lists as
  always covered; logic with branches (money, matching, parsing, a rule over
  states, message text that is logic, such as a plural); one of the journeys of
  rule 12 or a smoke test of rule 11; or a bug that reached `main` (one test that
  fails on the bug).
- **Not a test target,** in the words of story #507, which removed such tests: a
  heading, a label, a copy key, an empty-state sentence, markup order, CSS text or
  config text, or a parse, an href or a money format that a lower test already
  owns. No new test pins these unless a guardrail fences them, and no new test
  mocks React.
- **A test of that kind broken by a story's change** is removed by the lane that
  broke it and named in its report. A guardrail test is never removed this way
  ("What must always be covered" in the testing pack), and "Not weakened" below
  stands.
- **Rule 8: what build lanes run.** While they build, build lanes run the tests
  their change affects: `vitest related` on the changed files, and any browser
  spec they changed. They run `npm run check` once before they report. The
  integration review runs `npm run check` once, and the pull request runs
  everything. `vitest related` does not pick tests that read source as text, such
  as `seams.test.ts`; the one `check` does.
- **Rules 13 and 14: the four numbers stay, as an alarm.** The integration review
  reports the wall time of that one check, wrapped in `time`. Over the number is one
  line in the close-out report and the pull request body. It never blocks a story,
  and no separate timing runs are made.
- **Who writes the tests.** Build lanes write the tests of what they build,
  before the code. The test lane does tests-only work: pruning, test
  infrastructure, a flaky test, backfill, and a new journey a design plan gives it.

**Note, 2026-12-04, after the amendment above.** Rule 15 changed after it was
written, on a further owner ruling the same day, so "rules 15 and 16 do not
change" holds of the amendment as first written, and of rule 16 still. The
integration review takes the runner totals from the combined summary of its one
`npm run check` (all of Vitest, unit and integration together) and from
`npx playwright test --list`, and takes the tests added and removed per level
from the diff. It runs no unit or integration run after the check, because Vitest
prints only combined totals under its agent reporter, so a per-level total is not
available from the check.

**What does not change.** Rules 1 to 7, 9, 11, 12, 15 and 16, the browser-test
ceiling of 76, `package.json`, `npm run gate`, `gate.yml`, `gate-repeat.yml`,
every existing test and every budget number.

**The owner's evidence** (measured 2026-12-04, before #507 merged).

- The test lane is 27% of all lane time over 97 dispatches; test plus
  integration is 45%.
- Tests were 68,036 lines against 21,551 of source; recent stories add 3 to 5 test
  lines per source line (#499: +537 source, +2,082 tests).
- 41% of unit test lines sit in files that read repository text.
- A test dispatch reads about 60,000 characters of its pack; running tests is
  about 3 of its 11.5 minutes.
- All lanes together run the whole suite a median of 11 times a run.

**What enforces it.**

| Rule | Checked by |
|---|---|
| 8, 10, 13, 14 (as amended) | The work orders, which name the test targets a lane owes, and the integration review, which runs `npm run check` once, reports the wall time of that one check and judges each new test against rules 9 to 11. Nothing is checked by machine: no pin reads which command a lane ran, which behaviour a test covers or how long `check` took. |

## Amendment 2026-12-12: what journeys J5, J6 and J7 walk

Owner approval of 2026-12-12 (issue #669). The rows J5, J6 and J7 of rule 12
stay as written: they name each journey. Stories have since added steps to the
same three tests. This section lists what each test walks today.

- **J5** (`car-picker-nojs.spec.ts`), JavaScript off. From `/mi-coche`, opened
  with a page to return to: make, model and engine as three GET steps, then back
  on that page with the car in the address and in the header, with no cookie and
  nothing stored. Since #582: the home opened with the car shows the five part
  names of the oil-change block, in order.
- **J6** (`car-storage.spec.ts`). A link with a car stores nothing, and neither
  does opening and closing the picker from the home. A pick stores the car. A
  later visit to a page opened without a car restores it, keeps the query and the
  fragment, and adds no extra history entry. Since #583, on the home: the stored
  car is a pressed chip, a second car is added and goes first, a press on the
  other chip switches back, and the x of a car that is not in the address forgets
  that car with no page load. Then the search page restores the selected car
  again, and "Quitar" removes it from the address and from storage, also after a
  reload. Another key of the site's storage is left alone throughout.
- **J7** (`car-links.spec.ts`). With a car in the address, every internal link of
  the home, the category page and the product page carries `coche` once and last,
  except the links the spec's header names. Since #582, on the home: the
  oil-change block shows its five parts in order, each with an offer, and the
  card with the sum; its five shop links are `/go/<offer>` with no car. Then the
  listing to a compatible product with its fit banner, the vehicle list's links
  each to their own car, and the click-out: one `/go` request with no car, no car
  in the redirect or in the `Referer` the shop receives, and no cookie.

**What does not change.** The list of rule 12 (14 entries), every row of its
table, the browser-test ceiling of 76 (rule 16), every test and how any test
executes. A later story that adds a step to a journey names it in its own story
file; this section is a dated reading, not a list to keep in step.

**What enforces it.** The integration review only, as for rule 12.

## Amendment 2026-12-12: the check runs its steps side by side

Owner ruling of 2026-12-12 (issue #669). It changes the order in which
`npm run check` runs its steps. Rule 8 and its enforcement row are edited in
place to match.

**What changes.** `check` starts the database, then runs `lint`, `typecheck` and
`npm test` at the same time through `scripts/run-parallel.mjs`. The script prints
each step's output as one block when the step ends, waits for all three, and
fails if any failed. A lint or type error no longer stops the tests.

**What does not change.** The steps themselves, `npm run gate` (`check`, then the
e2e run), `gate.yml`, `gate-repeat.yml`, every test, every budget number and the
worker counts. Vitest still runs the unit tests and then the integration tests in
one process, so no more test workers run at once than before.

**The owner's evidence** (measured 2026-12-12, 16 CPUs). `check` took 90.1, 90.7
and 88.9 s on a quiet machine. In the new order it took 80.1 s on a quiet machine
and 79.8 to 82.7 s beside other work. Running the unit and integration tests at
the same time as well took 71.6 to 74.0 s, with up to 23 test workers at once in
place of 15, and was not chosen.

**What enforces it.** `tests/unit/gate-determinism.test.ts` (the step list and the
exact text of `check`) and `tests/unit/run-parallel.test.ts` (one failed step
fails the whole).
