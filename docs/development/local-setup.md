# Local setup

First run on a fresh clone: `npm ci`, `npm run env:init`,
`npm run test:e2e:install`. The gate also needs Docker running and a free host
port for the database `npm run check` starts with `db:up` (db on 5433); if it is
taken, set `DB_HOST_PORT` in `.env` to change it. The gate does not start the
development app, so it does not need `APP_PORT` (3010) free; `APP_PORT` and
`SITE_URL` matter for `npm run stack:up` only.
The e2e run builds its own stack (see the e2e row of the command table in `CLAUDE.md`) and needs four more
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
project and image names follow it (see the gate paragraph in `docs/development/gate-and-ci.md`), so two checkouts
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
