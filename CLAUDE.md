# Los Tres

A price-comparison site in and for Spain, in the family of hotline.ua: a
catalogue of products, each with the shops that sell it, sorted by price, and
a link to buy there. The MVP covers **car maintenance basics** only: engine
oil and oil, air, fuel and cabin filters, in one two-level category tree that starts with those five categories and that the admin manages (0019). The Sixt car-rental results page is the design reference for the catalogue, and Autodoc for auto-parts content. Products and prices
come from registered feeds (affiliate networks, hand-written files, or the owner's local-only collector, 0017), and revenue is affiliate commission. The
goal is an **MVP**, not feature parity. "Los Tres" is a code name: the public
site name is configuration.

## Non-negotiable guardrails

- **The admin decides what the public sees.** Only offers from a feed an admin
  has approved are public, and an admin can hide any product or offer. No
  import, seed, script or API publishes data from an unapproved feed or shows a
  hidden item.
- **No scraping in this repository, and no collected data on a public site.**
  The app, its image, its scripts and its tests never crawl a shop, drive a
  browser against one or parse its HTML. Data enters the app only through a
  registered feed: an affiliate network feed, a feed a shop submits later, a
  feed file written by hand, or a feed file made by the owner's local-only
  collector (decision 0017). The collector is a separate tool kept in a
  separate private repository, run by hand on the owner's machine and never
  deployed. Rows that come from it are visible only where the local flag is
  set, are never indexed or committed, and never appear on a public site. Using
  collected data on a public site needs a new owner decision.
- **Roles are enforced on the server.** Public visitors are anonymous. Only
  admins log in, and every admin route and action checks the role on the
  server. An admin feature hidden only in the UI counts as unprotected.
- **Money is integer cents in EUR.** Never floats. Prices shown are the final
  product price with IVA included.
- **Personal data is minimal and stays out of logs and git (RGPD).** No cookie,
  IP or user agent is stored for public visitors. Never log tokens, passwords
  or emails. Never commit a secret.

Absolute, and unnumbered on purpose. The agentic network's profile
(`agentic/project.md` § Hard guardrails) carries the same
five, numbered, so a `REFUSED: guardrail 2` names exactly one thing.

A request to build, fix or investigate something here goes to
`agentic-core:orchestrate-feature` first, including "this price looks wrong".
The `mattpocock-skills` plugin is enabled for the network's dispatched lanes,
and their capability packs say when each skill fires. It is not an entry point
for a request: `diagnosing-bugs` on a wrong price, run outside a lane, changes
feed import or matching with no design pass and no integration gate, and
leaves no ledger saying it happened.

## Stack

Chosen by the owner, one decision per file in `docs/decisions/`. A change to a
line here is the owner's call: propose it and stop.

- **App:** one Next.js app in TypeScript, server-rendered, `es-ES` copy in
  message files (0001)
- **Data:** PostgreSQL with Drizzle ORM; search in PostgreSQL (0002)
- **Delivery:** Docker Compose (app, db), local first, then an EU VPS (0004)
- **Gate:** ESLint, `tsc`, Vitest, Playwright (0006)
- **Data source:** feeds only (affiliate network, hand-written, or from the
  owner's local-only collector), imported by a manual `import-feeds` command
  (an admin button is deferred); the app never scrapes (0007, 0017)
- **Matching:** EAN, then brand + normalised part number; on a conflict the
  offer stays its own product, the admin queue is deferred; a product with no
  EAN takes the EAN of an eligible row, once, and never changes or clears it
  (0008, S7.6)
- **Vehicle fitment:** own vehicle list in code, fitment from feeds only (the `fitment` field, `|`-separated slugs; the import is its only writer),
  selected car in `?coche=` and `localStorage`, never stored on the server (0016)
- **Category attributes:** the five engine-oil attributes (viscosity, volume, ACEA, oil type, approvals) are fixed in code with their closed sets (`src/server/category-attributes.ts`), come from five optional feed columns only (`viscosity`, `volume_l` in litres, `acea`, `oil_type`, `approvals`), and the import is their only writer. The row that creates a product writes them. An absent one is filled once by an eligible row (the S7.6 gate), and a held one is never changed or cleared. They are shown and filtered on any category whose filter set is engine oil (`aceite-de-motor` by default), not by address: each category carries a filter set, none or engine oil, chosen by the admin on `/admin/arbol` from the list in `src/db/filter-sets.ts`, and no code compares a category's address with `aceite-de-motor` (S18.4), except the five-part constant of S19.8, which only finds the five parts. They are shown on the product page of such a category; three of them (viscosity, volume, ACEA) filter its category page (S15.5) and, with the price per litre of the lowest visible offer (S17.2), show as tags on its product cards (category, group and search pages, S19.6) and on the rows of the Similar block of the product page; that category also sorts by price per litre; a volume is written "4 L" by `formatVolumeMl` only; there is no admin edit.
- **Clicks and analytics:** `/go/<offer>` click log without personal data;
  no ads (0009); no traffic analytics for now (0014)
- **Admin sign-in:** Better Auth 1.7.12 used as a library, server-stored
  sessions, no cookie before sign-in, and an authenticator-app code checked by
  a module of our own and enrolled by command (0012)
- **Feed addresses:** an https feed address is stored encrypted under `DATA_ENCRYPTION_KEY`, with a keyed fingerprint for the one-address-per-shop rule; the admin sees the host only; migrate seals any address still in plain and needs the key only then; demo values and file names stay plain (0012, S10.3).
- **Styling:** CSS Modules, co-located `*.module.css`; `globals.css` keeps the
  variables and reset (0011)
- **Feed formats:** CSV or XML, plain or gzip, streamed; XML parsed by `sax`
  1.6.1 in strict mode (0013)

## Commands

npm and Node 22 (`.nvmrc`). **The pull request's `gate` check is the gate**
(0006, amendment 2026-12-03): CI runs the steps of `npm run gate` in three jobs,
`static`, `integration` and `e2e`, and the required check `gate` is green only
when all three are. The integration review runs `npm run check` and its review,
and `npm run gate` or `npm run test:e2e` only to reproduce a red check it is
sent. The backend, frontend and test lanes write the tests of the test targets they build, run the tests
their change affects while they build (`npm run db:up`, then `npx vitest related
<changed or added files> --run`, and any browser spec they changed) and
`npm run check` once before they report (0006 rule 8, amendment 2026-12-04). The
test lane does tests-only work. `npm run gate` stays the local form of the same
steps.

| Purpose | Command | Needs |
|---|---|---|
| lint | `npm run lint` (`eslint .`) | nothing |
| types | `npm run typecheck` (`tsc --noEmit`, then `tsc -p tsconfig.cli.json --noEmit` for the CLI) | nothing |
| unit tests | `npm run test:unit` (`vitest run --project unit`) | nothing, no database |
| integration tests | `npm run test:integration` (`vitest run --project integration`) | `npm run db:up` |
| unit + integration | `npm test` (`vitest run`) | `npm run db:up` |
| timing tests | `npm run test:timing` (`vitest run --config vitest.timing.config.mts`: the files `tests/timing/**/*.timing.test.ts`, one worker, one file at a time; writes its tables to `timing-results/`, git- and docker-ignored; no gate step runs it) | `npm run db:up`; not beside another Vitest run, its setup drops every integration database and the next integration run rebuilds them |
| migrate | `npm run db:migrate` (applies `src/db/migrations` to the database in `.env`, then creates the starting category tree from `src/db/category-tree.ts` only when the `categories` table is empty (insert only, never rewritten after, so the admin's edits stay; 0019) and upserts the vehicle list from `src/db/vehicle-catalogue.ts`; every migrate path does both, whatever `SEED_DEMO_DATA` says, and seals any plain https feed address, asking for `DATA_ENCRYPTION_KEY` only when it finds one (0012, S10.3)) | `npm run db:up`, `.env` |
| seed | `npm run db:seed` (demo network, shops, feeds and feed-category mappings; creates no category and no products, and fails only when the `categories` table is empty, so migrate first (a demo mapping whose category the admin removed is skipped, uncounted); prints `seed: networks=N shops=N feeds=N categoryMappings=N`; always seeds, whatever `SEED_DEMO_DATA` says) | `npm run db:up`, migrated database, `.env` |
| import feeds | `npm run import-feeds` (imports every approved feed, CSV or XML, plain or gzip, detected from the bytes, and prints counts and rejected rows; the per-feed output lines (`own_product`, `ean: filled`, `attributes: unparsed`, `removal: skipped`) and the failure codes are specified in `docs/feeds/catalogue-file.md`, and none of them changes the exit code except a failed feed (exit 1); `npm run import-feeds -- --feed <id>` imports one, `--allow-large-removal` after it lifts the `small_import` removal guard (0018), and any other argument form exits 2 with a usage line; a catalogue-file feed (S3.7) is read from `catalogue-files/`, see the "In short" section of `docs/feeds/catalogue-file.md`) | `npm run db:up`, migrated and seeded database, `.env`; for a catalogue-file feed also the file in `catalogue-files/` |
| new migration | `npm run db:generate -- --name <name>` (`drizzle-kit generate`, writes SQL from `src/db/schema` to `src/db/migrations`; commit it) | nothing, no database |
| build CLI | `npm run cli:build` (`tsc -p tsconfig.cli.json`, output in `dist/`, git-ignored) | nothing; the three verbs above run it first |
| create admin | `npm run create-admin` (email, then password of 12 to 128 characters, on stdin; no arguments; prints `created`, `updated, sessions ended` or the latter with `, lock cleared`; it sets the password only, the admin cannot sign in until `enrol-admin` has run) | `npm run db:up`, migrated database, `.env` with `AUTH_SECRET` |
| enrol admin | `npm run enrol-admin` (email on stdin; no arguments; prints a 32-character key once, never again; replaces any earlier key, ends that admin's sessions and clears any lock; the docs name the safe way to run it, `docs/development/local-setup.md`) | `npm run db:up`, migrated database, `.env` with `AUTH_SECRET` and `DATA_ENCRYPTION_KEY` |
| e2e | `npm run test:e2e` (`playwright test`; its global setup builds and starts its own Compose project, `los-tres-e2e` by default, and its teardown removes it; see `docs/development/gate-and-ci.md`) | Docker running, `.env` with `SEED_DEMO_DATA=true`, `AUTH_SECRET` and `DATA_ENCRYPTION_KEY`, four free loopback ports from `E2E_APP_PORT` (3020), Playwright browser; the development stack is not needed |
| check | `npm run check` (`db:up`, then `lint`, `typecheck` and `test` side by side: all of Vitest; no image build, no Playwright; budget 90 s, 0006 rule 13) | Docker running, `.env` |
| **gate** | `npm run gate` (`npm run check && npm run test:e2e`; CI runs the same steps in three jobs, see CI in `docs/development/gate-and-ci.md`) | Docker running, `.env` with `SEED_DEMO_DATA=true`, `AUTH_SECRET` and `DATA_ENCRYPTION_KEY`, Playwright browser |

**Repeat run (`gate-repeat`, 0006 rule 7).** How to start and read `.github/workflows/gate-repeat.yml`
is the `gate-repeat` skill (`.claude/skills/gate-repeat/SKILL.md`). It is never a
required check. For a pull request from a fork, read its diff first and start the run
from a branch other than `main`.

Helpers:

- `npm run env:init`: create `.env` with generated secrets; exits 1 and changes
  nothing if `.env` already exists. Never commit `.env`.
- `npm run db:up`: start the `db` service and wait until healthy.
- `npm run stack:up`: build and start `app` and `db`, and wait until healthy.
- `npm run stack:down`: stop the Compose stack (the database volume is kept).
- `npm run test:e2e:install`: install the Playwright chromium browser.
- `npm run dev`: Next.js dev server on the host; `npm run build`: production build.

Always:

- Never commit a real value (the owner identity), a real catalogue file or a collected file (`docs/development/local-setup.md`, `docs/feeds/catalogue-file.md`).
- No collected file goes in `catalogue-files/` (`docs/feeds/catalogue-file.md`).
- `LOCAL_COLLECTED_DATA=true` only in the owner's local `.env` (`docs/feeds/catalogue-file.md`).
- No admin deploy before the go-live checklist in docs/product/mvp.md is done (0012; `docs/development/local-setup.md`).
- Before any public deploy, `SITE_URL` is the public https origin (`docs/development/search-engines.md`).
- The deploy keeps a reverse proxy from logging the `/buscar`, `/api/buscar` and `/mi-coche` query string (`docs/development/search-engines.md`).
- A managed PostgreSQL must allow `CREATE EXTENSION unaccent` (0002; `docs/development/search-engines.md`).

## Canonical documentation

| Doc | Role |
|---|---|
| `docs/product/vision.md` | one-page product vision: who it is for, the problem, what sets it apart, how it earns, where it goes; sits above `mvp.md` and changes no scope |
| `docs/product/mvp.md` | approved MVP scope: in, out, settled owner calls |
| `docs/decisions/` | stack and architecture decisions, numbered |
| `docs/development/local-setup.md` | read it when a port is taken, the stack will not start, a second checkout runs the gate, or the work touches `.env` settings |
| `docs/development/gate-and-ci.md` | read it when the work touches a test config, the e2e stack, a workflow or a budget |
| `docs/development/search-engines.md` | read it when the work adds a public page or a query parameter, or touches metadata, robots or the sitemap |
| `docs/feeds/catalogue-file.md` | read it when the work touches feed files, the import or the collected wall |
| [GitHub Project 3](https://github.com/users/movie-clip/projects/3) | the board: status, priority and size of every epic, story and ticket |

## Git and tickets

- **GitHub Issues track the work; story files hold the spec.** An epic, a
  story and a ticket are each an issue, labelled `type:epic`, `type:story` or
  `type:ticket`, linked as sub-issues and placed on Project 3. A story issue
  links to its story file, which is what acceptance is checked against.
- **Board status:** Backlog → Ready → In progress → In review → Done. An issue
  reaches Ready only on a human's approval.
- **GitHub Flow.** `main` is always releasable. Each run that builds gets one
  branch, `<issue>-<slug>` (for example `12-feed-import`), and one pull request
  whose body says `Closes #<issue>`.
- **Agents may commit to the run's branch, push it and open a pull request.**
  Only the orchestrator does this, through the GitHub MCP server in `.mcp.json`.
  Specialist lanes never write to git or GitHub; read-only git is fine.
- **A change to how tests execute is repeated before it is merged (0006 rule
  7).** The owner starts `gate-repeat` on the pull request: five green copies of
  the gate, ten when it changes the worker count, the test-database setup or
  reset, or the CI job layout, with the run linked in the pull request body. A
  red copy is explained, not started again until it passes. Nothing checks this
  by machine. 0006 holds the file list and the uncovered case: the pull request
  that adds `gate-repeat.yml` before it is on `main`, and a fork pull request
  that changes `gate-repeat.yml` or `gate.yml`. A same-repository pull request
  that changes either file is expected to be repeatable by starting the run on
  its own branch with `pr` set: that is GitHub's documented behaviour, no run
  has shown it yet, and the first such dispatch will confirm it (0006).
- **Only a human merges.** No agent merges a pull request, pushes to `main` or
  force-pushes. `.claude/settings.json` denies those commands.
- **The repo and the board are public.** Never put a secret, token, email or
  personal data in an issue, comment, branch name or commit message.

## Conventions

- User-facing copy is Spanish (`es-ES`), kept out of inline markup in message
  files so another language can be added later.
