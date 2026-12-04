# S507 Fewer tests, same guardrails: bring `check` and integration back under their targets

Status: **Approved (2026-12-04). Outcome: the targets were missed and the owner accepted the medians inside the budgets.** Measured on 2026-12-04 (16 CPUs, 8 workers): `npm run check` 80.8 s against the 80 s target and `npm run test:integration` 53.8 s against the 50 s target, both inside the 90 s and 60 s budgets of 0006 rule 13; the owner accepted both figures as final for the pull request and chose no further lever (D-21, D-22). Written from the approved framing brief of run `2026-12-04-507-fewer-tests` and the owner's rulings of that run (D-1 to D-6 answered "yes"; D-7 to D-11 not objected to, as assumed lists), carried below by content. The ACs add no ruling of their own. Status moves to Ready only on the owner's approval; board status follows the human's own move.
Epic: none (D-7; test-suite upkeep under the rules of decision 0006, beside #338, #339 and #340) · Priority: P1 · Size: set on the board
Issue: #507 · Tickets: T1 to T4 (described below; filed as sub-issues of #507 by the orchestrator after approval)
Depends on: nothing open. #459 runs in another checkout (`client-wt2`) on other files; this story must not touch them (AC 3).
Source: issue #507 and the owner's notes of the run (`run.md` § request); run `2026-12-04-507-fewer-tests`: `01-recon.md` (§ Admin page tests, per test; § No-database files; § Unit and integration duplicate candidates; § Guardrail coverage map), `02-product.md` (§ Scope, § Stories, § Sequence, § Timing and the stop rule, § Open decisions), `decisions.md` (D-1 to D-11); `docs/decisions/0006-quality-gate.md` rules 9, 10, 13, 14, 15 and 16 and its "Not weakened" paragraph; guardrails 1, 2, 3, 4 and 5 (floor only).

## Standing constraints

These bind this story and everything built from it.

- **Tests only.** No file under `src/`, no migration, no screen, no product or user-facing change. The change is removals, two moves and, where a removal orphans one, the deletion of a shared test helper.
- **The owner's fences stand (`run.md` § request).** No change to how tests execute (the number of workers, the database setup, Vitest, Playwright and timing configs, workflows, `package.json`), none to the browser tests, and none to the four budget numbers of 0006 rule 13.
- **Another network works on #459 in `client-wt2`.** `tests/integration/category-page.test.ts`, `tests/integration/category-filters.test.ts`, the category loader and `tests/e2e` are not touched.
- **Each of the five guardrails keeps a failing-if-broken test that this diff does not touch** (D-11, AC 6). 0006's "Not weakened" paragraph keeps the guardrail tests at their current levels, so no guardrail test moves.
- **Whole tests go, never single asserts** (D-8). Every test of the three admin page files pays a full setup (`resetDatabase`, `createAdmin`, a real sign-in), so dropping one assertion saves nothing and dropping the whole test saves its setup. This is an inference from the code, not a measurement (§ Notes for the human).
- **The admin screens' looks do not matter; their function and the guardrails do** (the owner's standing rule for `/admin`). That ruling, not 0006 rule 11 (written for the browser), is the basis for removing admin wording tests.
- **No lane commits, pushes or runs a gate on its own work.** A build lane verifies with `npm run check` while it builds (0006 rule 8). The human runs the suite and commits; the integration review and the review are dispatched by the orchestrator. The collector repository is not touched.
- **Before the pull request is marked ready, the branch is brought up to date with `origin/main`** and `npm run check` is run again on the result (AC 33): a rebase while the branch is unpushed, a merge once it is pushed, never a force-push.

## Rulings carried

By content. The D-numbers are those of this run's `decisions.md`, used for cross-reference only.

| Ruling | What it fixes | ACs |
|---|---|---|
| D-1 | `tests/integration/missing-page.test.ts` is out of scope and untouched: it is a public loader and proxy agreement test (guardrails 1 and 5), not an admin page test | 4, 31 |
| D-2 | `tests/integration/admin-routes.test.ts` stays in the integration project, untouched: it is the guardrail 3 enumerator | 5, 6, 31 |
| D-3 | `tests/integration/health.test.ts` stays whole in integration, not split | 5, 31 |
| D-4 | The `deleteOffences` self-test of `admin-source-pages.test.ts` and the force-dynamic test of `category-mapping-page.test.ts` move to unit; the menu-link scan of `admin-product-pages.test.ts` is removed in step 1 as wording | 18, 19, 20, 21 |
| D-5 | If 80 s and 50 s are missed after T4: stop and report, keep the safe removals if 90 s and 60 s hold, the owner picks the next lever, no lane cuts further | 26 |
| D-6 | The framing brief is approved | whole story |
| D-7 | One story, tickets T1 to T4 in that order, no parent epic | Tickets |
| D-8 | Removal criterion: whole tests only; wording, markup, or a format a named unit test owns; keep guard, must-not-read, must-not-write, visibility, secret, paging and plural-logic tests | 11, 12, 13, 14, 17 |
| D-9 | A medium-confidence candidate is removed only after the lane opens and names the lower test; otherwise it stays and is listed "kept, no lower proof" | 16, 30 |
| D-10 | After T1, if the files this story may touch cannot close the gap, the lane stops `PARTIAL`, cuts nothing, and the owner decides | 22, 23 |
| D-11 | Guardrail floor: the visibility, eslint-guardrails, collected-guards, admin-routes, admin-guard, money, schema, go-privacy and admin-logs tests and the browser `admin.spec.ts` are not in the diff | 6 |

## Open decisions

None. D-1 to D-11 are ruled or stand as assumed. A different answer on an assumed one (D-7 to D-11) changes only the ACs named above.

## Correction to the issue's outline

The story outline in issue #507 named `tests/integration/missing-page.test.ts` among the admin page tests whose wording is to go, and named `health.test.ts` and `admin-routes.test.ts` as two whole-file moves to the unit project. D-1 to D-4 changed that, and this story, not the issue's outline, is the scope:

- `missing-page.test.ts` is not an admin page test. It calls the public loaders and `isMissingPublicPage` and requires them to agree (a hidden product is missing, guardrail 1; nothing is logged about the car, guardrail 5). It has no wording assertion. It is untouched (D-1).
- `health.test.ts` needs a database for its first test, which runs `select 1` through the integration setup, so the file does not "truly need no database". It stays whole (D-3).
- `admin-routes.test.ts` needs `AUTH_SECRET`, `SITE_URL` and `DATABASE_URL`, which only the integration setup supplies, and it is the guardrail 3 enumerator. It stays (D-2).
- The step-2 yield is instead two whole tests that sit inside the admin page files and need no database (D-4).

The pull request body states this correction (AC 31). The orchestrator corrects the issue's outline line; this story's drafting edits no issue.

## Story

As the owner, I want the integration tests that only restate admin headings, labels and copy removed and the few tests that need no database moved to the unit project, so that `npm run check` and the integration run get quicker, with every guardrail still guarded, and a slice of test time goes back to build work.

Today the three admin page files hold 89 test declarations (`admin-product-pages` 38, `admin-source-pages` 36, `category-mapping-page` 15). Most assert headings, labels, empty-state sentences, markup order, or the output of a parse, an href or a money format that a unit test already owns, and each pays the full per-test setup. The issue sets targets: `check` at 80 s or less and integration at 50 s or less, as medians of three. The 0006 budgets stay 90 s and 60 s. After this story the admin page tests keep what proves a role refusal, a read or write that must not happen, a visibility rule, a secret never shown, a page slice and plural text that is logic, and the story ends with a table of every test removed or moved and the test that still proves it.

## Scope

In, in the owner's order:
- **Step 1 (T2).** Whole tests removed from `tests/integration/admin-product-pages.test.ts`, `tests/integration/admin-source-pages.test.ts` and `tests/integration/category-mapping-page.test.ts` by the criterion of AC 11 to 17. The recon's per-test classification (§ Admin page tests, per test of `01-recon.md`) is the starting list, not the verdict.
- **Step 2 (T3).** The two moves of D-4. Nothing else moves: D-2 and D-3 settle the two files the issue named.
- **Step 3 (T4).** Duplicates between unit and integration that step 1 did not already remove, keeping the lower level (0006 rules 9 and 10): recon's pairs 1 to 5 and 7. Most of them fall inside step 1's files and are absorbed by T2.
- **The measurement and the stop rules** (T1, AC 22 to 27) and **the pull request table** (AC 28 to 31) as deliverables.

Out, for this story (listed so a lane does not do them here):
- `tests/integration/missing-page.test.ts`, `admin-routes.test.ts` and `health.test.ts` (D-1 to D-3); `category-page.test.ts`, `category-filters.test.ts`, the category loader and `tests/e2e` (#459's network).
- Workers, database setup, Vitest and Playwright configs, workflows, the four budget numbers and every browser test (the owner's fence).
- Setup cost: the per-test sign-in and database reset. If the measured cost is there, the owner picks it up as a separate story (D-5).
- A pairwise scan of all 229 test files. Recon scanned same-topic pairs only; a wider scan needs the owner's ruling.
- Integration-to-integration repeats of one guard (recon pair 6): outside step 3, and the role-refusal tests they involve stay (AC 15).
- Any trimming of single assertions, any new test, any change under `src/`, any migration.

## Acceptance criteria

"The diff" is the diff of the story's pull request against `main`. "The PR table" is the table of AC 28, in the pull request body. "The recon" is `01-recon.md` of this run. "A lower test" is a test at a lower level than the removed one, or one that already proves the same behaviour, named by file and test title.

The fence (checked from the diff)

1. The diff contains no file under `src/`, so it contains no migration and no change to the category loader or any page.
2. The diff contains no file under `tests/e2e/`, and the `Total` line of `npx playwright test --list` is the same as on `main` (0006 rule 16 keeps it at 76 or fewer).
3. The diff contains neither `tests/integration/category-page.test.ts` nor `tests/integration/category-filters.test.ts`.
4. The diff does not contain `tests/integration/missing-page.test.ts` (D-1).
5. The diff contains neither `tests/integration/admin-routes.test.ts` nor `tests/integration/health.test.ts`, and no copy or split of either appears under `tests/unit/` (D-2, D-3).
6. None of these files is in the diff (D-11): `tests/integration/visibility.test.ts` (guardrail 1); `tests/unit/eslint-guardrails.test.ts` and `tests/unit/collected-guards.test.ts` (guardrail 2); `tests/integration/admin-routes.test.ts`, `tests/integration/admin-guard.test.ts` and `tests/e2e/admin.spec.ts` (guardrail 3); `tests/unit/money.test.ts` and `tests/integration/schema.test.ts` (guardrail 4); `tests/integration/go-privacy.test.ts` and `tests/integration/admin-logs.test.ts` (guardrail 5).
7. None of these is in the diff: `vitest.config.mts`, `vitest.timing.config.mts`, `playwright.config.ts`, `package.json`, anything under `.github/`, `compose.yaml`, `tests/support/global-setup.ts`, `tests/support/test-database-env.ts`, `tests/unit/gate-determinism.test.ts` and `docs/decisions/0006-quality-gate.md`.
8. The diff changes `tests/support/` in at most two ways: it deletes a helper that no remaining test imports, and it makes `deleteOffences` (with its `DELETE_NOTE` pattern, today local to `admin-source-pages.test.ts`) importable by the moved test of AC 18; each is named in the PR table.
9. The diff adds a test declaration only where it is one of the two moves of AC 18 and 19; no other new test is written.
10. No test is skipped, marked `only`, `todo` or `fixme`, or commented out in place of being removed, and no retry setting appears.

What may go (steps 1 and 3)

11. Every removal in the diff takes out a whole `it`, or a whole `it.each` with all its cases, together with its `describe` when that is emptied; no `expect` line is deleted from a test that stays, and no `it.each` loses a case and stays.
12. Every removed test is one whose every assertion is a heading, a label, a copy key, an empty-state sentence, markup order, or a parse, an href or a money format that a lower test owns; its PR table row says "wording only" or names that lower test.
13. No removed test is one that proves a server role refusal, a read that must not happen, a write that must not happen, an agreement between what a page shows and what the reader says is visible, a secret or host that is never shown, a page slice or a past-the-end state, or message text that is logic (a plural).
14. A test the recon marks KEEP (in § Admin page tests, per test) is not removed.
15. The anonymous-refusal tests of `admin-product-pages.test.ts` and `category-mapping-page.test.ts` (recon pair 6, and the forged-cookie test) are not removed, though `admin-routes.test.ts` repeats part of them.
16. A test the recon marks as a candidate of medium or low confidence is removed only if its PR table row names a lower test by file and test title that exists at `HEAD`, is not itself removed or moved in the diff, and proves the same behaviour; otherwise it stays and its PR table row reads "kept, no lower proof" (D-9).
17. A test the lane cannot place in the removal class of AC 12 or the keep class of AC 13 stays.

The two moves (step 2)

18. The `deleteOffences` self-test of `admin-source-pages.test.ts` ("is shown to fail on a delete control on a demo feed") is gone from that file, exists under `tests/unit/`, keeps what it asserts, and passes in the unit project with no database and no setup file (D-4).
19. The force-dynamic test of `category-mapping-page.test.ts` ("is a dynamic page, so a save is read on the next request") is gone from that file, exists under `tests/unit/`, keeps what it asserts, and passes in the unit project with no database and no setup file (D-4).
20. The menu-link scan of `admin-product-pages.test.ts` ("links Productos in the admin menu", which reads `layout.tsx`) is removed, not moved, and its PR table row says "wording only" (D-4).
21. A move of AC 18 or 19 that cannot pass in the unit project without a change under `src/` or to a config leaves its test in place, and its PR table row reads "not moved:" with the reason.

Time, the targets and the stop rules

22. Before any test is removed or moved, the T1 report states, for current `main`, the medians of three of `npm run check` and of `npm run test:integration`; the duration of every test file the diff may touch (the three admin page files and the files of recon's pairs 1 to 5 and 7); the CPU count and `INTEGRATION_WORKERS`; and whether another gate was running during the measurement.
23. If, after T1, the sum of the durations of the files the story may touch is smaller than the gap between a measured median and its target (80 s for `check`, 50 s for integration), or a median is already at or under its target, the lane stops with `PARTIAL`, the diff holds no test change, and the owner decides (D-10).
24. After each of T2, T3 and T4 the lane reports the new `check` and integration times, marked as informal; they are not the official measurement.
25. The targets are `npm run check` at 80 s or less and `npm run test:integration` at 50 s or less, each as the median of three runs measured by the integration review (0006 rules 13 and 14), with nothing else heavy running, the CPU count and `INTEGRATION_WORKERS` recorded.
26. If after T4 either target is missed, the lane stops, reports the measured numbers, what remains by file, and the owner's options, and removes nothing more on its own initiative (D-5); if the 90 s and 60 s budgets hold, the removals already made stay in the pull request, and if either budget does not hold, the pull request is not merged over budget without an owner ruling (0006 rule 14).
27. `npm run check` is green on the final diff.

The deliverable, the corrections and the counts

28. The pull request body carries the PR table: one row per removed or moved test, with its file, its title, what happened to it ("removed" or "moved to `<path>`"), and the lower test that still proves it by file and title, or "wording only"; an `it.each` has one row that states its case count.
29. Every test declaration the diff removes or moves has a row in the PR table, and the pull request body states that declaration counts undercount `it.each` (0006 rule 15).
30. Every medium or low confidence candidate that stays (AC 16) has a row in the PR table reading "kept, no lower proof".
31. The pull request body states that the outline of issue #507 named `missing-page.test.ts` and two whole-file moves, and that D-1 to D-4 changed that.
32. The integration review states the tests added and removed per level (unit, integration, e2e), the e2e figure being zero, from the declarations in the diff (0006 rule 15).
33. Before the pull request is marked ready, the branch is up to date with `origin/main` and `npm run check` is green on the result.

## Left to the test lane

The lane decides, within the ACs, and records in its report:

- which of the 89 admin page tests meet AC 12 and which meet AC 13, one by one, with the recon as the starting list;
- which lower test each removal leans on, and the file and title that go in the PR table; the recon matched medium candidates by title, so the lane opens each named test and does not copy the recon's match;
- the file names and places of the two moved tests under `tests/unit/`, and how `deleteOffences` reaches both its users (a shared support module or the moved file) while the page test that still uses it keeps working;
- which `tests/support` helpers a removal orphans, found by a search for every other importer; recon did not assess this, so a helper with another importer stays;
- how the informal times of AC 24 are taken, and which per-file durations T1 reports.

## Test plan

No test is written for this story: it removes and moves tests. The plan is what must stay proved and how the removals are checked.

| ACs | Where | Check |
|---|---|---|
| 12, 13, 16, 28 | `tests/integration/admin-product-pages.test.ts`, `admin-source-pages.test.ts`, `category-mapping-page.test.ts` | each removal row of the PR table names its lower test or "wording only"; the lower tests the recon points to are `tests/unit/admin-product-rules.test.ts`, `admin-product-state.test.ts`, `admin-copy.test.ts`, `source-rules.test.ts` and `sources-page-counts.test.ts`, and `tests/integration/admin-not-public-reason.test.ts`, `admin-sources-counts.test.ts`, `admin-feed-delete-writer.test.ts` and `admin-feed-delete-action.test.ts`; the reviewer opens a sample of them |
| 13, 14, 15 | the same three files | the tests that stay include the anonymous refusals and the existing-product-not-read test, the render-writes-nothing test, the approval-matrix agreement test, the host-and-secret-never-shown tests, the paging and past-the-end tests, the plural-summary test and the deleted-feed test of the recon's KEEP lines |
| 18, 19, 21 | two new unit files, or existing unit files, of the lane's choosing | the moved tests pass under `npm run test:unit` with no database; each still fails on its fixture (the self-test on an offending control, the page on a missing `force-dynamic`) |
| 6 | the guardrail floor files of AC 6 | not in the diff; nothing is mutated to prove they fail, the recon named them from the code and the story does not ask for a new method |
| 5 | `tests/integration/missing-page.test.ts`, `admin-routes.test.ts`, `health.test.ts` | not in the diff |
| 22, 24, 25 | `npm run check` and `npm run test:integration`, timed | T1 and the informal times by the lane; the official medians of three by the integration review, on a quiet machine |
| 2, 32 | `npx playwright test --list` | `Total` unchanged; the browser suite is not run by the lane, no browser spec is added or changed, and the full suite runs as the `e2e` job of the pull request's `gate` check |
| 27 | `npm run check` | lint, types, and all of Vitest green |

## Tickets

Ordered. All lane `test`. Each ticket verifies with `npm run check` while it builds (0006 rule 8). No ticket instructs anyone to commit or push, or to run a gate on its own work and mark it done; the human runs the suite and commits, and the integration review and the review are dispatched by the orchestrator.

1. **T1 test. Baseline and reachability.** No repo file changes. On current `main`, with nothing else heavy running (another network runs gates for #459 in `client-wt2`; a measurement taken beside it is contaminated, and two checkouts need distinct `COMPOSE_PROJECT_NAME` and `DB_HOST_PORT` in `.env`), measure `npm run check` and `npm run test:integration` three times each, and the per-file durations of the files the story may touch. Report the numbers, then apply the stop rule of AC 23. If it fires, stop `PARTIAL` with the diff empty. ACs 22, 23. Needs: nothing. Size XS.
2. **T2 test. Step 1: the admin page tests.** Remove whole tests from the three admin page files by AC 11 to 17, including the menu-link scan (AC 20) and the copy pin of `category-mapping-page.test.ts` that `tests/unit/admin-copy.test.ts` already owns; delete a helper only under AC 8. Record the PR table rows as it goes (AC 28 to 30) and the informal times (AC 24). ACs 1 to 17, 20, 24, 27 to 30. Needs T1 (its numbers to compare against). Size M.
3. **T3 test. Step 2: the two moves.** Move the two tests of AC 18 and 19 to `tests/unit/` and make `deleteOffences` importable by both its users (AC 8); where a move cannot pass in unit under AC 21, leave it and record why. ACs 8, 18, 19, 21, 24, 27, 28. Needs T2 (the same files; it avoids doing a removal twice). Size S.
4. **T4 test. Step 3: the duplicates left over.** The duplicate pairs of recon's § Unit and integration duplicate candidates that T2 did not already remove, by the same criterion and the same whole-test rule; recon pair 7 (`tests/integration/go-counting.test.ts` against `tests/unit/click-counting.test.ts`, low confidence) is removed only under AC 16, and finding no further duplicate is an acceptable result that the report states. Then assemble the complete PR table and the informal times, and, if a target is missed, stop under AC 26. ACs 1 to 17, 24, 26 to 30. Needs T3. Size S.

If T4 finds nothing left after T2, it is closed with that finding rather than padded.

## Docs to reconcile at close-out

Listed for the docs lane, which reconciles from the actual diff. None is made by this story's drafting.

- `docs/decisions/0006-quality-gate.md`: no change identified (no budget, rule or enforcement row changes). If the owner chooses to move `admin-routes.test.ts` later, a sentence of "Not weakened" needs amending and is the owner's call (not part of this story).
- `CLAUDE.md`: no change identified.
- The testing pack, through `pack-corrections.md`: the lessons of the run, for example that per-test setup makes only whole-test removal save time, if the measurement shows it.

## Notes for the human

- **Nothing blocks ticketing.** § Open decisions is empty; the rulings are carried above.
- **The seconds are unmeasured.** Nothing in the recon or the framing brief measured them. T1 does, and AC 23 stops the story before any cut if the files it may touch cannot close the gap. The integration time is wall time over up to 8 parallel workers, so removing tests shortens it only if they sit on the longest file or the total worker time is the bottleneck; the moves of step 2 shift time from integration to unit, and `check` runs both one after the other.
- **A miss is a plausible outcome, not a failure of the lane.** If the measured cost is in the per-test sign-in and database reset, that is the fence you drew; AC 26 and D-5 leave the next lever (a separate setup-cost story, which would need its own ruling and, if it changes workers or database setup, repeat runs under 0006 rule 7) to you.
- **The run's budget allows one build dispatch.** If T1's stop rule fires, the orchestrator may have to replan.
- **The pull request table is the deliverable you asked for.** Its "wording only" rows are the lane's judgment on tests it reads once; the reviewer opens a sample, and the "kept, no lower proof" rows show what the lane would not remove without a lower test.
