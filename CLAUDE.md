# Los Tres

A price-comparison site in and for Spain, in the family of hotline.ua: a
catalogue of products, each with the shops that sell it, sorted by price, and
a link to buy there. The MVP covers **car maintenance basics** only: engine
oil and oil, air, fuel and cabin filters, in one fixed category tree. The Sixt car-rental results page is the design reference for the catalogue, and Autodoc for auto-parts content. Products and prices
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
- **Category attributes:** the five engine-oil attributes (viscosity, volume, ACEA, oil type, approvals) are fixed in code with their closed sets (`src/server/category-attributes.ts`), come from five optional feed columns only (`viscosity`, `volume_l` in litres, `acea`, `oil_type`, `approvals`), and the import is their only writer. The row that creates a product writes them. An absent one is filled once by an eligible row (the S7.6 gate), and a held one is never changed or cleared. They are shown on the `aceite-de-motor` product page; three of them (viscosity, volume, ACEA) filter its category page (S15.5) and, with the price per litre of the lowest visible offer (S17.2), show as tags on its result rows; that category also sorts by price per litre; a volume is written "4 L" by `formatVolumeMl` only; there is no admin edit.
- **Clicks and analytics:** `/go/<offer>` click log without personal data;
  no ads (0009); no traffic analytics for now (0014)
- **Admin sign-in:** Better Auth 1.7.12 used as a library, server-stored
  sessions, no cookie before sign-in (0012)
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

First run on a fresh clone: `npm ci`, `npm run env:init`,
`npm run test:e2e:install`. The gate also needs Docker running and a free host
port for the database `npm run check` starts with `db:up` (db on 5433); if it is
taken, set `DB_HOST_PORT` in `.env` to change it. The gate does not start the
development app, so it does not need `APP_PORT` (3010) free; `APP_PORT` and
`SITE_URL` matter for `npm run stack:up` only.
The e2e run builds its own stack (see the e2e row below) and needs four more
free loopback ports: `E2E_APP_PORT` and the next three, 3020 to 3023 by default.
Set `E2E_APP_PORT` in `.env` to move them (a whole number from 1024 to 65532;
the other three are always `E2E_APP_PORT` plus 1, 2 and 3 and cannot be set).
The run stops with one line, before it starts anything, if one of the four equals
`APP_PORT` or `DB_HOST_PORT`. `E2E_BASE_URL` is retired: a non-blank value stops
the run with `e2e config: E2E_BASE_URL is no longer read; the e2e run starts its
own stack (#363). Remove it from .env`.

**Two checkouts running the gate at once.** The development project of a
checkout is named by `COMPOSE_PROJECT_NAME` in its `.env` (`los-tres`, the
`name:` of `compose.yaml`, when the entry is absent or blank), and the e2e
project and image names follow it (see the gate paragraph after the command table), so two checkouts
need three things different in `.env`: `COMPOSE_PROJECT_NAME` (a name in at
least one of them, and not the other's name), so each has its own containers,
network, volumes and image tags (otherwise the second build retags the first's
image and each e2e cleanup removes the other's stack); `DB_HOST_PORT`,
different from the other checkout's, with the port inside the same `.env`'s
`DATABASE_URL` set to the same value (a `DATABASE_URL` left on the other
checkout's port runs the integration tests against that checkout's database and
drops its test databases); and `E2E_APP_PORT`, with the two four-port ranges disjoint (starts
at least 4 apart) and clear of the other checkout's `DB_HOST_PORT` and any
running `APP_PORT`. No code checks the database port, the `DATABASE_URL` port
or an overlap between two checkouts (the run checks only its own checkout's
`APP_PORT` and `DB_HOST_PORT`); a clash fails the later start on a taken port.
The name must be lowercase letters and digits joined by single `-` or `_`, and
must not end in `-e2e` (so no development name equals an e2e name); otherwise
the run stops before it starts anything with `e2e config: COMPOSE_PROJECT_NAME
in .env must be lowercase letters and digits joined by single - or _, and must
not end in -e2e`, which never repeats the value. The e2e names read the
`.env` file only, and a `COMPOSE_PROJECT_NAME` held in the shell is ignored for
them (Compose still prefers it for the development stack, so set the name in
`.env`). Leave the first checkout unset and name only the second: adding the
name to a `.env` that has run before moves that checkout's development stack to
a new project with an empty database (migrate, seed and import again), and the
old `los-tres` containers keep running and holding their ports until
`docker compose -p los-tres down`.

After `npm run env:init`, fill in the owner identity in `.env` for the legal
pages: `OWNER_NAME`, `OWNER_NIF`, `OWNER_ADDRESS` and `CONTACT_EMAIL` are
required, and `OWNER_REGISTRY` is optional (blank omits the "Datos registrales"
line). `env:init` writes all five empty. While any of the four required values
is blank, `/aviso-legal` and `/privacidad` return 500; every other page, the
gate, `migrate`, `seed` and `import-feeds` still work, and
`/como-nos-financiamos` needs no identity. A changed value takes
`docker compose up -d`, not a rebuild. Never commit `.env` or a real value.

To load the demo data and see the demo product page (which carries the demo
notice, and a footer linking the three legal pages), continue with:

1. `npm run stack:up`: builds and starts `app` and `db`. The app
   container migrates the database on every start and, when `SEED_DEMO_DATA` is
   `true`, seeds the demo shops, feeds and feed-category mappings.
2. `docker compose run --rm app import-feeds`: the first import, which creates
   the demo products and offers. Seeding loads no products; this does.
3. Open `http://127.0.0.1:3010/producto/demo-filtro-de-aceite-oc-1234`
   (replace `3010` with `APP_PORT` if you changed it). It lists two shops,
   cheapest first. Running step 2 again changes nothing but prices and dates.

`SEED_DEMO_DATA` in `.env` turns the start-up seed on when it is exactly `true`
(case-insensitive). `.env.example` sets it to `true`, so `npm run env:init`
writes it. Compose defaults it to `false` when unset, so a server that omits it
shows no demo data. A `.env` created before slice B lacks the line and
`env:init` will not touch it: add `SEED_DEMO_DATA=true` by hand and run
`docker compose up -d` to recreate `app`. The e2e stack reads the same
`SEED_DEMO_DATA` from `.env`; without it, the e2e setup (the gate's last step)
fails with this message, on one line:

> e2e setup: the import found no approved feed. Set SEED_DEMO_DATA=true in .env and run the e2e again

The migrate, seed, import and create-admin verbs also run inside the app image
through Compose, against the Compose database: `docker compose run --rm app migrate`,
`docker compose run --rm app seed` (always seeds),
`docker compose run --rm app import-feeds [--feed <id>]` and
`docker compose run --rm app create-admin`. Scripts and tests add
`-T` (no TTY) and `--no-deps` when the stack is already up. Any verb other than
`server`, `migrate`, `seed`, `import-feeds` and `create-admin` exits 64. The
`npm run` forms read `.env` through `node --env-file`, rebuild
`dist/` first and use the host database; the Compose forms do not need `npm`
or a host port.

**Admin sign-in (S2.1).** There is no sign-up: an admin is created by
`create-admin`, which takes **no arguments** (any argument prints a usage line
and exits 2) and reads the email, then the password, from stdin (prompted on a terminal, lines 1
and 2 when piped; prompts, limits, output and exit codes are in
`src/cli/create-admin.ts`). Running it for an existing email replaces the password
and ends that admin's sessions: this is also the password recovery.

`.env` needs two settings for the admin area, both written by `npm run env:init`:
`AUTH_SECRET` (generated, at least 32 characters) and `SITE_URL`
(`http://127.0.0.1:<APP_PORT>`). A `.env` created before S2.1 lacks both and
`env:init` will not touch it: add them by hand and run `docker compose up -d`.
`SITE_URL` must be exactly the origin the browser uses, so open the admin at
`127.0.0.1`, not `localhost`; a different origin makes sign-in answer
"unavailable". Without them the admin pages show the Unavailable screen and
public pages are unaffected; the gate's e2e (`tests/e2e/admin.spec.ts`) fails
until `AUTH_SECRET` is set (its e2e app takes `SITE_URL` from `E2E_APP_PORT`, not
from `.env`). The e2e setup creates one admin, `e2e-admin@example.test`, once, in
the e2e stack's own database through `create-admin`; every admin spec signs in as it,
and the one `create-admin` test of `admin.spec.ts` uses an email of its own. The
development database gets no e2e admin. **S2.1 is password-only: do not
deploy the admin area before S2.2 adds a second factor** (0012).

**Catalogue file (S3.7).** The owner can add real products from a CSV or XML
file he writes (plain or gzip, the sixteen-column canonical layout `import-feeds`
already reads: four required columns, seven optional product columns and, from
S15.3, five optional engine-oil attribute columns). The full guide, with the columns, the file-name rule and the failure
codes, is `docs/feeds/catalogue-file.md`. In short:

- **Folder:** `catalogue-files/` at the repo root, the only folder a catalogue
  file is read from. It holds `.gitkeep` and nothing else tracked: its other
  contents are git-ignored (`.gitignore`) and excluded from the Docker build
  context and image (`.dockerignore`). **Never commit a real catalogue file.**
  **No file made by the collector goes in it**: that is `collected-files/`
  (next paragraph). The app cannot tell a collected file placed here from a
  hand-written one, so it would import unmarked.
- **Mount:** `compose.yaml` bind-mounts the folder read-only into `app` at
  `/app/catalogue-files`, so `npm run import-feeds` and
  `docker compose run --rm app import-feeds` read the same file with no step
  beyond placing it. A clone or `.env` from before S3.7 needs
  `docker compose up -d` once, so `app` is recreated with the mount.
- **Steps:** write the file; place it in the folder; on `/admin/tiendas` create
  the shop and a feed with the source "Archivo de catálogo" and the bare file
  name (no network); approve the feed first and leave the shop unapproved (two
  separate approvals, each starts unapproved; the import reads approved feeds
  only); run `import-feeds [--feed <id>]`; review the output, `/admin/productos`
  and `/admin/categorias` while nothing is public, mapping the file's
  categories there; then approve the shop and check the product. Registering, approving,
  importing or mapping alone publishes nothing: a product is public only with
  both approvals and a mapped category.
- **File name:** a bare name, at most 100 characters, only letters without
  accents, digits, `.`, `-` and `_`, ending `.csv`, `.xml`, `.csv.gz` or
  `.xml.gz`; matched exactly, upper and lower case included. Renaming the file
  of an approved file feed returns it to unapproved.
- **Failures:** a failed feed prints `failed <code>` with no path and the run
  exits 1 (the others still run): `file_name_refused` (stored name not a bare
  name), `file_not_found` (folder or exact file missing), `file_refused` (a
  link, not a regular file, or changed while opened).
- **Removal (S3.3, 0018):** an import flags `offers.is_removed` on the feed's
  offers absent from the file (never a delete), takes them off the site, and
  restores them if a later import has the row again; it never writes hide.
- **Not done:** no brand alias
  (`Bosch` and `Robert Bosch` stay two products, S7.3) and no re-matching of
  rows already stored; what a join writes to a stored product is an
  empty EAN, filled once from an eligible row (S7.6, US-7.6: approved shop and
  feed, offer and product not hidden, offer not in review, same side of the
  collected wall, no other product holding the EAN, first row wins, never
  changed or cleared; no command, and no admin way to edit an EAN), and an
  absent engine-oil attribute, filled once by the same gate (S15.3; a held
  attribute is never changed or cleared, no admin way to edit one). Two shops converge on a shared valid `ean`, or on the
  same normalised brand and part number (S7.1). Hide and unhide of a
  product or offer exist (S2.4): an admin finds a product at `/admin/productos`
  and hides or unhides it and its offers; hidden items stay hidden through
  every import, and an unhide publishes nothing by itself.

**Collected file (S12.2, 0017).** A file made by the owner's local-only collector
goes in its own folder, never in `catalogue-files/`. The full guide is the
"Collected files" section of `docs/feeds/catalogue-file.md`. In short:

- **Folder and registration:** `collected-files/` at the repo root, with the same
  rules as `catalogue-files/` (`.gitkeep` only tracked, git-ignored, kept out of
  the Docker context and image, mounted read-only at `/app/collected-files`).
  **Never commit a collected file.** Register it on `/admin/tiendas` with the
  source "Archivo recopilado (solo local)" and the bare file name; the name rule
  and the two separate approvals are those of a catalogue file. The place decides
  the marker: the importer marks every row of a collected feed, and nothing can
  detect a collected file put in `catalogue-files/`.
- **The local flag ("el ajuste local"):** `LOCAL_COLLECTED_DATA=true` in the
  owner's local `.env` only; on only for `true` (any case, trimmed). `.env.example`
  and `env:init` do not write it and Compose defaults it to `false`. After this
  change, and after any change of the value, run `docker compose up -d` once, so
  `app` is recreated with the new mount and the flag pass-through.
- **What the flag does:** it lifts the exclusion of collected rows on the local
  site and nothing else. Feed and shop approval, hide, review, removal and the
  category mapping all still apply. Without the flag, collected rows are on no
  public page. Collected rows are never indexed, never in the sitemap and never a
  counted click, flag on or off, and their `fitment` never counts. A hand-written
  row never merges into a collected product. A collected row never fills an
  unmarked product's empty EAN (S7.6, US-12.2 AC 29 unchanged); it fills only a
  collected product, and the flag never decides whether a fill happens. The same
  holds for the engine-oil attributes (S15.3): a collected row's attributes go
  only on collected products and never fill an unmarked one, and the flag never
  decides a fill.
- **Refusal (exit 78):** with the flag on and `SITE_URL` not a loopback origin
  (`localhost`, `127.x.x.x`, `[::1]`; unset or unparsable counts as not loopback),
  the container `server` verb, `npm run dev`, `next start` and `node server.js`
  exit 78 and print one line,
  `start refused: LOCAL_COLLECTED_DATA is on and SITE_URL is not a loopback origin`.
  `migrate`, `seed`, `import-feeds` and `create-admin` do not refuse. As a backstop
  the flag counts as off on every request whenever `SITE_URL` is not loopback.
- **Not done:** the flag covers collected files only, not hand-written ones.
  Using collected data on a public site needs a new owner decision (0017).

**Search engines (S6.2).** `SITE_URL` is also the public origin of canonical
links, the sitemap and the `Sitemap:` line of `/robots.txt`; **before any public
deploy it must be the public https origin**, or all of them point at
`127.0.0.1`. When it is unset, public pages still work but carry no canonical,
`/robots.txt` has no `Sitemap:` line and the sitemap answers 503.

- `/sitemap.xml` is an index of `/sitemaps/paginas.xml` (home and category pages)
  and `/sitemaps/productos-<n>.xml` (5,000 products per file). It lists a
  product only if it is public and has at least one offer from a feed that is
  neither demo nor collected (S12.2); a category only if its subtree holds such a
  product. No `lastmod`.
- Demo-only and collected-only products and categories are `noindex` and carry no
  canonical, whatever the local flag says.
- Canonical keeps only `?pagina=<n>` for n above 1; any other query parameter,
  including any future filter, is dropped from it; `marca` and `orden` on a
  category page (S11.4) are dropped like any other, and so are `viscosidad`,
  `volumen` and `acea` (S15.5) and `coche` (S5.7).
- Every page opened with `coche` (S5.7), whether or not the car is recognised,
  is `noindex` and carries no canonical; `coche` never appears in the sitemap.
- `/robots.txt` disallows `/go/`, `/api/`, `/mi-coche` (the car picker page,
  S5.7: also `noindex` with no canonical, `Referrer-Policy: same-origin`) and
  `/buscar` (the search page,
  which exists since S5.4: disallowed here and also `noindex` with no
  canonical, and it answers `Referrer-Policy: same-origin`). The search term
  travels in the URL, which the app never logs or stores; **the S9.1 deploy
  must keep any reverse proxy from logging the `/buscar` or `/mi-coche` query
  string** (`/mi-coche?volver=` can hold a search term), and a
  managed PostgreSQL must allow `CREATE EXTENSION unaccent` (0002). It does not mention the admin area,
  which sends its own noindex signals. `/go/<offer>` also answers
  `X-Robots-Tag: noindex, nofollow`.

| Purpose | Command | Needs |
|---|---|---|
| lint | `npm run lint` (`eslint .`) | nothing |
| types | `npm run typecheck` (`tsc --noEmit`, then `tsc -p tsconfig.cli.json --noEmit` for the CLI) | nothing |
| unit tests | `npm run test:unit` (`vitest run --project unit`) | nothing, no database |
| integration tests | `npm run test:integration` (`vitest run --project integration`) | `npm run db:up` |
| unit + integration | `npm test` (`vitest run`) | `npm run db:up` |
| timing tests | `npm run test:timing` (`vitest run --config vitest.timing.config.mts`: the files `tests/timing/**/*.timing.test.ts`, one worker, one file at a time; writes its tables to `timing-results/`, git- and docker-ignored; no gate step runs it) | `npm run db:up`; not beside another Vitest run, its setup drops every integration database and the next integration run rebuilds them |
| migrate | `npm run db:migrate` (applies `src/db/migrations` to the database in `.env`, then upserts the fixed category tree from `src/db/category-tree.ts` and the vehicle list from `src/db/vehicle-catalogue.ts`; every migrate path does both, whatever `SEED_DEMO_DATA` says; 0015) | `npm run db:up`, `.env` |
| seed | `npm run db:seed` (demo network, shops, feeds and feed-category mappings; creates no category and no products, and fails if the fixed tree is missing, so migrate first; prints `seed: networks=N shops=N feeds=N categoryMappings=N`; always seeds, whatever `SEED_DEMO_DATA` says) | `npm run db:up`, migrated database, `.env` |
| import feeds | `npm run import-feeds` (imports every approved feed, CSV or XML, plain or gzip, detected from the bytes, and prints counts and rejected rows; the per-feed output lines (`own_product`, `ean: filled`, `attributes: unparsed`, `removal: skipped`) and the failure codes are specified in `docs/feeds/catalogue-file.md`, and none of them changes the exit code except a failed feed (exit 1); `npm run import-feeds -- --feed <id>` imports one, `--allow-large-removal` after it lifts the `small_import` removal guard (0018), and any other argument form exits 2 with a usage line; a catalogue-file feed (S3.7) is read from `catalogue-files/`, see the Catalogue file paragraph of § Commands) | `npm run db:up`, migrated and seeded database, `.env`; for a catalogue-file feed also the file in `catalogue-files/` |
| new migration | `npm run db:generate -- --name <name>` (`drizzle-kit generate`, writes SQL from `src/db/schema` to `src/db/migrations`; commit it) | nothing, no database |
| build CLI | `npm run cli:build` (`tsc -p tsconfig.cli.json`, output in `dist/`, git-ignored) | nothing; the three verbs above run it first |
| create admin | `npm run create-admin` (email, then password, on stdin; no arguments; prints `created` or `updated, sessions ended`) | `npm run db:up`, migrated database, `.env` with `AUTH_SECRET` |
| e2e | `npm run test:e2e` (`playwright test`; its global setup builds and starts its own Compose project, `los-tres-e2e` by default, and its teardown removes it; see below) | Docker running, `.env` with `SEED_DEMO_DATA=true`, four free loopback ports from `E2E_APP_PORT` (3020), Playwright browser; the development stack is not needed |
| check | `npm run check` (`lint`, `typecheck`, `db:up`, `test`: all of Vitest; no image build, no Playwright; budget 90 s, 0006 rule 13) | Docker running, `.env` |
| **gate** | `npm run gate` (`npm run check && npm run test:e2e`; CI runs the same steps in three jobs, see CI below) | Docker running, `.env` with `SEED_DEMO_DATA=true`, Playwright browser |

`npm run gate` is `npm run check` (`lint`, `typecheck`, `db:up`, `test`), then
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
into each database that needs them and creates the one e2e admin. The global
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
which writes them to `timing-results/`. The gate has no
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

## Canonical documentation

| Doc | Role |
|---|---|
| `docs/product/mvp.md` | approved MVP scope: in, out, settled owner calls |
| `docs/decisions/` | stack and architecture decisions, numbered |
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
