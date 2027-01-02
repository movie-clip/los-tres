# Capability pack: architecture — project `los-tres`

For the `tech-lead` lane, both modes.

You are the only agent that reads both sides of the frontend/backend boundary,
so contract alignment is your unique responsibility. Read
`capabilities/backend.md` and `capabilities/frontend.md` as well — you are
reviewing against them.

---

## Index

Read this block first. You are not expected to read this file end to end — read
what your order touches. Reading one extra section is cheap; acting on a
convention you never read is not.

**Always read:** **Escalate rather than decide** · **The seams the product forces**

| Section | Read it when |
|---|---|
| Proposing a stack | your mode is DESIGN and a choice no recorded decision covers needs an option proposed |
| Design pass: what to settle before the engineers start | your mode is DESIGN and the stack is recorded |
| Integration review: the checks only you can make | your mode is INTEGRATION |
| Severity calls | your mode is INTEGRATION and you are writing a change request |

---

## The seams the product forces

Whatever the stack, these boundaries exist. Every design pass names where each
one lives in code:

- **Public visibility** (`src/server/visibility.ts`; product read in
  `src/server/catalogue/product-page.ts`, category listing in `category-page.ts`, home tree in `category-tree.ts` (the home's `getHomeCatalogue()` reads that tree only since S19.3, no shop count), whose `getPublicSubcategories` (root category page) is a projection of `getPublicCategoryTree` and the root page's only children read; `browse-tree.ts` `getBrowsePanel()` reads only `getPublicCategoryTree()`, never throws, logs `browse: tree failed (<code>)`, null for empty or failed, and `browse-panel.ts` is its pure cap (3 groups, 8 chips, S20.8); all call `visibleProductWhere()`). One shared query scope decides what is public: an
  offer from an approved feed of an approved shop that is not hidden, not in the matching queue and not removed by import (`offers.is_removed`, S3.3), and a product that is not
  hidden and not in the matching queue. Every public read (catalogue, search,
  product page, sitemap, `/go/<offer>`) goes through it (guardrail 1). Marked rows (S12.2) are excluded only inside `visibleOfferWhere`/`visibleProductWhere` via `collectedRowsShown()`; `indexableProductWhere` (`demo.ts`) excludes demo and collected alike, flag-independent. The not-public reason (US-2.5) is computed only in `visibility.ts`, from `offerRules`/`productRules`, the tables `visibleOfferWhere`/`visibleProductWhere` AND; admin files only select it. The same holds for counts (S2.6): `currentOfferWhere` (not removed) and `offerOnSiteWhere` (listed on the public product page) are exported from `visibility.ts`, and `src/server/admin/sources.ts` reads the `/admin/tiendas` counts through them, so the removed flag stays named only in the visibility module, schema, seed and importer. `src/server/admin/products.ts` is a second reader of `offerOnSiteWhere()` (its offer `publicNow`; the product one stays `visibleProductWhere()`) and no longer names `visibleOfferWhere()`: the S2.4 AC 10 and US-2.5 reason pins in `tests/unit/seams.test.ts` require `offerOnSiteWhere()` there, and the AC 10 pin forbids `visibleOfferWhere()`. The category attribute filter (`src/server/catalogue/category-filters.ts`, S15.5) narrows inside `visibleProductWhere()` and is, with `product-page.ts`, the only reader of `products.attr_*`. The S17.2 result-row seams: `category-filters.ts` exports `oilRowColumns` (`viscosity`, `volumeMl`, `acea`, the aliases of `attrViscosity`, `attrVolumeMl`, `attrAcea`, spread into the card select of `category-page.ts` and `search-page.ts`) and `perLitreOrder(lowestPrice)` (the per-litre ORDER BY: rows with no volume last, then `div(price * PER_LITRE_ORDER_SCALE, attr_volume_ml)`, then price for the no-volume rows); `catalogue/oil-row.ts` is pure (no `server-only`, no database) and holds `OilRow` (`viscosity`, `volumeMl`, `acea`, `pricePerLitreCents`, all nullable) and `toOilRow(filterSet, lowestPriceCents, held)`, null exactly off the engine-oil filter set (S18.4); the S19.7 compare seams: `category-filters.ts` also exports `compareOilColumns` (`oilType`, `approvals`), spread only by `category-page.ts` (search and similar keep `oilRowColumns` alone), `oil-row.ts` adds `OilDetail` and `toOilDetail(filterSet, held)` (null off engine oil), `listing-offers.ts` adds `lowestPublicOffer(rows, chosen)`, and `category-page.ts` returns `products` as `CategoryPageCard[]`, each a card plus `compare` (`lowestOffer` {offerId, shopName} over all public offers whatever the shop filter, `oilDetail` or null); `pricePerLitreCents(priceCents, volumeMl)` in `src/server/money.ts` is the only per-litre figure (BigInt, half up, `RangeError` on bad input; a display figure, never stored or summed). The S17.3 product-page seams: `catalogue/shop-count.ts` exports `distinctShopCountSql()` (the one `count(distinct shops.id)` text, used by the search and similar readers; `countPublicShops()` was removed in #601) and the pure `shopSpread(rows)`, which gives `PublicProductPage.shopCount` and `savingCents` (null iff one shop, 0 when equal) from the product read's own offer rows, in integer arithmetic, with no new query; `catalogue/similar-products.ts` `getSimilarProducts(productSlug)` is a supplementary public reader (at most 2 statements and 4 rows, same category, never the product itself, under `visibleProductWhere()` and `visibleOfferWhere()` only, no car, never throws), called by the page beside `getProductFit` and never from `generateMetadata`; the JSON-LD is built from the product read only.
- **Text offer and fit scope** (`src/server/catalogue/product-text.ts`, `fit-listing.ts`): the public text of a product comes from its lowest-id offer passing `textSourceOfferWhere()`. `joinTextOffer` is the point-read form (product page, similar); `joinTextOfferSet` is the listing form, one uncorrelated DISTINCT ON set per statement (category and search cards). A listing statement that references `fit` more than once joins `fencedFitScope` (exported by `fit-listing.ts`, DISTINCT ON (id); `search-page.ts` uses it, `category-page.ts` still holds a private copy) rather than the plain `fitScope`, so the planner does not copy the fit CASE into every reference. `search-counts.ts` does not join `fencedFitScope`: its statements start from `matchedSets` (`hit`, then `m`, both materialised), which also evaluates the fit once per product; only the with-car cards of `search-page.ts` still join it (D-43).
- **Home live panel** (S19.4): one public JSON route, `src/app/(public)/api/buscar/route.ts`, reading only `q` (no header, cookie or car, decision 0016), answering `no-store` and `X-Robots-Tag: noindex, nofollow` on every response and logging nothing itself; it covers the `/api/` line of `robots.txt` and is classified public by the route test. Its reads: `getSearchPanelProducts(term)` in `search-page.ts` (the first five products of `/buscar`'s first page, sharing `termMatch` and the no-car card statement) and `getSearchPanel(term)` in `search-panel.ts` (the category rows and the answer builder), both under `visibleProductWhere()` and `visibleOfferWhere()`; `lowestPriceShopNameSql()` in `shop-count.ts` names the best shop (tie: shop name, then offer id, the product page's order). The client is `HeroSearchField` with its rules in `src/components/live-search.ts` and `search-panel-keys.ts`; `live-search.ts` is the second file allowed to call `fetch(` (guardrail-2 pin in `seams.test.ts`: a closed list of `src/server/importer/source.ts` and `live-search.ts`, and no `://` in the panel's request file), sends `q` only with credentials omitted and no referrer, and imports the pure `parseSearchTerm` and `withCar` from `src/server` (owner ruling D-4 of the S19.4 run). Nothing in the panel files stores, logs or sets a cookie (`seams.test.ts` pins).
- **Local flag** (`src/config/local-flag.ts`): the only reader of `LOCAL_COLLECTED_DATA`; refusal at `docker-entrypoint.sh` `server` (`start-check.js`) and `src/instrumentation.ts` `register()`, exit 78 (S12.2).
- **Feed ingestion** (`src/server/importer/`, `source.ts` the only fetch and the only reader of `catalogue-files/` (S3.7) and `collected-files/` (S12.2), both through `readCatalogueFile`). One importer, `import-feeds`, is the only writer of
  products and offers from outside data. It reads only feeds registered in the
  database and has no code path that fetches a shop's web pages (guardrail 2).
- **Matching** (`src/server/matching.ts`). One matching module implements `docs/decisions/0008`. The importer is its only caller; there is no merge or split in the MVP (mvp.md § Matching). `selectByEan` is step 1's lookup and is shared with the importer's EAN-fill holder check (S7.6), so the holder's visibility is the matcher's own scope; the fill rule is decided in `importer/ean-fill.ts` (`decideEanFill`) and written only by `fillEmptyEan` in `importer/index.ts`.
- **Role check.** Every server entry point declares whether it is public or
  admin, and admin entry points check the session on the server (guardrail 3). Role check (`src/server/auth/guard.ts`): `requireAdminPage`, `requireAdminAction`, `checkAdminSession`; the only reader of the session cookie.
- **Second factor** (S2.2): `src/server/auth/second-factor.ts` is the only writer of `admin_second_factors` and the only code in `src` that inserts `admin_sessions`; `totp.ts` is the pure code check; `sign-in.ts` runs one hash and three statements on every attempt, whatever the outcome. The framework's password sign-in is switched off (`seams.test.ts`).
- **Money** (`src/server/money.ts`). One money helper, in integer cents, which
  every price goes through (guardrail 4).
- **Click log.** Its row shape has no field for IP, user agent, cookie or referer (guardrail 5). Files and roles:
  - `src/server/clicks/record.ts`: the only writer.
  - `src/server/clicks/counting.ts`: the only reader of the user agent.
  - `src/server/clicks/offer-target.ts`: the only reader of `offers.url`.
  - `src/server/clicks/handle-go.ts`: the handler.
  - `src/app/(public)/go/[offer]/route.ts`: the route.
- **Admin source writes** (`src/server/admin/sources.ts`): the only writer of networks, shops and feeds outside the seed (insert and update; it alone deletes, and only one feed with its offers, mappings and fitments by `deleteFeed` under the S3.9 rule; no file deletes a shop or a network), approval flags included; the actions in `src/app/admin/(shell)/tiendas/actions.ts` call it and never name the flags; `seams.test.ts` enforces it (guardrail 1).
- **Admin category mapping** (`src/server/admin/category-mappings.ts`; its targets and the writer's server check are the categories of the tree, never a group, S18.1): the only admin writer that inserts `feed_category_mappings` (`sources.ts` `deleteFeed` also deletes a deleted feed's mappings, S3.9) and the only file besides the importer and the seed that updates products, and then only `products.category_id`; `seams.test.ts` enforces it (guardrail 1).
- **Admin category tree** (`src/server/admin/category-tree.ts`, S18.1, decision 0019): the tree read (`readCategoryTreeForAdmin`) and the writers of the seven admin operations (create group, create category, rename, reorder, move, remove, and set the filter set, S18.4), the only code that writes `categories` besides `ensureStartingCategoryTree` in `src/db/category-tree.ts`; every write takes the table lock the start step takes. `category-tree-rules.ts` is its pure rules (name, `CATEGORY_NAME_MAX`, and the re-export of `FILTER_SETS`/`isFilterSet`/`FilterSet` from `src/db/filter-sets.ts`); the actions in `src/app/admin/(shell)/arbol/actions.ts` check the role, then the origin, then call the writer (guardrail 3). An import and the seed never create a category; the create-and-map save creates one only through `createCategoryInTransaction` in `category-tree.ts`, inside its own transaction (S18.2).
- **Filter set** (S18.4): one list in `src/db/filter-sets.ts` (no import, three exports); one reading in `hasEngineOilFilters`; readers take it from the `categories` row or join; the `seams.test.ts` guard keeps the engine-oil address out of src code, except the one data file of the oil-change block (next bullet).
- **Oil-change block** (S19.8, decision 0019 note of 2026-12-12): the constant `src/server/catalogue/oil-change-parts.ts` (data only: `OIL_CHANGE_PARTS`, the five starting addresses with a part key each, and the S18.4 guard's fourth place, in `PLACES` of `seams.test.ts`), the pure `oil-change-block.ts` (the contract types and `toOilChangeBlock`, which adds the five prices as integer cents and counts distinct shops by shop id) and the reader `oil-change.ts` (`getOilChange(vehicleId, tree)`: one statement over `fencedFitScope` with fit `'fits'`, under `visibleProductWhere()` and `visibleOfferWhere()`; never throws, returns null for no block, logs only `oil-change: failed (<code>)`). The home page calls it only with a tree and a recognised address car. The only client piece is `HomeOilChangeReveal`.
- **Shop strip read** (`src/server/catalogue/category-shops.ts`, S19.12): `category-shops.ts` is the only reader of offers by shop for the category page, under the visibility builders; no shop id leaves it or `category-page.ts` (the page, its links and its markup know only slug and name); `shop-strip.ts` is its pure list and order.
- **Price range** (S17.7): `price-range.ts` is the pure parser, `category-price.ts` the only SQL that compares a price with the range, `listing-state.ts` `decideListing` the one rule of a category listing's state; links take the loader's `priceRange`, never the typed text.
- **Categories writer guard** (`tests/unit/seams.test.ts`, S18.1): a closed, named list of the source files that insert, update or delete a `categories` row (the admin tree writer and the start step), covering query-builder and raw-SQL forms and failing if either is gone; the start step may only insert. A new writer of `categories` changes that list in the same story, never loosens it.
- **Feed URL masking** (`src/server/admin/feed-host.ts` `feedHost`): the only function that turns a stored feed URL into display text, the host or null, and the only path from `feeds.url` to admin text; `sources.ts` is the only other admin file that names the URL (guardrails 3 and 5; `seams.test.ts` enforces it).
- **Owner identity** (`src/config/owner.ts`). The only reader of `OWNER_*` and `CONTACT_EMAIL`; only the `aviso-legal` and `privacidad` `page.tsx` call it.
- **Selected car** (`src/server/car/context.ts` `getCarContext()`): the only reader of the `x-car-slug` and `x-car-path` request headers, which only `src/proxy.ts` sets; no page reads `searchParams.coche`. The home headline's car text is `selectedModelLabel(options, car)` in `src/server/car/picker.ts` (pure, S19.3), read from the picker options the page already holds; `SelectedVehicle` also carries `model`, `generation` and `powerCv`, filled by `getCarContext` from the one `readActiveVehicles` row (S19.5); the category h1 and fit line read them.
- **A page's own address** (`src/server/catalogue/own-path.ts`, pure): the one builder of the address the car links' `volver=` and remove link carry (#517): the parameters the page read, with the values it accepted, never `car.path`; `carLinks(car, ownPath)` takes it as a required argument. `src/server/catalogue/page-loads.ts` holds the one `cache()` of each listing reader (`loadCategoryPage`, `loadSearchPage`), shared by the page, its metadata and the chrome's `getOwnPath()`, so the header adds no database read.
- **Demo flag.** `demoOnly` is computed only in `src/server/catalogue` from `feeds.is_demo`, inside the `visibleOfferWhere()` query; no file under `src/app` or `src/components` names `isDemo` (`seams.test.ts` enforces).

## Proposing a stack

You propose and the owner decides (`project.md` § "Building before the stack
exists"). A proposal that reads as a decision is a defect.

- Compare **at most three** options, scored against the five guardrails and the
  seams above. Do not use popularity as a criterion.
- Name, for each option, the hosting region that suits Spanish personal data
  (guardrail 5). If you do not know a provider's current terms, say so in
  `risks` instead of asserting them.
- Give your recommendation and the one reason it wins.
- Name what the first build slice must create: layout, lint command, test
  command, and the migration tool. That list becomes the `pack_corrections`
  for `backend.md`, `frontend.md` and `testing.md` once the owner approves.

## Design pass: what to settle before the engineers start

**The contract, field by field.** Name, type and nullability for each field. A
money field is integer cents with `_cents` in its name. Feed approval and
hidden flags are explicit fields, never inferred. Left unstated, the two lanes
will answer differently and both will look right in isolation.

**Where each seam lives.** Name the file or module for each seam this slice
touches. If the slice would create a second public-visibility filter, a second
writer of products or offers, a second matcher or a second money helper, stop
it in the plan.

**How server-side CLIs run in the image.** Settle it (compiled, relative
imports, `--conditions=react-server`) before any lane writes an entry point.

**Demo data and literal counts.** When a plan changes demo data, search `tests/e2e` for literal counts and for SQL that looks for a demo state (an empty category), and name each spec that breaks in the lane's boundary.

**The lane split and order.** The order is backend contract first, then
frontend, each writing the tests of its test targets; the test lane is named only
for tests-only work. Name which lane owns what.

## Integration review: the checks only you can make

1. **The check ran and exited 0.** You ran `npm run check` once (`CLAUDE.md` § Commands; 0006 rule 8, amendment 2026-12-04), and integration cannot pass unless it exits 0. The full browser suite is not yours to run: it is the `e2e` job of the pull request's `gate` check (0006 amendment 2026-12-03). Run `npm run test:e2e` or `npm run gate` only to reproduce a red check the orchestrator sends you. If § Commands lists no check, the result is `BLOCKING`: "no mechanical gate exists".
2. **Field-by-field contract alignment** between server and client types.
3. **Guardrails, by seam.** Check that a public read cannot return an offer
   from an unapproved feed or a hidden item, and that nothing fetches a shop's
   web pages. Check that an anonymous request cannot reach an admin route, and
   that no float touches money. Check that the click log and the logs contain
   no PII.
4. **No second copy** of the visibility scope, the importer write path, the
   matcher, the money helper or the role check.
5. **Tests test the contract**, not the implementation.
6. **Every exported server function of an admin page or layout** (`default`, `generateMetadata`, `generateViewport`) runs the role check first; the AC 22 enumerator calls each.
7. **Time in tests** (decision 0006, amendment 2026-11-23). Rules 3 and 4 and
   the clock forms the lint cannot see are checked by hand, in `tests/unit`,
   `tests/integration` and `tests/support`:
   - No fixed sleep or short deadline decides a result: a `setTimeout` wait, a
     poll with a deadline, or `vi.waitFor` left at its 1000 ms default.
   - A timeout is a hang guard: read the `testTimeout` lines (a file-level
     `vi.setConfig` counts) and check a new or slow test sets one at least ten
     times its duration, not the 5 s default.
   - Clock reads the lint misses: aliased or computed access (`Date['now']`,
     `const { now } = Date`), `globalThis.performance.now()`, `Date()` without
     `new`, `vi.getRealSystemTime()`, SQL `now()` compared in an assert.
   - A change to a query the timing tests measure ran `npm run test:timing`
     and records the table in its report.
8. **Budgets and counts** (0006 rules 13 to 15). Wrap the one `npm run check` of item 1 in `time` and report that wall time (Vitest's own `Duration` line is not it); the integration time is not measured, and you run no `npm run test:unit` or `npm run test:integration` after the check, since its output carries the counts (0006 rule 15). The e2e and full-gate times are not measured in every run (0006 amendment 2026-12-03); their budgets (e2e 90 s, gate 4 min) stand, and they are measured only when an order asks. Write a `## Budgets and counts` section: the `check` duration beside its budget (90 s), the CPU count and `INTEGRATION_WORKERS`; start `verification.detail` with the wall time. Over a budget is one line in that section for the close-out report and the pull request body, never a finding (rule 14). Give runner totals at HEAD (the `Test Files` and `Tests` lines of the one Vitest summary that the one `npm run check` printed, all projects combined, and the `Total` line of `npx playwright test --list`) and the tests added and removed per level from declarations `^[+-]\s*(it|test)(\.\w+)*\(` in `git diff main...HEAD -U0`, saying that it undercounts parametrised tests; an inverted case shows as one removed and one added declaration, so count it as changed, not removed. Judge each new test against rules 9 to 11: it proves a test target (PROTOCOL.md § 2), at the lowest level that observes it, once, with no presentation assertion in an e2e. The timing table of `category-fit-cost` read NOT MET on main's cinco-mil case at S5.8; the S19.5 run read every row met (11-integration § Budgets and counts), so read the table before assuming a miss, judge only rows a branch's query changes, and say so. A client import placed in a shared server component (`ListingCard`) ships in every route that renders it, and a seams pin on a page's own text does not see it: when a shared card gains a client child, read the route's client chunks (07-test's method) and check the card takes the client piece as a slot filled by the page that wants it.
9. **CSS Modules under Turbopack do not compose transitively.** A class that composes a local class gets only that class, not what it composes; a rule that needs both names both (`composes: home from ...` and `composes: removeAll`). Confirm on the built output (`npm run build`): the emitted class string lists each name.
10. **No browser spec still reads a value the build changed.** The `e2e` job is not yours to run (item 1), so a spec pinned to an old value passes here and turns the pull request's `gate` check red: the admin nav pin (#542), 'Ir a la tienda de' and the old breadcrumb in three specs (#587), demo counts in two (#582). From `git diff main...HEAD`, list each link name or href, visible string and demo count the build changed or removed, and search `tests/e2e` for the old value. Also list each control the build added or newly shows: `getByRole` matches a name as a substring, so a new name that contains an old one breaks a locator without `exact` (S20.3: 'Buscar un producto' and 'Buscar'). A spec that still asserts the old value on a surface the build changed is a `BLOCKING` change request to the lane that changed the value; the same text still shown on a surface the build did not touch is not a finding. Write the values you searched and the specs you found, or that there were none, in your report.

## Severity calls

`BLOCKING`: guardrail violation; contract mismatch across lanes; no gate
command; a second public-visibility filter or a second writer of products,
offers or clicks; a type error.

A step over a budget (0006 rule 14) is never `BLOCKING` or `SHOULD_FIX`: it is one line in `## Budgets and counts`.

`SHOULD_FIX`: naming inconsistent with neighbours; thin but not wrong tests; a
missed reuse that does not duplicate logic.

Not a change request: style preference, or anything the order excluded. Note
those in `risks`.

## Escalate rather than decide

- **Any stack, provider or hosting choice** goes to the owner as a proposal,
  even when one option is obviously best.
- **The brief is wrong** (right engineering, wrong scope) → producer finding in
  `risks`.
- **A guardrail change is warranted** → the owner's call. Surface it, name the
  cost, and stop.
