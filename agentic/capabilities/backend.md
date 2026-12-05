# Capability pack: backend — project `los-tres`

For the `backend` lane (`engineer`). Server code, the data schema and migrations.

Slices A and B set the layout, delivery and migration conventions below. Route
shape is still to be written by the slice that adds one, through
`pack_corrections`.

---

## Contents

Read this file in full.

- **Before the stack is recorded**
- **Layout**
- **Guardrails, in code terms**
- **Definition of done for this lane**

**Tests.** A lane that owes tests (the test targets its order names, or those
picked by `PROTOCOL.md` § 2) or adds, edits or removes any test file reads the testing pack's `## Index` (`testing.md`)
and the topic sections its "read it when" rows select, writes the tests of its
test targets before the code, and calls `mattpocock-skills:tdd` when it writes
them (0006 amendment 2026-12-04).

---

## Before the stack is recorded

The stack is recorded in `CLAUDE.md` § Stack. Report `BLOCKED` if the tech-lead plan names no directory or file for what you are asked to build, or if it needs a framework or package-manager choice no recorded decision covers (`project.md` § Building before the stack exists).

## Layout

One Next.js app at the repo root, npm, Node 22. Server-only code: `src/config` (`local-flag.ts` (pure, no `server-only`, no `env.ts`): the only reader of `LOCAL_COLLECTED_DATA`, imported only by `visibility.ts`, `src/instrumentation-node.ts` and `src/cli/start-check.ts` (seams S-1, S-2); env readers, `getSiteName`, `isDemoSeedEnabled`, `getOwnerIdentity` in `owner.ts`: the only reader of `OWNER_*` and `CONTACT_EMAIL`; the four required throw "NAME is not set", `OWNER_REGISTRY` is optional), `src/db` (`getDb()`, `schema/`, `migrations/`, `runMigrations`, `category-tree.ts` (`FIXED_CATEGORY_TREE`, the starting data, and `ensureStartingCategoryTree`, insert-only on an empty table under the tree lock, decision 0019; no `server-only`, imported by `migrate.ts`, the seed and tests; its slugs are public URLs and never change), `vehicle-catalogue.ts` (`VEHICLE_CATALOGUE` and `ensureVehicleCatalogue`; no `server-only`; slugs frozen, retire a vehicle by removing its entry, upsert on slug; called by `runMigrations` and `resetDatabase`)), `src/server` (`visibility.ts`, `money.ts`, `matching.ts` (`matchProduct` and `selectByBrandPartNumber` take a `MatchScope`, default an unmarked row, for which marked products are invisible; `selectByEan` (step 1's lookup, shared with the importer's EAN-fill holder check, S7.6) sits beside `selectByBrandPartNumber`; the importer's `assignCategory` takes the same scope, DS-9), `category-attributes.ts` (pure, no `server-only`, relative imports only, imported by `importer/validate.ts` and `catalogue/product-page.ts`: the five engine-oil attributes, their closed sets and strict readers; the code is the sets' one home, SQL repeats none of them, S15.3; also `isViscosityGrade`, `isAceaSequence`, `PER_LITRE_ORDER_SCALE` (S17.2); `formatVolumeMl` is the one volume writer, "4 L" with U+00A0), `slug.ts` (with `isWellFormedSlug` and `toSlugWords(text, max)`, the one slug transform that `slugify` and `brandSlug` share), `error-code.ts`, `catalogue/` (`product-page.ts`, `category-page.ts`, `category-filters.ts` (server-only; `attributeSelectionWhere`, `attributeGroupPredicates`, `readAttributeFacets`: the S15.5 one-statement facets CTE, second reader of `attr_*` through non-attr aliases; also `oilRowColumns` and `perLitreOrder`, the per-litre ORDER BY, exact numeric `div(p·K, v)`, composed by category-page.ts and search-page.ts, S17.2), `oil-row.ts` (pure, no `server-only`: `OilRow`, `toOilRow`, null exactly off aceite-de-motor, S17.2), `filter-groups.ts` (pure, no `server-only`; `buildFilterGroups`, the filter types, re-exported as types by category-page.ts), `category-query.ts` (pure; sort and brand parsers, `brandSlug`, the one URL-value table, code English; `categorySorts(slug)`, the one list of sorts a category offers, the loader falls back to the default, S17.2), `search-query.ts` (pure, no `server-only`; `parseSearchTerm`, `eanCandidate`), `search-page.ts` (`getPublicSearchPage(term, page, vehicleId = null)`; names no visibility flag, logs only `search: failed (<code>)`, never the term or the vehicle id; with a car it groups fits, unknown, exact-code no-fit through `fit-listing.ts`), `page-loads.ts` (server-only: `loadCategoryPage`, `loadSearchPage`, the one `cache()` of each listing reader, shared by the page, its metadata and the chrome; no page keeps a local `cache(getPublic…Page)`), `category-tree.ts` (`getPublicCategoryTree`, and `getPublicSubcategories(slug)`, its projection for one root's children, #313), `shop-count.ts` (`countPublicShops()`: the whole-catalogue distinct-shop count under `offerOnSiteWhere()`, S17.4; `distinctShopCountSql()`, the one `count(distinct shops.id)` text; pure `shopSpread(rows)`, the product page's shopCount and savingCents from its own offer rows, S17.3; names no flag), `home-catalogue.ts` (`getHomeCatalogue()`: the home's one catalogue read, the tree plus the figures, no SQL of its own, no cache, S17.4), `fit-state.ts` (`fitStateSql` composable over products, `findActiveVehicle`, `readFitStates`, and by product slug `readProductFitState` and `readProductVehicles` (distinct counted vehicles in vehicle-list order, `FittedVehicle` = no id); names no flag, logs nothing, throws `FitStateError`: fixed message, the database code in `code`, no `cause`), `product-fit.ts` (`getProductFit(productSlug, car)`, S5.9: the banner read and the vehicles read run together, each caught on its own, so it never throws), `similar-products.ts` (`getSimilarProducts(productSlug)`, S17.3: the product page's similar block, a supplementary read; at most 2 statements and 4 rows, same category, never the product itself, under the two builders; names no flag; never throws, logs only `similar: failed (<code>)`), `fit-listing.ts` (`fitScope` derived table over `fitStateSql`, `groupRankSql`, `listedFitSql`, `fitCountsSql`, `listingGroupOf`; a statement that references `fit` more than once joins `fencedFitScope` (exported by fit-listing.ts, DISTINCT ON (id); search-page.ts uses it, category-page.ts still holds a private copy): a flattened fit_scope copies the fit CASE and its EXISTS subplans into every reference and priced the with-car card at 510,503 (JIT); names no flag; listings take a trailing `vehicleId` and throw a fixed error; `groupRankSql` and `fitCountsSql` take an optional `exact` (search only: a non-null boolean, `coalesce(codeMatch, false)`); with it a no-fit exact hit ranks 2 and counts in `exactNoFitCount`), `page-param.ts`, `non-blank.ts` (pure, no `server-only`, no import: `nonBlank`, the trim-to-null rule of product-page.ts and similar-products.ts; category-page.ts and search-page.ts still inline it), `product-jsonld.ts` (pure builder and serializer, no `server-only`: `JsonLd.tsx` imports it, decisions D-2, so it must stay free of `server-only`, `src/db` and `src/config` imports), `product-text.ts` (server-only, S7.7: `textOfferIdSql`, `textOffer`, `joinTextOffer`, `joinTextOfferSet`, `textColumns`, `textNameOrder`, `textMatchIdsSql`; `joinTextOfferSet` is the listing form (one DISTINCT ON set per statement; category and search cards), `joinTextOffer` stays the point-read form (product page, similar); the only public reader of `offers.title`/`offers.description`; names no flag), `demo.ts` (`indexableProductWhere`, the only demo-and-collected-by-offer condition; it excludes demo and collected alike, flag-independent, S12.2), `paths.ts` (`categoryListingPath` carries `marca`, `viscosidad`, `volumen`, `acea`, `orden`, `pagina` in that order (`coche` is added last by `withCar`), for chip, sort and pagination links; `categoryListingParams` is its pair list, used for the sort form's hidden fields; `categoryPath` stays the canonical-only builder; `searchPath` is the only builder of a /buscar URL), `seo.ts` and `sitemap-xml.ts` (all three pure, no `server-only`), `sitemap.ts`), `clicks/` (`go-path.ts`, `counting.ts`, `source-page.ts`, `offer-target.ts`, `record.ts`, `handle-go.ts`), `importer/` (`importer/ean-fill.ts`, pure, no `server-only`: `decideEanFill`, the one statement of the S7.6 fill rule; the write is `fillEmptyEan` in `importer/index.ts`; `importer/attribute-fill.ts` (pure, no `server-only`: `decideAttributeFill`, `readsAnyAttribute`; the gate is `fillGate` in ean-fill.ts, shared by both fills; the write is `fillAttributes` in index.ts, S15.3)), `seed/`), `src/cli` (thin mains for `migrate`, `seed`, `import-feeds`). Files in these four directories import each other relatively, never with `@/`: the CLI is compiled by `tsc -p tsconfig.cli.json` to `dist/` and run with `node --conditions=react-server`, and tsc does not rewrite aliases. ESLint enforces it. `tsconfig.cli.json` needs `lib: ["ES2023"]`: the default ES2022 lib types `useGrouping` as boolean and rejects `'always'`. Delivery files at the root: `Dockerfile`, `docker-entrypoint.sh` (verb dispatcher: `server`, `migrate`, `seed`, `import-feeds`; unknown verb exits 64), `compose.yaml`, `docker/db-init`. Every public route is under `src/app/(public)/`, every admin route under `src/app/admin/`. The public route `src/app/(public)/go/[offer]/route.ts` exports GET, HEAD and OPTIONS as one function and builds every response in one `respond()`. The sitemap routes are `src/app/(public)/sitemap.xml/route.ts` and `src/app/(public)/sitemaps/[file]/route.ts`. `src/proxy.ts` (the first proxy; matcher: every page except /_next, /api, /go, /admin and any path with a dot; it forwards the car as two request headers and rewrites missing pages) rewrites missing product, category and past-last search URLs to `/_404` using `src/server/catalogue/missing-page.ts` (`isMissingPublicPage`), which only calls the page loaders and parsers.

`.github/workflows/gate-repeat.yml` (manual): jobs `plan`, `copy-static`/`copy-integration`/`copy-e2e` (`repeat <n> <part>`; steps, runner and timeout = the matching gate.yml job's, but the checkout ref), `timing`; inputs reach shell only through `env:` in `plan`; no `continue-on-error`, no retry words on non-comment lines (gate-determinism `retryLines`).

`src/server/car/` (S5.7, the selected car): `state.ts` (pure CarContext types, `openedWithCoche`, `selectedSlug`, `selectedVehicleId`), `request.ts` (pure; the header names `x-car-slug` and `x-car-path`, `carRequestHeaders`, called by `src/proxy.ts`, and `carSlugFromUrl`, the one `coche` rule shared with `missing-page.ts`), `context.ts` (server-only `getCarContext()`, the only reader of `x-car-slug` and `x-car-path`), `vehicles.ts` (`readActiveVehicles`), `picker.ts` (the picker tree and `resolvePickerStep`) and `return-path.ts` (pure; `parseReturnPath`, `returnPath`, `carLinks`). `carLinks(car, ownPath)` never reads `car.path` (#517); `ownPath` comes from `getOwnPath()` (`catalogue/current-own-path.ts`, server-only) or the page's own `categoryOwnPath`/`searchOwnPath` (`catalogue/own-path.ts`, pure).

Admin reads and writes live in `src/server/admin/` (server-only, no `'use server'`); `sources.ts` is the only writer of networks, shops and feeds outside the seed (insert and update; `deleteFeed` deletes one not-demo, not-approved, never-clicked feed with its offers, mappings and fitments, S3.9; no file deletes a shop or network; `createFileFeed(form, kind)` and the `updateFeed` file branch serve both file kinds (`catalogue_file`, `collected_file`), and no `.set()` on feeds names `sourceType` (seams S-11); its createFeed and updateFeed branch on the `source` field (create) or the stored source (edit) for a catalogue-file feed, and `displayableFileName` is called only there (S3.7, seams test); the seam, `architecture.md` § The seams the product forces); `feed-host.ts` `feedHost` is the only function that turns a stored feed URL into text, the host or null; `source-rules.ts` holds the pure form rules and notice keys (a `'use server'` file may export only async functions). `category-mappings.ts` holds the S4.2 reader and the three mapping writers; an action file may re-export their types with `export type { ... } from` (type-only). `category-tree.ts` is the tree read and the only writer of `categories` besides the start step (seams); `category-tree-rules.ts` holds the pure name rule, `CATEGORY_NAME_MAX` and `UNREMOVABLE_CATEGORY_SLUG`; actions in `arbol/actions.ts`. No file under `src/server/admin`, `src/app/admin` or `src/components/admin` may name `category-attributes` (seams, S15.3 AC 41): hold a needed value locally and pin it in a unit test. `products.ts` is the S2.4 admin product read and the only writer of the hidden flags; it sets that flag and nothing else, and the closed offers-write list is [importer/index.ts, admin/products.ts, admin/sources.ts (delete only, S3.9)]. `product-rules.ts` holds the pure list-query and href rules and is the only server file besides auth that may name an admin path. Admin server actions live beside their page as `src/app/admin/(shell)/<route>/actions.ts` and import server code with `@/`.

Admin sign-in code is `src/server/auth`: `config.ts` (no `server-only`), `auth.ts` (`getAuth()`), `accounts.ts` (`upsertAdmin`, the only writer of `admin_users` and `admin_accounts`, and the only deleter of `admin_sessions` besides Better Auth), `guard.ts`, `actions.ts`, `origin.ts`. `src/cli` also holds `create-admin.ts` and `stdin.ts`.

`better-auth` is ESM-only and the CLI is CommonJS: a static import in the CLI graph fails `tsc` with TS1479, so import it with `await import('better-auth/crypto')`; Node 22 loads it. Never switch the CLI to ESM for this.

Compose binds every published port to `127.0.0.1`. The `app` image runs `HOSTNAME=0.0.0.0`. `.gitattributes` keeps `*.sh` LF. Pinned: TypeScript 5.9 (npm `latest` is 7.x, unverified against eslint-config-next), ESLint 9, Next 16, Postgres 17.

`src/instrumentation.ts` `register()` runs once per server under `next dev`, `next start` and `server.js`; Node-only code goes in `src/instrumentation-node.ts` behind `NEXT_RUNTIME === 'nodejs'`. A union member whose discriminant is itself a union (`'catalogue_file' | 'collected_file'`) is not removed by a `!==` test on one literal: narrow on the other member's literal instead.

Next 16 loads `.env` itself, so `npm run dev` needs no env loader. If a host port is taken (for example 3000), set `APP_PORT` in `.env`; never stop another project's container to free it.

English in code and the database, Spanish only in URLs and messages (owner ruling D-8, S11.4): identifiers, enum values, column values and collations are English or locale-neutral; Spanish appears only as public URL segments and parameter values (`categoria`, `producto`, `marca`, `orden`, `precio-desc`) and in `messages/es-ES.json`. Where a URL value is Spanish, one table maps it to the English internal value (`category-query.ts`). Name sort uses `collate "und-x-icu"`, never a Spanish collation.

Identity ids are not reused or rewound: a seed re-run burns identity values on `on conflict do nothing`, so ids 1 and 2 hold only on a fresh database. Tests and scripts look feeds up by slug or url, never assume an id after a second seed. A `shop_upload` feed fixture needs no `network_id`; an `affiliate_network` feed row without one fails `feeds_affiliate_network_required`.

Working-copy files are CRLF on Windows (autocrlf), so a scripted multi-line string replace on an existing file silently does nothing: use the Edit tool and check `git diff`. A Bash heredoc append (`cat >> file`) to a CRLF file leaves mixed endings; normalise with `sed -i 's/\r$//; s/$/\r/'` and check `file`. In Git Bash, a `\\` inside a quoted heredoc reaches Python as one `\`; build a backslash with chr(92). `sed -i` rewrites a CRLF file as LF.

`seams.test.ts` fails on the text `prototipo` anywhere under src, comments stripped only, so a code comment must not use the word.

A JS array bound inside a Drizzle `sql` template expands to `($1, $2)`, not an array: bind a `text[]` value with `sql.param(value, products.attrAcea)` so the column encodes it.

To read the SQL a builder renders, run `NODE_PATH=<repo>/node_modules node --conditions=react-server --import tsx <script>` with `PgDialect.sqlToQuery`; `server-only` needs the condition.

In a `db.$with(...)` CTE, a `sql.as('x')` field renders unqualified (`"x"`) inside a `sql` template, a table column renders `"<cte>"."<column name>"`, and `${cte}` renders the bare CTE name, so a scalar subquery `from ${cte}` can reference both.

## Guardrails, in code terms

- **(1) Visibility.** Every public read goes through the one visibility scope,
  `src/server/visibility.ts`: approved feed, not hidden, not in the matching
  queue, and product mapped to a category (`products.category_id` is not null). The same file holds `countedFitmentWhere()` and `activeVehicleWhere()`: a fitment counts when its feed and shop are approved and the vehicle is not retired. Only admin-scoped paths approve feeds or hide items: the admin approval writer `sources.ts` and the admin hide writer `products.ts`. Seeds are
  insert-only (`on conflict do nothing`) and create nothing approved except
  rows marked `is_demo` and the demo shops, and insert the demo
  `feed_category_mappings` (on conflict do nothing). Seeds create no category: the starting tree comes from `ensureStartingCategoryTree` at the end of `runMigrations`, and the seed throws only on an empty `categories` table and skips, uncounted, a demo mapping whose category is gone. A mapping decides category
  only, never the visibility of a feed. They never change an existing row.
  The importer sets `products.category_id` after creation only from null (first
  mapped wins) and never clears it: the one product column it touches later. The admin mapping writer is the second and only other writer of that column: it moves and clears it in one transaction with the mapping record (S4.2).
  A mapping record with `category_id` null means outside scope; the importer's `loadMappings` must use `isNotNull(feedCategoryMappings.categoryId)` in Drizzle, never raw SQL text, or the S5.1 'is not null' seams rule fails. The importer's per-feed transaction takes `FOR SHARE` on its feed row and an admin mapping save takes `FOR NO KEY UPDATE` on it (S4.2, D-16).
  `SEED_DEMO_DATA` is true in `.env.example` and false by default in Compose.
  `src/server/importer/index.ts` is the only writer of `offers.is_removed` (S3.3): it sets it on a feed's live offers absent from an import that passed `decideRemoval` (`importer/removal.ts`, pure, guard 10 and 50%), clears it in the `writeOffer` upsert, and writes no other flag.
  `demoOnly` on the product and category page data is computed only in `src/server/catalogue` from `feeds.is_demo` over visible offers; no file under `src/app` or `src/components` names `isDemo`.
  Drizzle 0.45 `update().set().from(table).where().returning()` works and qualifies RETURNING columns (`setFeedApproval` reads the shop's flag in the same statement).
  The category and product read models inner-join `categories` and return `categorySlug`; the join is not a filter (`isNotNull` stays in `visibility.ts`).
  Sitemap and `indexable` = `indexableProductWhere()` (`demo.ts`; excludes demo and collected alike, flag-independent, S12.2); the literal call must appear in `sitemap.ts`;
  marked rows are excluded only inside `visibleOfferWhere`/`visibleProductWhere` via `collectedRowsShown()`; `markedFeedSql`/`markedProductSql` are named only in `visibility.ts`, `demo.ts`, `offer-target.ts` and `category-mappings.ts` (seams S-7); seams C-4 reads the literal text `collectedRowsShown() ? undefined : not(markedFeedSql())` (and the `markedProductSql` twin) inside the bodies of `visibleOfferWhere` and `visibleProductWhere`, so a refactor must keep that expression written in those two bodies;
  the not-public reason (US-2.5) is computed only in `visibility.ts` from `offerRules`/`productRules`, the same tables the public conditions AND; admin files only select it;
  admin counts take their conditions from `visibility.ts`: `currentOfferWhere()` (not removed) and `offerOnSiteWhere()` (`visibleOfferWhere` AND `visibleProductWhere`, the S2.5 on-site meaning); `sources.ts` names neither flag (S2.6);
  `/admin/categorias` `hasOffers` comes from `category-mappings.ts`'s own `carried` and `emptyCells` reads (any offer row), not from `AdminFeed.offerCount` (S2.6 D-5);
  `products.is_collected` is written only in `createProduct` (`importer/index.ts`), once, from the feed's source kind (seams S-4, S-5); `demo.ts` names `feeds.isDemo` only inside `src/server/catalogue`.
  Seams S-4/S-5: outside `importer/index.ts`, `matching.ts`, `visibility.ts` and `src/db` no code may write `.isCollected` or an `isCollected:` key, and `index.ts` may hold exactly one `isCollected:` (createProduct); a select aliases the column (`marked: products.isCollected`), which is why `EanFillFacts.product` names it `marked`.
  The importer's known-offer facts (offer hidden or in review, product EAN, hidden and marker) come from the one `findOffer` statement, joined to products by key (S7.6); a new row that attached reads the product by primary key only when it carries an EAN (`readFillTarget`).
  `products.attr_*` are read only by `catalogue/product-page.ts` and `catalogue/category-filters.ts` (S15.5), both through non-attr aliases (`viscosity: products.attrViscosity`); an `attr…:` object key outside `src/db` and `importer/index.ts` is a write (S15.3 D13).
  The known-offer and attach facts carry `held.<key>` from `isNotNull(products.attr_x).mapWith(Boolean)` in `fillTargetColumns`; never raw `is not null` SQL text (the S5.1 seams rule).
  `offers.title` and `offers.description` (S7.7) are written only by `writeOffer` in `importer/index.ts`: on insert from the row, and on conflict filled once, together, while `offers.title` is null (`coalesce` and a `case` on the old title); never changed or cleared; no eligibility gate; CHECK `offers_description_needs_title`.
  `textSourceOfferWhere(shown)` in visibility.ts is the offer rule table plus `isNotNull(offers.title)` plus the flag-independent wall; product rule `no_text` (code `product_no_text`) is last in the product table; a public reader that groups by product joins `textOffer` and adds `textOffer.id` to its GROUP BY (S7.7).
  Public search no longer reads `products.search_vector`: its text route is `textMatchIdsSql(term)` (product-text.ts), an uncorrelated set of matching product ids; search-page matches `products.id in (text ids union all exact-code ids)`. Only the admin search reads the stored vector (S7.7, D-12, R-8). Do not turn it back into a per-product condition or an OR with the code match: the planner prices such a filter as half the visible products, and the with-car statements, which evaluate the fit state per row, then pass `jit_above_cost` (CR-1). The with-car search card statement applies `match` once, inside `fitScope`; repeating it in the outer WHERE made a looped semi-join that re-filtered the text set per joined row (36 s at 5,000 matches).
- **(2) No scraping in this repo.** The importer fetches only the URL of a feed registered in
  the database, and parses it as CSV or XML feed data (a file from the owner's
  separate local-only collector is such a feed, decision 0017). Never add a
  crawler, a headless browser or an HTML parser for shop pages to this repo.
  `src/server/importer/source.ts` is the only place that fetches or reads a
  feed. It is also the only place in src/ that names the folders `catalogue-files/` and `collected-files/` (S12.2; a `collected_file` feed reads only the second, through the same `readCatalogueFile`); `src/server/catalogue-file-name.ts` is the pure name rule shared by the admin writers and the importer (seams test). `src/server/importer/fitments.ts` is the only inserter of `fitments`; it and `admin/sources.ts` (`deleteFeed`, S3.9) are the only deleters; no file updates them (a seams test fails on any other); a new optional feed column is appended last to `OPTIONAL_COLUMNS` in `validate.ts`, which XML picks up through `CANONICAL_COLUMNS`; new report fields are zeroed in `emptyReport` and printed in `report.ts`; a new offers write stays in `importer/index.ts`, and a pure helper module beside it must not contain the text `update offers` or `.update(offers)`, even in a comment, or the seams offer-writer list grows.
- **(3) Roles.** Every route declares whether it is public or admin. Admin
  routes and server actions check the session on the server. The session check is `src/server/auth/guard.ts` (`requireAdminPage`, `requireAdminAction`, `checkAdminSession`); sign-in and sign-out are `src/server/auth/actions.ts`, the only code that writes a cookie. Better Auth runs through `auth.api` only, with no `nextCookies` plugin and no route handler.
- **(4) Money.** Integer cents, through the single money helper,
  `src/server/money.ts` (parse and format).
  Feed prices are parsed from their decimal text straight to cents, never
  through a float. No float column and no float arithmetic.
  `pricePerLitreCents` in `money.ts` is the only per-litre figure: BigInt, half up, a display figure never stored or summed.
- **(5) Personal data.** The click row (`src/db/schema/clicks.ts`) has no IP, user agent, cookie or referer field; `source_page` is a same-origin site path validated in code and by a database check.
  - Only `src/server/clicks/counting.ts` reads the user agent, in memory.
  - Only `src/server/clicks/record.ts` writes `clicks`.
  - Every offer in a fresh dev or e2e database sits on a demo feed, so a `/go` request never writes a click there.
  - A counted click is provable only in the integration project, where a test makes a non-demo feed.
  - `admin_sessions.ip_address` and `user_agent` are always null (hook plus check constraint); Better Auth stores `''` and the request UA by default.
  The selected car is request-only: the `x-car-slug` and `x-car-path` request headers, never a cookie, a response header, storage or a log line; a failed vehicle read logs only `car: vehicles failed (<code>)`.
  Never log a search term, query string or URL; a Drizzle query error message embeds its bound params, so a loader that takes user text catches, logs `errorCode(error.cause)` only and rethrows a fixed Error with no cause.
  A read that takes a car or a slug and throws keeps the driver error out of the thrown value: `FitStateError` carries only `errorCode(driver)` in `code`, and its catcher logs `errorCode(error)` (the code is already on the thrown value, which has no cause to read).
  **A supplementary read degrades, it does not fail the page** (S5.9, `product-fit.ts`): a read that adds to a page that already has its own data (the product page's fit banner and vehicle list) is caught where it is composed, logs one fixed `<module>: <read> failed (<code>)` line naming no car, id, slug or product, and returns a marker (`'unchecked'`, `null`) the page renders as a notice or an omission. Two such reads fail independently. A listing's read still fails the page (S5.8).
  Admin form actions log only `admin-sources: refused (ORIGIN)` or `admin-sources: failed (<code>)`, the code read from `error.cause` then `error`; never an error message (a `DrizzleQueryError` message carries the bound params, i.e. the feed URL). A catalogue-file name is never logged or returned in a refusal: a writer returns the fixed code only, and the read returns the name only through displayableFileName. Redirects sit after the `try`.
  A database restrict that backs a pre-check is caught by code and constraint name via `isViolation` (sources.ts) on `error.cause` first, and answered as the pre-check's refusal (S3.9 `isClickRestrict`).
  Admin category actions log only `admin-categories: refused (ORIGIN)` or `admin-categories: failed (<code>)`; the code comes from `driverErrorCode` in `error-code.ts` (the `error.cause` code, else the error's own); never a feed category, id or message.
  Admin tree actions log only `admin-category-tree: refused (ORIGIN)` or `admin-category-tree: failed (<code>)`; the read logs the same failed line and throws a fixed Error.
  Admin product actions log only `admin-products: refused (ORIGIN)` or `admin-products: failed (<code>)`, the code from `driverErrorCode`; the admin reads log `admin-products: failed (<code>)` once and throw a fixed Error with no cause, because the bound search term is in Drizzle's message.
  Log ids, not emails. Read secrets from the environment, and add each new
  variable to `.env.example`: secrets blank and generated by
  `npm run env:init`, non-secret settings with their local default. Never read
  `process.env` at module load; read it in a function.
  `compose.yaml` forwards optional or legal-identity values as `${NAME:-}` and never `:?`, so `migrate`, `import-feeds` and the e2e setup keep working with them blank.
- **Import side effects.** Importing a `src/db` or `src/config` module must not
  open a connection or throw; `next build` runs with no database.
- **Imports are isolated.** One failing feed records its error in its import
  report and never stops the other feeds.
- **Migrations.** Every schema change is a migration, never a hand edit to
  the database. `npm run db:generate -- --name <name>` writes SQL to
  `src/db/migrations/`; commit it. Once a migration is merged to `main` it is
  never edited. The app container migrates on every `server` start.
  drizzle-kit is pinned `^0.31.11` against drizzle-orm 0.45.4.
  A generated tsvector column depends on SQL objects (extension, text-search configurations, functions): prepend them by hand to the generated SQL, each ending `--> statement-breakpoint`; drizzle-kit writes only the column and indexes.
  A new enum value cannot be compared in the transaction that adds it: a CHECK in the same migration casts the column, `source_type::text <> 'x'` (S3.7, migration 0008).
- **Feed URLs and lint.** A feed URL may hold an API key: never print or log
  one; CLI mains print only an error code. ESLint `no-restricted-imports`
  overrides do not merge: an override must repeat the scraping-library
  patterns.

## Definition of done for this lane

- [ ] Every guardrail above checked against your diff, with any tension named
      in `risks`
- [ ] The tests your change affects run (`npm run db:up`, then `npx vitest related <changed or added files> --run`), then `npm run check` once and passing before you report (0006 rule 8); the full browser suite runs on the pull request (0006 amendment 2026-12-03)
- [ ] Contract notes emitted for every field the frontend will consume
- [ ] A deleted route can leave stale types: Next's dev server writes `.next/dev/types/**` and `tsconfig.json` includes it, so `npm run check` typecheck fails until `.next/dev` is regenerated or removed
- [ ] A change to feeds or the importer is verified with a real import on a scratch database, not the dev volume (create db, set `DATABASE_URL`, migrate, seed, import, drop)
- [ ] Compose logs checked for no feed URL, database URL or `.example` host
      (Next's own `http://localhost:3000` and `http://0.0.0.0:3000` start-up
      lines are expected)
- [ ] Any convention you established (path, command, pattern) written as a
      `pack_corrections` entry for this file
