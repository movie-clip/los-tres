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

The migrate, seed, import, create-admin and enrol-admin verbs also run inside the app image
through Compose, against the Compose database: `docker compose run --rm app migrate`,
`docker compose run --rm app seed` (always seeds),
`docker compose run --rm app import-feeds [--feed <id>]`,
`docker compose run --rm app create-admin` and
`docker compose run --rm app enrol-admin`. Scripts and tests add
`-T` (no TTY) and `--no-deps` when the stack is already up. Any verb other than
`server`, `migrate`, `seed`, `import-feeds`, `create-admin` and `enrol-admin` exits 64. The
`npm run` forms read `.env` through `node --env-file`, rebuild
`dist/` first and use the host database; the Compose forms do not need `npm`
or a host port.

**Admin sign-in (S2.1, S2.2).** There is no sign-up. An admin signs in with
email, password and the six-digit code of an authenticator app (0012, amendment
of 2026-12-12), and two commands make that possible. Neither takes an
argument (any argument prints a usage line and exits 2), and both read from stdin
(prompted on a terminal, line 1 piped).

- `create-admin` creates the account or replaces its password, and reads the
  email, then the password (12 to 128 characters; lines 1 and 2 when piped;
  prompts, limits, output and exit codes are in `src/cli/create-admin.ts`).
  Running it for an existing email replaces the password, ends that admin's
  sessions and clears a lock: this is also the password recovery. It does not
  touch the authenticator key.
- `enrol-admin` reads the email, makes a new key, stores it encrypted and prints it
  once as 32 characters, the last line of its output (the other lines, and the
  refusals with exit 2, are in `src/cli/enrol-admin.ts`). It replaces any earlier key at
  once, ends that admin's sessions and clears a lock. The key works as soon as the
  command ends: there is no first code to confirm it, so a wrong scan locks that
  admin out until the command runs again. An admin with no key cannot sign in.

**The order, for a new admin:** `npm run stack:up`, then `create-admin`, then
`enrol-admin`, then enter the key in the authenticator app (by hand, as a
time-based key with 6 digits every 30 seconds; there is no QR image), then
sign in at `/admin/acceso` with the email, the password and the code. **For an
admin who already has an account**, `enrol-admin` alone: the password stays as it
was, and the admin signs in with it and a code. Every admin account made before
the authenticator code is in that case: none can sign in until `enrol-admin` has
run for it, and applying the change (the migration, on the next app start)
ends every admin session once.

**Run `enrol-admin` the safe way.** Inside the running app container first:

```
docker compose exec app ./docker-entrypoint.sh enrol-admin
```

(`exec` does not go through the image's entrypoint, so the script is named.)
When the stack is not up, a one-off container second:
`docker compose run --rm app enrol-admin` (add `--no-deps` when the database is
already running). Type the email at the prompt, not on the command line: shell
history keeps the command line. Never redirect its output to a file or pipe it
to another program, because the key would stay on disk. Where the key can stay
without you meaning it to: the terminal's scrollback (clear it, or close the tab,
once the key is in the app) and any screen sharing or recording while it
shows. The application never shows the key again; if it is lost, run the command
again. The key is no secret from whoever runs the command; that is accepted for a
team of three. A script that needs it (the tests do) pipes the email in with
`-T` and keeps the key in memory only.

When every code is refused for an admin whose key was just entered, check
the phone's clock first: a phone whose clock is not set automatically drifts, and
a code more than one 30-second step away is refused. Each wrong code sent with
the right password counts: five in a row lock that admin for 15 minutes, and a third
lock in a row holds until `enrol-admin` or `create-admin` is run for that email.

`.env` needs three settings for the admin area, all written by `npm run env:init`:
`AUTH_SECRET` (generated, at least 32 characters), `DATA_ENCRYPTION_KEY`
(generated, at least 32 characters, and not the same value as `AUTH_SECRET`; it
encrypts the authenticator keys and the https feed addresses in the database) and `SITE_URL`
(`http://127.0.0.1:<APP_PORT>`). A `.env` created before S2.1 lacks `AUTH_SECRET` and `SITE_URL`, and one created before S2.2
lacks `DATA_ENCRYPTION_KEY`; `env:init` will not touch an existing `.env`: add
them by hand and run `docker compose up -d`. For the key, this command, run from
the project folder, appends the line with a generated value, prints no value, and
changes nothing when the line is already there (tried in PowerShell and in
Git Bash):

```
node -e "const f=require('fs');const t=f.readFileSync('.env','utf8');if(/^DATA_ENCRYPTION_KEY=/m.test(t)){console.log('already there')}else{f.appendFileSync('.env',(t.endsWith('\n')?'':'\n')+'DATA_ENCRYPTION_KEY='+require('crypto').randomBytes(24).toString('hex')+'\n');console.log('added')}"
```

Do it in every checkout that runs this code. Keep a copy of the value in the password manager, apart from any database backup: with the value, a backup's keys and feed addresses decrypt. If it is lost or changed, no stored authenticator key opens, every admin's sign-in is refused with the usual message and each runs `enrol-admin` again (sessions are unaffected), and no stored feed address opens: type each affiliate feed's address again in the admin, approve it again. Until then, with no usable key an approved feed's import fails with `key_setting`, with a changed key it fails with `address_unreadable`, and a feed whose address was typed again is skipped until it is approved. `SITE_URL` must be exactly the origin the browser uses, so open the
admin at `127.0.0.1`, not `localhost`; a different origin makes sign-in answer
"unavailable". Without a setting the admin pages and the sign-in page show the
Unavailable screen to everyone, `enrol-admin` exits 1 with `failed (DATA_ENCRYPTION_KEY is not set)`
and public pages are unaffected. The gate's e2e (`tests/e2e/admin.spec.ts`
and every admin spec) fails until both `AUTH_SECRET` and
`DATA_ENCRYPTION_KEY` are set in `.env` (its e2e app takes `SITE_URL` from
`E2E_APP_PORT`, not from `.env`); a spec that makes its session directly names
both settings, `admin.spec.ts` says only `enrol-admin exited 1`. The e2e setup creates
two admins in the e2e stack's own database through `create-admin`:
`e2e-admin@example.test`, whose sessions every admin spec makes directly without the
form, and `e2e-code-admin@example.test`, which the tests that sign in with a code
enrol again first; the one `create-admin` test of `admin.spec.ts` uses an email of
its own. The development database gets no e2e admin. **Do not deploy the admin
area before the go-live checklist in `docs/product/mvp.md` is done** (0012).

**Feed addresses are encrypted (S10.3).** An https feed address is stored
encrypted under `DATA_ENCRYPTION_KEY`; demo values and file names stay plain. The
first start of this version on a database that holds a plain address seals it
and needs the key then, and only then. Do this in each checkout whose database
holds an https feed address, a real one or an invented one (`/admin/tiendas`
lists the hosts); only a database with nothing but demo values and file names
needs nothing. Each checkout has its own database
and its own `.env`, and a database copied between checkouts needs the key it was
sealed with.

Before the first start:

1. Make no new copy of that database, and delete the dumps you do not need: a
   copy made now keeps the plain address.
2. Check that the `.env` has `DATA_ENCRYPTION_KEY`; add it with the command above
   if not.
3. Copy the key to the password manager, apart from any database backup. After
   the conversion it is the only way to read the addresses.
4. If you will replace the real API key at the network (step 8), get the new one
   ready now.

At the first start (`npm run stack:up` or `npm run db:migrate`), do not run
`import-feeds`: the conversion waits for it. Expect `migrate: sealed N feed
addresses`. After `npm run stack:up` the line is not on your terminal (the stack
starts detached): read it with `docker compose logs app`. `npm run db:migrate`
prints it directly. If you see `migrate: failed (DATA_ENCRYPTION_KEY is not set)` (or
`is too short`, or `is the same as AUTH_SECRET`), set the key and start again:
nothing was sealed, the SQL changes of the release stay, and the previous version
of the app still works on the database as it did.

After it:

5. Open `/admin/tiendas`: each affiliate feed shows its host. Run
   `npm run import-feeds -- --feed <id>` for one real feed: an import line means
   its address opens.
6. If the database ever had a copy (a dump, a backup, a volume snapshot or
   export, a copied folder, a synced folder), delete the ones you do not need.
7. The live database's own files keep old values for a while. A copy of the files
   made right after the conversion is not guaranteed clean; a dump made after it
   is.
8. If a plain copy left your control, or you cannot be sure, replace the real API
   key at the network, then type the new address in the feed's edit form. The
   feed returns to unapproved: approve it again. Only this makes old copies
   worthless.
