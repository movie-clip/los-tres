# Los Tres

A price-comparison site for Spain (car maintenance basics: engine oil and oil, air, fuel and cabin filters). The public site and
the admin area are one Next.js app, run with Docker Compose together with
PostgreSQL.

## Requirements

- Node 22 and npm (see `.nvmrc`)
- Docker Desktop, running
- Free host ports: 3010 (app) and 5433 (database). To change one, set
  `APP_PORT` or `DB_HOST_PORT` in `.env`; if you change `APP_PORT`, set
  `SITE_URL=http://127.0.0.1:<APP_PORT>` too, then run `docker compose up -d`.

## 1. First-time setup

```sh
npm ci
npm run env:init          # creates .env with generated secrets
```

Open `.env` and fill in:

- `OWNER_NAME`, `OWNER_NIF`, `OWNER_ADDRESS`, `CONTACT_EMAIL`: needed only for
  the legal pages (`/aviso-legal`, `/privacidad`); any test values work locally.
- Check `SEED_DEMO_DATA=true` (loads demo shops, feeds and feed-category mappings).
- Check `AUTH_SECRET`, `DATA_ENCRYPTION_KEY` and `SITE_URL=http://127.0.0.1:3010`
  are present (needed for the admin area). A `.env` made before the
  authenticator code lacks `DATA_ENCRYPTION_KEY`: see section 5.

Never commit `.env`.

## 2. Start the stack

```sh
npm run stack:up
```

Builds and starts `app` and `db`, and waits until they are healthy.
The app migrates the database and seeds the demo data on start. Migrating
also creates the fixed category tree (`Mantenimiento del coche` and its five
children), with or without demo data, and removes the old demo categories
from a database that still has them.

## 3. Load demo products

Seeding creates no categories and no products (categories come from migrate);
the first feed import creates the products:

```sh
docker compose run --rm app import-feeds
```

## 4. Public site (client)

- Home: http://127.0.0.1:3010/
- Demo product: http://127.0.0.1:3010/producto/demo-filtro-de-aceite-oc-1234
  (two shops, cheapest first)
- Other pages: `/categoria/<slug>`, `/como-nos-financiamos`, `/aviso-legal`,
  `/privacidad`, `/sitemap.xml`, `/api/health`

## 5. Admin area

There is no sign-up. An admin signs in with email, password and the six-digit
code of an authenticator app, and both come from the command line.

**A new admin**, in this order, with the stack running (`npm run stack:up`):

1. Create the account (line 1 email, line 2 password, 12–128 characters; the
   password below is an invented example, use your own):

   ```sh
   printf 'admin@example.test\nexample-password-12\n' | docker compose run --rm -T --no-deps app create-admin
   ```

   Or run `docker compose run --rm app create-admin` and answer the prompts.
   Running it again with the same email resets the password and clears a lock.
2. Give the account its authenticator key. At a terminal, type the email at the
   prompt:

   ```sh
   docker compose exec app ./docker-entrypoint.sh enrol-admin
   ```

   The last line it prints is a 32-character key, shown once. In the
   authenticator app add an account by entering the key by hand, as a
   time-based key (6 digits, every 30 seconds). There is no QR image. If the
   stack is not running, `docker compose run --rm app enrol-admin` does the same.
   Without the key an admin cannot sign in.
3. Sign in at **http://127.0.0.1:3010/admin/acceso** with the email, the
   password and the code the app shows. A code works once: if you have just
   used it, wait for the next.

**An admin who already has an account** (from before the authenticator code)
keeps the password: run step 2 alone, then sign in with the same password and a
code. Every admin who was signed in is signed out once when the app is first
started with this change, and none can sign in until step 2 has run for them.
Running step 2 again for the same email replaces the key: the old one stops
working at once and that admin's sessions end.

**Run `enrol-admin` carefully, the key is a secret.** Run it at a terminal,
never with its output redirected to a file or piped to another program.
The key stays in the terminal's scrollback and on a shared screen, so clear the
scrollback or close the terminal tab when you have entered it, and do not share
your screen while it shows. If the app then refuses every code, check that the
phone's clock is set automatically. Five wrong codes in a row lock that admin
for 15 minutes, and a third lock in a row stays until `enrol-admin` or
`create-admin` is run for the email again.

**An older `.env`** (made before the authenticator code) has no
`DATA_ENCRYPTION_KEY`, and `env:init` will not touch it. Without the line the
admin pages show the Unavailable screen to everyone (the public pages are
unaffected) and `enrol-admin` stops with `DATA_ENCRYPTION_KEY is not set`. Add
it, from the project folder; the command prints no value and changes nothing if
the line is there:

```sh
node -e "const f=require('fs');const t=f.readFileSync('.env','utf8');if(/^DATA_ENCRYPTION_KEY=/m.test(t)){console.log('already there')}else{f.appendFileSync('.env',(t.endsWith('\n')?'':'\n')+'DATA_ENCRYPTION_KEY='+require('crypto').randomBytes(24).toString('hex')+'\n');console.log('added')}"
```

Then run `npm run stack:up` so the app picks it up. The e2e run needs the
line too. Keep a copy of the value apart from any database backup: if it is lost
or changed, every admin runs `enrol-admin` again, and every affiliate feed's address is typed again and approved again.

**Feed addresses are encrypted (S10.3).** The same key encrypts every https feed
address in the database; demo values and file names stay plain. The first start
of this version on a database that holds an https feed address, a real or an
invented one, seals it and needs the key then; a database with only demo values
and file names needs nothing. Each checkout has its own database and its own `.env`. Before the first
start: make no new copy of that database and delete the dumps you do not need,
check the `.env` has `DATA_ENCRYPTION_KEY`, and keep a copy of it in the password
manager, apart from any backup. At the first start, do not run `import-feeds`:
the conversion waits for it. Expect `migrate: sealed N feed addresses` (after `npm run stack:up`, read it with
`docker compose logs app`; `npm run db:migrate` prints it directly); if you see
`migrate: failed (DATA_ENCRYPTION_KEY is not set)`, set the key and start again
(nothing was sealed, the SQL changes stay). After it, open `/admin/tiendas` and
import one real feed to see its address opens; if a plain copy of the database
left your control, replace the real API key at the network, type the new address
in the feed's edit form and approve the feed again. The full steps are in
`docs/development/local-setup.md`.

- Use `127.0.0.1`, not `localhost`: the origin must match `SITE_URL`, or
  sign-in reports "unavailable".
- **Admin → Tiendas** (`/admin/tiendas`): approve or disable shops and feeds.
  Only offers from approved feeds appear on the public site.
- Re-import after changing feeds: `docker compose run --rm app import-feeds`
  (or `--feed <id>` for one feed).

Do not deploy the admin area publicly: the go-live checklist in
`docs/product/mvp.md` comes first.

## Stop

```sh
npm run stack:down        # keeps the database volume
```

## Development without Docker for the app

```sh
npm run db:up             # only the database
npm run db:migrate        # also creates the fixed category tree
npm run db:seed
npm run import-feeds
npm run dev               # Next.js dev server on http://localhost:3000 (Next default)
```

With `npm run dev`, set `SITE_URL` to the dev server's origin for admin
sign-in, and run it with `npm run dev -- -p <port>` if 3000 is taken.

## Checks

`npm run gate` runs lint, types, unit/integration tests and Playwright e2e. The
e2e run builds and removes a Compose stack of its own, so it does not need the
stack above and does not touch its database. See `CLAUDE.md` for the full
command reference.
