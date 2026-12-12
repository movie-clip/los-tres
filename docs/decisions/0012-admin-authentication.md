# 0012 — Admin authentication: Better Auth as a library

Status: accepted, 2026-10-22. Built in S2.1 (admin sign-in).

## Decision

The owner's calls: use an off-the-shelf auth framework rather than a
purpose-built module; the tech lead picks it and the pick is independently
checked before the build; any needed library or framework may be added, each
with its own decision record. This is that record for the one new runtime
dependency.

- **Package:** `better-auth` 1.7.12, pinned exact in `package.json`. Its
  transitive packages (including `zod`, `kysely`, `jose`, `@noble/hashes` and the
  `@better-auth/*` adapter and telemetry packages) arrive with it and are
  accepted. `@better-auth/cli` is not added: the schema is written by hand in
  `src/db/schema/auth.ts`.
- **Used as a library only.** Server actions call `auth.api.*`. No HTTP handler
  is mounted (no `toNextJsHandler`, no `/api/auth/[...all]` route), so no
  sign-up, reset or other framework endpoint is reachable. The `nextCookies`
  plugin is not installed: it would write the `Set-Cookie` headers of every call,
  including session reads. `src/server/auth/actions.ts` forwards the cookies
  itself and is the only code that writes one.
- **Sessions are stored on the server**, in `admin_sessions`, and revoked by
  deleting rows. The absolute lifetime is 8 hours with no idle timeout and no
  refresh (`session.expiresIn` 28800 with `disableSessionRefresh`). The value is
  `SESSION_LIFETIME_HOURS` in `src/server/auth/config.ts`.
- **Passwords:** email and password, scrypt hash from `better-auth/crypto`,
  minimum 6 characters, no composition rule, maximum 128. No sign-up: admins are
  created by the `create-admin` command only. Recovery is re-running that
  command, which replaces the hash and deletes all of that admin's sessions.
- **Tables:** `admin_users`, `admin_accounts`, `admin_sessions`,
  `admin_verifications` (migration `0003_admin_auth`). They follow the framework's
  core schema, so they use text ids and cascade foreign keys, unlike the repo's
  identity ids and restrict keys. `admin_users.name` is always the constant
  `admin`.
- **The guard** (`src/server/auth/guard.ts`) is the only reader of the session
  cookie. Every admin page and every admin server action checks the role on the
  server first. A store failure fails closed (the Unavailable screen), never open.
  There is no middleware.

## No cookie before sign-in (guardrail 5)

The only cookie the app ever sets is `admin.session_token`
(`__Secure-admin.session_token` when `SITE_URL` is https): HttpOnly,
SameSite=Strict, Path=/, Max-Age 28800, value a signed opaque token. Nothing
sets a cookie before a successful sign-in.

- Better Auth sets no CSRF cookie. A wrong password and an unknown email give the
  same error and set nothing.
- On an expired or signed-out cookie, `getSession` emits `Max-Age=0` deletions.
  The guard asks for the headers and drops them, so no admin response carries a
  `Set-Cookie` header unless sign-in succeeded.
- Sign-out forwards the three framework deletions (`session_token`,
  `session_data`, `dont_remember`), which are deletions, not new cookies.

## CSRF

Better Auth's own origin check does not run on `auth.api` calls made without a
request, and Next.js lets a server action through when the request has no
`Origin` header. So `signInAction` and `signOutAction` refuse a missing or
mismatched `Origin` themselves (`src/server/auth/origin.ts`), and the cookie is
SameSite=Strict. `trustedOrigins` and the base URL are `SITE_URL`.

## Personal data (guardrail 5)

- `admin_sessions.ip_address` and `user_agent` are always null: a
  `databaseHooks` entry nulls them and a check constraint refuses anything else.
  Without that, the framework stores the request user agent and an empty-string
  IP.
- Logger and telemetry are switched off, so nothing, the email included, is
  logged by the framework. Rate limiting is off: it would need an IP-keyed store.
  Lockout belongs to S2.2.

## Considered

- **Auth.js (next-auth 5.0.0-beta).** Rejected. It is still beta. Its
  double-submit `authjs.csrf-token` cookie is set on the sign-in page, which
  breaks "no cookie before sign-in". Credentials login requires JWT sessions, so
  there are no server-stored sessions and a user's sessions cannot be ended.
- **Lucia 3.** Rejected: deprecated on npm.
- **A purpose-built module.** Not chosen: the owner preferred a framework, and the
  framework has an official TOTP plugin for S2.2.

## Consequences

- **The raw session token is stored in `admin_sessions.token`.** Whoever can read
  the database can use live sessions. For a local-only S2.1 that needs database
  access, which already gives everything; hashing the token is a later hardening.
- **S2.1 is password-only and local only. The admin area must not be deployed
  before S2.2** adds a second factor.
- **TOTP is chosen at S2.2**, not here; the framework's `twoFactor` plugin is the
  expected path. It sets a pending-second-factor cookie between password and code,
  which S2.2's design must check against "no cookie before sign-in".
- `better-auth` is ESM-only and the CLI is compiled CommonJS, so `create-admin`
  loads `better-auth/crypto` with a dynamic `import()`; Node 22 loads it. The CLI
  does not import the framework instance, only the hash function and Drizzle.
- `SITE_URL` must be exactly the origin the browser uses. Opening the app as
  `localhost` when `SITE_URL` says `127.0.0.1` makes sign-in answer Unavailable.
- Two new settings, `AUTH_SECRET` (at least 32 characters) and `SITE_URL`.
  Missing either makes the admin pages show Unavailable; public pages are
  unaffected.
- SameSite=Strict means a link to `/admin` from another site arrives anonymous
  and lands on sign-in. Accepted for a handful of admins.

## Note, 2026-10-23 (S6.2)

`SITE_URL` also serves as the public origin for canonical links, the sitemap and
the `Sitemap:` line of `robots.txt` (owner ruling, S6.2). This adds no setting.
In production it equals the browser origin anyway, so before a public deploy it
must be the public https origin. When unset, public pages still work, without a
canonical or a `Sitemap:` line, and the sitemap answers 503. The decision above
is otherwise unchanged.

## Amendment 2026-12-12 (S2.2, the second factor)

Owner rulings of 2026-12-12, run 2026-12-12-23-admin-totp, issue #23. This adds
the authenticator code and the lock that the first version left to S2.2, and it
changes the password minimum from 6 to 12 for new passwords.
Everything above this amendment stays, except the three sentences listed under
"Corrected".

### Decision

- **Every admin sign-in needs an authenticator-app code (TOTP).** It is a
  module of our own in `src/server/auth`, not the `twoFactor` plugin of Better
  Auth. The plugin sets a pending cookie between the password and the code,
  inserts and deletes a session row before the code is checked, accepts the
  same code twice, lets an admin who has not enrolled in with the password
  alone, and cannot enrol or reset from the command line. It was read and run,
  and not chosen. Better Auth stays a library behind `auth.api`; no HTTP
  handler is mounted. The password and the code are both checked before any
  session exists. The framework's password-only sign-in is switched off and no
  file calls it; a test fails if one does.
- **One page, three fields.** Email, password and code are posted together to
  the sign-in action. There is no second step. Every refusal (wrong password,
  unknown email, wrong code, a code already used, no second factor, a locked
  account, a stored secret that cannot be read) shows the same message, sets no
  cookie and does not say which factor was wrong. A fixed line on the page,
  the same for everyone, explains the code and the lock. The form works without
  script.
- **No new cookie.** The only cookie is `admin.session_token`, set after both
  checks. Nothing sets a cookie before a successful sign-in. This keeps "No
  cookie before sign-in" above, decisions 0009 and 0014 and the privacy page
  true as written.
- **The code:** six digits, 30-second steps, SHA-1, as authenticator apps
  default. The codes of the previous, the current and the next step are
  accepted. A code is accepted once: the last accepted step is stored for each
  admin, and a code is accepted only when its step is greater than that, in one
  conditional update that also inserts the session row, so two requests with
  the same code at the same moment cannot both pass.
- **An admin with no second factor cannot sign in.** They get the same refusal
  as any other failure. There is no self-enrolment page.
- **The lock.** Wrong codes, and codes already used, sent together with the
  right password are counted. Wrong passwords, unknown emails and admins with no
  second factor are not counted, so a person who knows only an email cannot lock
  an admin out. The count is taken before the code is checked, so requests
  sent at the same moment cannot be checked more often than the limit allows.
  Five wrong codes in a row lock that account for 15 minutes. A third lock in a
  row, with no right code between, stays until a command clears it. A right code
  resets the count and the number of locks. While an account is locked, a right
  code is refused with the usual refusal, nothing is counted and the lock is not
  lengthened. The state is stored with the admin's second-factor data and holds
  counts and times only, nothing about the caller. Starting a lock, and starting
  the hard stop, each write one log line with a short code, no email and nothing
  about the caller.
- **Every failure does the same work.** An unknown email, a wrong password, a
  wrong or spent code, an admin with no second factor and a locked account each
  perform the same number of password hashes and database statements (a dummy
  hash and a dummy secret stand in where an account or a secret is missing). This
  is tested by counting operations, not by timing.
- **A lost phone** is fixed by command on the server only. There are no
  recovery codes.
- **Enrolment is by command only.** `create-admin` is unchanged for the account
  and the password. A second command, `enrol-admin`, takes an email on standard
  input and no argument, makes a new key, stores it, ends that admin's sessions,
  clears that admin's lock and prints the key once, as 32 characters of text. It
  prints no email, no password and no link. The key works at once; there is no
  pending state, so a wrong scan locks that admin out until the command runs
  again. Nothing in the application shows the key again. No QR image is made.
  The docs name the safe way to run the command: inside the running app
  container first, a `run --rm` second, never redirected to a file, with the
  terminal's scrollback and screen sharing named as places the key can stay.
  Running `create-admin` again for an existing email also clears a lock.
- **The key is encrypted at rest** with `symmetricEncrypt` from
  `better-auth/crypto`, under a key kept in its own setting, `DATA_ENCRYPTION_KEY`,
  a different value from `AUTH_SECRET`, at least 32 characters, generated by
  `env:init`. A database
  dump shows the ciphertext, the last step used, the count of wrong codes, the
  number of locks and the lock end. With the key as well, the secret decrypts, so
  a backup is never kept beside the key. When the key setting is missing, the
  admin pages show the Unavailable screen to everyone and the public pages are
  unaffected. When the key is changed or lost, no stored secret can be read, the
  sign-in gives the usual refusal with a short code in the server log, and each
  admin enrols again by command; sessions are unaffected. The same setting is the
  one feed-URL encryption (S10.3) is expected to use; this amendment encrypts no
  feed address.
- **Sessions made before this amendment** end once, when the database change
  that ships with it is applied. Everyone signed in is signed out. After that,
  only a successful sign-in with a code makes a session. The enrol command ends
  the sessions of the admin it names.
- **Passwords.** The `create-admin` command refuses a password shorter than 12
  characters. Sign-in applies no minimum, so a password made before this
  amendment keeps signing in until it is replaced. Sign-in refuses a password of
  more than 128 characters like any wrong password, without hashing it. This
  replaces the minimum of 6 for new passwords.
- **No new dependency.** The code is written on `node:crypto` and tested
  against the public RFC 6238 test vectors.

### Corrected

- "Whoever can read the database can use live sessions" is wrong. The cookie
  holds the token and a signature made with `AUTH_SECRET`; the token alone,
  signed with another secret, or sent as a bearer header gives no session. A
  database dump alone opens no session. A dump together with `AUTH_SECRET` does.
  Hashing the session token is not part of this amendment; it stays a later
  hardening and becomes worth doing if backups leave the server beside
  `AUTH_SECRET`.
- "S2.1 is password-only and local only. The admin area must not be deployed
  before S2.2" now reads: this amendment removes that one reason. The other items
  of `docs/product/mvp.md` § Before going live remain, among them feed-URL
  encryption (S10.3). This amendment deploys nothing and changes no server.
- "TOTP is chosen at S2.2; the `twoFactor` plugin is the expected path" now
  reads: TOTP is chosen and the plugin is not used. "Lockout belongs to S2.2"
  is done here.

### What stays unprotected

- Passwords can be guessed without limit. Nothing counts wrong passwords and
  nothing about the caller is stored, so nothing can slow one caller. Each try
  costs the server about 75 ms of one processor core. The strength of the
  password is the only guard on that step.
- A guess at the code hits about 3 times in a million, because three codes are
  valid at once. Between two real sign-ins of an admin, an attacker fits at most
  14 guesses before the third lock stops them, about 4 in 100,000. A real
  sign-in resets the count, so the same round can start again.
- A person who has an admin's password can lock that admin out on purpose, and
  after three locks only the command opens it.
- Someone who sends many sign-ins at the same moment with the right password
  can, by careful timing, notice that they wait for each other, which wrong
  passwords do not. It costs them a lock each time, and the third lock stops
  them.
- The person who runs the enrol command sees the key.
- A stolen live session is not touched by this amendment; a session lasts 8
  hours, absolute.
- A shared team password in front of the admin on a server, if one exists, is
  outside this repository and is not a second factor.
- Nothing here changes a public page, or adds a visitor account, a passkey, an
  email or SMS code, a recovery code or a screen to manage admins.

### Consequences

- One new table and migration, which also ends every existing admin session
  once; one new setting, `DATA_ENCRYPTION_KEY`; one new command, listed in the
  entrypoint, `package.json`, `CLAUDE.md` and `docs/development/local-setup.md`.
- Every admin account must be enrolled before it can sign in again, and a
  `.env` made before this amendment needs the new setting.
- An admin can sign in once per 30-second step.
- Tests that need a session make it directly; tests of sign-in use a secret
  invented inside the test and never written to disk or to output.
