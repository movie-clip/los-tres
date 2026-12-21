# Capability pack: ux — project `los-tres`

For the `designer` lane, in both modes: UX (the spec, before the tech lead's
design pass) and UX-REVIEW (the gate, on the running app). It covers the public
catalogue and the admin area.

The design system is `docs/design/system.md`, approved in the S5.1 and S5.2
runs; its tokens live in `src/app/globals.css`. A UX order that applies it
marks `direction: unchanged`; one that changes it marks `direction: changed`
and writes the whole system in its `Design system` section.

---

## Index

Read this block first. You are not expected to read this file end to end — read
what your order touches. Reading one extra section is cheap; acting on a
convention you never read is not.

**Always read:** **Who the screens are for** · **Where the design lives** · **Guardrails, in design terms** · **Definition of done for this lane**

| Section | Read it when |
|---|---|
| The design skill | your order is a UX order |
| Running the app and taking screenshots | you need to see a screen: UX mode for the existing screens, UX-REVIEW always |
| Producing the states | your order is a UX-REVIEW order |
| Spanish market conventions | your spec or review covers copy, prices or dates |

---

## Who the screens are for

Consumers and talleres (workshops) across Spain who already know what they want
to buy: a part number, an EAN, a filter, a drill. They came to find the cheapest
shop that sells it and leave through a shop link. Every public screen is judged
by how fast a visitor gets from arrival to that click, and by whether they trust
the price they see. `docs/product/mvp.md` is the scope; read it before a UX order.

The admin screens are for the owner and two friends: approving feeds, mapping
categories, working the matching queue. Dense and fast beats pretty there.

**Admin review scope (owner ruling, D-1).** Do not review admin screens at phone
widths (390, 360, 195) and raise no visual-only finding on them: spacing,
alignment, looks and taste are out. Review them at desktop width for function,
the guardrails and copy correctness, and the other checks of this pack still
apply. Public screens keep their full bar: phone and desktop, every state.
Admin always renders the dark set (owner ruling #397 D-15), with no switch; review it in dark only.

## Where the design lives

| Path | What lives there | Owner |
|---|---|---|
| `docs/design/system.md` | the design system: principles, tokens (colour, type, spacing), components and their states, copy voice | `docs-engineer` at close-out, copied from your approved `Design system` section |
| `src/app/globals.css` | the tokens as CSS custom properties, and the reset | `engineer` (frontend), built to `system.md` |
| `src/components/*.module.css` | component styles | `engineer` (frontend) |
| `messages/es-ES.json` | every user-facing string | `engineer` (frontend), from your spec's copy |

You edit no repo file. Read `docs/design/system.md` first on every order; when
it does not exist yet, the system is whatever `globals.css` holds. When the doc
and `globals.css` disagree, report the drift in `risks`; do not fix either.

## The design skill

Call `frontend-design:frontend-design` (Anthropic's official skill) at the start
of a UX order. Use its two passes: a compact token-and-wireframe plan, then a
review of that plan against generic defaults before you write the spec.

Two adaptations for this site:

- **Trust and speed come before distinctiveness.** Spend the skill's "one bold
  element" on the brand and the header, never on the offer list. The offer list
  is read by scanning: shop, price, button, in the same place on every row.
- **The brief wins.** Where the skill and this pack or `mvp.md` disagree, the
  pack and `mvp.md` win.

If the skill is not available in your session, say so in `risks` and work from
this pack. If the session lists no such skill, work from this pack and say so in `skill_calls`.

Do not call any `mattpocock-skills:*` skill from this lane. `prototype` writes
throwaway app code and needs a human flipping variants in the browser, which
makes it a human session tool and not a dispatched lane. `grilling` needs a
human, and `research` needs the `Agent` tool.

## Running the app and taking screenshots

The Compose stack serves the app on `http://127.0.0.1:<APP_PORT>`. `APP_PORT`
is in the repo's `.env`: read `APP_PORT` from the repo's `.env` (3010 when unset), because a checkout that sets it serves elsewhere. Check it before
starting anything: `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:<APP_PORT>/api/health`.
If it is not 200, run `npm run stack:up` and then
`docker compose run --rm app import-feeds` for the demo data. Leave the stack
running when you finish.

When the 3010 image is stale, build on the host: `node --env-file` fails inside `next build`, so export `.env` with `set -a` (quote `SITE_NAME`), run `npx next build`, then `npx next start -p <port> -H 127.0.0.1` with `SITE_URL` set to that origin. For a scratch database, export `DATABASE_URL` and `SITE_URL` in the shell and run `npx next build` then `npx next start -p <port> -H 127.0.0.1`; shell values win over `.env` for Next and for `node --env-file`. Make the scratch URL by replacing only the database name (`sed` on `/lostres$`), never the user: a wrong user prints "migrate: failed (error)", then "up to date" once fixed. A 100-character search term cannot be made from repeated words (15 repeated words return no result): use a scratch database with a 100-character one-word title token and search it.

A worktree with its own `.env` (its own `APP_PORT` and `DB_HOST_PORT`) has no app up: do not assume the stack on another checkout's port serves this branch. Export that `.env` with `set -a`, build with `npx next build`, start with `npx next start -p <APP_PORT> -H 127.0.0.1`, and when the review ends stop the process by its PID with `taskkill /T` (on Windows a plain kill leaves the child node process running).

A baseline of main for a pixel diff: `git archive <main-sha> | tar -x` into a scratch dir outside the repo; copy `.env` with `SITE_NAME` quoted; a `node_modules` junction fails under Turbopack ("Could not find the Next.js package"), so run `npx next build --webpack`, then `next start -p <port> -H 127.0.0.1` on the same database; the branch build can stay on `next build`, and both are served by `next start` with `DATABASE_URL` exported after sourcing `.env` (only the database name replaced); stop both by PID with `taskkill //PID <pid> //T //F`; `rmdir` the junction before `rm -rf` of the extract. A Docker variant works too: `git archive origin/main` into a scratch dir, `docker build`, `docker run --network <project>_default` with `DATABASE_URL` pointing at `db:5432` and `SITE_NAME` read by `grep` from `.env` (sourcing `.env` leaves it empty); remove the container and the image after.

Take screenshots from the repo root with Playwright's CLI, which the repo
already installs:

```bash
npx playwright screenshot --viewport-size=390,844 --full-page --lang=es-ES <url> <run_dir>/screens/<nn>-<screen>-phone.png
npx playwright screenshot --viewport-size=1280,800 --full-page --lang=es-ES <url> <run_dir>/screens/<nn>-<screen>-desktop.png
```

Dark scheme: add `--color-scheme=dark` to `npx playwright screenshot`, or `colorScheme: 'dark'` in a script context. A stored choice: `context.addInitScript(() => localStorage.setItem('tema','oscuro'))`; `claro` the same.

To see the configured legal pages export fake `OWNER_NAME`, `OWNER_NIF`, `OWNER_ADDRESS`, `CONTACT_EMAIL` (and `OWNER_REGISTRY`, empty or set) in the shell, run `docker compose up -d app`, then unset and run it again; the host `.env` `OWNER_*` are blank so `/aviso-legal` and `/privacidad` return 500 until then.

Cards per viewport height is viewport height x n / (sum of card heights + 14 x (n - 1)); it reproduces the L0 floors 2.64, 2.67, 2.82, 3.33, 3.35 and 3.56 exactly. On main at cf6eb0c (before S20.14) the first-card tops are 633.6, 633.6 and 517.6 px at 390 (oil, oil filters, search) and 590.1, 590.1 and 512.2 px at 1280; the 635.0 and 519.0 that a parent commit built with `next build --webpack` gave are not main's figures.

`elementFromPoint` returns null for points outside the viewport; scroll each line into view before a hit test.

In Git Bash a URL path argument that starts with `/` given to a node script is rewritten to a Windows path (`C:/Program Files/Git/...`): pass it without the leading slash and add the slash in the script.

A main baseline built with `next build --webpack` has class names like `ListingCard_card__hash`, so mock scripts that build `.${P}_shops` from `className.split('_')[0]` find nothing: use `[class*=...]`, or build main without the junction.

Phone (390 wide) and desktop (1280 wide) are the two main viewports; also check 360x740 and 195x422 (a phone at 200% zoom) for reflow. Open every
image with `Read` before you judge it. A finding names its screenshot file.

The category filter column is sticky with its own scroll (`max-height: 100dvh - 2rem`), so a full-page capture cuts it where the viewport ends; the Tienda group is last since D-8 (#601), so on a seven-shop list the four product groups sit in the first 800 px and the shop chips are what the cut hides (S19.12).

A full-page screenshot with script on a phone-width best-line product is about 100 px longer than the no-script one: the bar spacer (6.25rem) sits below the footer as bare canvas; it is covered by the bar whenever the bar is shown at the page end.

To open the nested approvals control click its summary (`[data-testid=product-attributes-more] > summary`), not the details element: the details box is wider than its summary and a centre click misses it.

The CLI cannot press Tab, so keyboard focus is not visible in a screenshot. A short node script using the repo's `playwright` package can: run it with `createRequire` from the repo `package.json`, press Tab and screenshot; then focus is a screenshot check, not a consistency check. Without that script, check both halves as consistency checks, labelled so:

- **Visibility:** the `:focus-visible` styles in the CSS.
- **Order:** fetch the page (`curl -s <url>`), list the focusable elements
  (`a[href]`, `button`, `input`, `select`, `textarea`, `[tabindex]` not `-1`)
  in document order, and compare that order with the reading order in the
  screenshots. A positive `tabindex` is a finding.

Tab onto a partly visible card in a sideways scroller does not scroll it into view in Chromium: take a viewport shot after Tab, not a clipped full-page shot, and read the link's rect against the scroller's. The oil-change block (S19.8) is the one scroller that fixes it, by script and for keyboard focus only (`HomeOilChangeReveal`): a Tab onto a partly visible card scrolls it clear of the row edge. The probe ring is the link's rect grown by its outline width plus offset (5 px), compared with the scroller's rect (at 390: 7 to 383).

An own stack for a review that must not touch the shared one (an own stack with `volumes: !reset []` on the app needs an env file with `SITE_NAME` quoted and a `SITE_URL` on the app port; worked example: `APP_PORT` 3082, `DB_HOST_PORT` 5482): write an env file and an override file with `services: app: volumes: !reset []` in the scratchpad, run `docker compose -p <name> -f compose.yaml -f <override> --env-file <env> up -d --build`, then `docker compose -p <name> run --rm app import-feeds`; remove it with `down -v --rmi local`. An own main baseline: `git archive <sha> | tar -x` into the scratchpad, a compose override with `volumes: !reset []` on the app, project `lt-<run>-main`; the branch the same from `git archive` of its commit; `down -v --rmi local` removes both.

With `javaScriptEnabled: false`, `page.addStyleTag` crashes the target ("Target crashed"): inject CSS with `page.evaluate`, creating a `<style>` element; `page.evaluate` itself works with script off.

## Producing the states

The product and offer ids named in the recipes below hold for a fresh `import-feeds` only. A database imported before UNO-236 keeps the old ones, so `external_id` is the stable key: look the row up by it when the id does not match.

| State | How to bring it up |
|---|---|
| a product with offers | `/producto/demo-filtro-de-aceite-oc-1234` (demo data, two shops) |
| not found | `/producto/no-existe` |
| home, populated | `/` (the home lists only categories that hold products; since S19.8 all five children are populated, the fuel category by the demo product UNO-236; the home with one department card per group is producible on a scratch database, see the S18.3 row) |
| home, several groups (S18.3) | a scratch database on the checkout's own `db` service (`create database <name>`; `DATABASE_URL` with only the name replaced; migrate, seed and import-feeds against it), never the development database. States by SQL: two groups (insert a root category and two children, move products 54, 46, 47 and 33, 34, 45 into them with `update products set category_id`), three (a head-only root with products 35, 36 moved straight to it), four (add a one-category group), one group and no tile (every product to category id 1), empty (`update feeds set is_approved=false`). Reset by restoring `category_id` from a copy table and deleting categories with id above 6, children first. Serve the branch on a spare port from a host build. Clean up: `drop database` (after `pg_terminate_backend` for its connections), stop the server by PID, remove any scratch directory and `node_modules` junction (`rmdir` first). A group with products hidden by an admin is producible with `update products set is_hidden=true` on products of the group (`products.is_hidden` is a column). A four-digit count: clone 1241 products and one offer each into a group (`external_id` `clone-<slug>`, taking product 54's feed and url), then two groups read "1.292 productos en 2 departamentos" and the cards "45 productos" and "1.247 productos"; delete the clones' offers, then the products (slug like `clone-%`), before restoring `category_id` |
| home, S19.3 | `/` (hero on the canvas, subline "51 productos. Te decimos dónde sale más barato.", the one demo group as one department card with five chips, "Ver todo" with its count at the right of "Explora el catálogo"; test ids `home-panel`, `home-subline`, `home-search`, `home-search-input`, `home-search-button`, `home-car-action`, `home-car-select`, `home-car-change`, `home-car-name`, `home-all-link`, `home-catalogue`, `home-department`, `home-department-link`, `home-department-count`, `home-department-chip`, `home-steps`, `home-funding-link`; no `home-figures`, no `home-car-browse`); with a car `/?coche=seat-leon-iii-2012-2020-1-6-tdi-115cv`, and the headline names the model and generation ("tu León III"); with a recognised address car the S19.8 oil-change block shows: all five parts `seat-leon-iii-2012-2020-1-6-tdi-115cv` (62,59 EUR, 4 shops; the sum card with an amount needs a fresh import, UNO-236 present, 51 products: a development database imported before it, 50 products, draws "Sin suma: falta alguna pieza compatible con tu coche" for the León, so make a scratch database (create database, migrate, seed, import-feeds) and serve both builds on it), fuel missing `toyota-corolla-e210-2019-1-8-hybrid-122cv`, none `volkswagen-passat-b8-2014-2-0-tdi-150cv` (no block); the screenshot ids are in `10-ux-review.md` § Screenshots of run `2026-12-11-582-oil-change-kit`; the empty catalogue is producible (see the row below), one shop and one product are not producible on the demo, report not checked; a current-branch review builds `.next` from the branch and runs it (see § Running the app), since a running stack may serve a stale image without `home-department` (a worktree with its own `.env` may have no app up at all, see § Running the app); with a car every y is 48 px lower (the header is 104 px) |
| home, S19.8 scratch states | scratch database, as the S18.3 row; the block's matrix states (the three demo cars above) need none. One shop: insert four copies into feed 1 for products 9, 19, 26 and 35 at the lowest price minus 1 cent, `external_id` `ux-one-<product>` (the line reads "en 1 tienda"). Long content: update `offers.title` for every offer of product 9 (the card takes another offer's title than the cheapest) and `shops.name` for shop 4; four-figure prices: `price_cents` times 40. Slot without a link: `update offers set is_hidden=true where external_id='UNO-236'`, which makes the fuel category answer 404 and the empty slot draw no link. No public category: `update feeds set is_approved=false` (no block, generic hero). The reader-failure state and a retired car were not shown on screens (D-38); unit and integration tests cover them |
| `GoLink` surfaces, the arrow (S19.8, D-35) | category card shop button (`aceite-de-motor`, 1280), product shop lines and the phone bar (`demo-aceite-mobil-5w-30-sintetico-4-l` after scrollY 804), the compare view (`filtros-de-aire`, tick two cards, "Comparar"); at 390 the category cards use a chevron row, not a `GoLink` |
| home car action (S20.13) | the car chosen with recent cars is `/?coche=<León>` plus an init script that sets `mi-coche` to `<León>,<Corolla>` only when null; the selected item is `li.pressed` (edge ink, tile ink); the oil block is a sideways scroller below 52rem, so scroll `[class*=_scroller]` to its end to see the sum card, the last card |
| home, form | `/` (the hero box with the placeholder "aceite 5W-30, filtro…", the hint "Por nombre, referencia o EAN" under it, no header box; the label "Buscar un producto" is visually hidden); `/?q=filtro` renders the plain home, no note |
| category root, subcategory links (S4.3) | `/categoria/mantenimiento-del-coche` shows five links (Aceite de motor, Filtros de aceite, Filtros de aire, Filtros de combustible, Filtros de habitáculo; since S19.8 the fuel category holds the demo product UNO-236); the four-link layout of earlier runs is no longer the demo's state |
| category root group heights | measured before S19.8, with four links (the root now has five, not re-measured): 145 px at 390 (label 22.4, tiles 44 then 62.8, gaps 8), 164 at 360, 287 at 195, 74 at 1280; count line at y 690 at 390 with the demo notice |
| search, results | `/buscar?q=filtro` (35 products on two pages since UNO-236, whose title holds the word "Filtro"; counted 2026-12-12: 24 and 11 cards; a development database imported before UNO-236 counts 34 for q=filtro, with 59 products, and a fresh import counts 35) and `/buscar?q=OC1234` (1 product). Since S20.12 CR-1 `/buscar` draws the home's 58 px pill box (label 4 px above it, subtitle block 14 px above the panel); first card top 517.6 at 390 and 512.2 at 1280 with q=filtro, 449.6 for q=OC1234 |
| search, filter-empty (S17.8) | `/buscar?q=filtro&marca=purflux&tienda=tienda-demo-cuatro` (200) |
| search, page 2 with a filter (S17.8) | `/buscar?q=filtro&tienda=tienda-demo-tres&tienda=tienda-demo-cuatro&orden=nombre&pagina=2` (25 products, one card) |
| search, a car with a filter (S17.8) | the Seat Leon (`coche=seat-leon-iii-2012-2020-1-6-tdi-115cv`) with `marca=bosch` and `tienda=tienda-demo-uno`: the line reads 1 compatible, 0 sin datos, 4 no compatibles ocultos |
| search, three pages | `/buscar?q=demo` (51 products, pages of 24, 24, 3; the 50 and 24, 24, 2 of earlier runs were before UNO-236, S19.8) |
| search, no result | `/buscar?q=zzzz` (200, no results) |
| search, empty query | `/buscar`, `/buscar?q=` and `/buscar?q=%20` |
| search, past last | `/buscar?q=demo&pagina=9` (404) |
| search, markup term | `/buscar?q=%3Cb%3Ex%3C%2Fb%3E` |
| category card states (S19.6) | the demo has no 5+ shop, tie, equal-price, long-name or four-digit product: a scratch database (as the S18.3 row) and a SQL helper that copies title, description and feed_category from a product's first offer into new offers on invented shops. Take an element shot by `[data-testid=category-card]` filtered with `has: a[href^="/producto/<slug>"]`; ids `card-more`, `card-foot[data-kind]`, `card-tags`, `card-tag[data-tag]`, `offer-row`, `offer-go`. A product's displayed title comes from its offers' title, not `products.title`: to test a longer title update `offers.title` (updating `products.title` changes nothing on the card) |
| card header, one-shop and many-shop cards (S17.10, S17.11) | the demo has no card of one shop with tags and none of five or more: a scratch database (as the S18.3 row) migrated, seeded and imported, then SQL that adds four invented shops (5 to 8) and clones offers from a cheapest offer onto them, and invented oils with attributes, so page 1 of `/categoria/aceite-de-motor` holds 24 oils, 6/6/6/1/5 cards of 1/2/3/4/5+ shops. The recipe the run used was a set of SQL files kept in the run, which is pruned: write it again from this row. The header of the group and search pages is the count alone; the category page draws the tick after hydration |
| mock figures against built figures | a mock script that edits main's markup (the card mock's `variants.mjs` wraps the count in a header) double-wraps on a branch that already has the header: take mock figures from main plus the mock and built figures from the branch, never both on one server |
| a state with script off | an http Next page opens with `javaScriptEnabled: false`; a screenshot or a measure needs `waitUntil: 'networkidle'` (or `'load'`): at `'domcontentloaded'` the stylesheet may not be applied yet and the page measures as unstyled (h1 30 px at 1280, four breadcrumb rows); `page.evaluate` and `page.keyboard.press` work in it; no static file copy is needed (an earlier note that the http page did not finish in 90 s was not reproduced) |
| product page, description, shop-name and title states (scratch) | a description comes from the offers: `update offers set description = left(repeat('abcdefghi ',13),119)||'x' where product_id=28` is 120 characters, and with 120 in place of 119 it is 121; shop names `update shops set name=...`; titles `update offers set title=...` |
| category compare (S19.7) | a leaf category page with script; test ids `compare-tick` (tick it by its label), `compare-tray`, `compare-slot`, `compare-open`, `compare-view`, `compare-go`, `compare-remove`, `compare-cell` (`data-winner`); picks are in `sessionStorage` under `comparar:<category-slug>` |
| listing note (US-20.14) | `/categoria/mantenimiento-del-coche?coche=<León>&marca=mahle` draws `listing-note` (no product fits the car and another is listed) |
| header box | any public page except `/` and `/buscar`, including `/categoria/no-existe` (404) |
| home live panel (S19.4), states | demo database, by typing into `#search-hero-q` in a Playwright script (the CLI cannot press keys); the panel asks from two characters after 200 ms and matches whole words only |
| panel, both groups | type `aceite`: "Aceite de motor", "Filtros de aceite", then up to 5 oil products |
| panel, categories only | type `mantenimiento`: the group "Mantenimiento del coche", no "Productos" heading |
| panel, products only | type `castrol` (3 rows); `5w-30` gives 5 products; `OC1234` gives one product; `castrol 5w` is a no match (whole-word rule: "5w" is not a viscosity code until the digits follow) |
| panel, no match | type `xyz` |
| panel, failed | `page.route` fulfils the panel's route (`/api/buscar`) with a 500 or aborts it |
| panel, one shop and several shops | `bosch aire` (Bosch AF-2287, "1 tienda · {shop}"); `mahle habitáculo` (four shops) |
| panel, longest title | `triple capa` (the 100-character "DEMO Filtro de habitáculo de carbón activo con triple capa..." product) |
| panel, four-digit counts and prices | not producible on the demo: a scratch database as the S18.3 row, or a mocked answer labelled synthetic |
| panel, reflow and no script | viewport 195 and 225 wide; `javaScriptEnabled: false` (no key cap, no panel markup) |
| panel, empty catalogue | `update feeds set is_approved=false` on a scratch database: no hero box, no key cap, "/" does nothing |
| panel, highlight, Escape, Tab, "/" | a node script with `page.keyboard.press`, screenshotting after each; dark by `--color-scheme=dark` or the `tema=oscuro` init script |
| panel, heights | measured on main 5d1c953 with the minimum height, px at 1280 / 390 (360 equals 390): one category row 92.9 / 133.4, no match 84.9 / 133.4, failed 84.9 / 133.4, `castrol` (3 product rows) 214.9 / 298.8 (317.7 at 360), both groups 490 / 623 and eight rows (`filtro`) 551 / 684 unchanged; the short ones are the minimum height (84.9 from 40rem, 133.4 below it); 989 at 225, 979 at 195 are from before the minimum height (#601) |
| category filters, no popover support (synthetic) | a context route that rewrites `@supports not selector(:popover-open)` to `@supports (display:block)` in every `*.css` response, plus an init script that removes `popover` attributes as nodes are added; the "Filtros" button is then display none and the panel is drawn inline under the toolbar (below 64rem `position: static` in the flow, not over the first card, US-17.9 CR-1); labelled synthetic (#601). At 1280 the dialog stays display none (and absolute) and the column is the card drawn, so the fallback card shows only below 64rem; at 390 the dialog is display block, static, 360 wide |
| home, fifteen groups | scratch database, 14 inserted root categories each with one child, 14 products moved with `update products set category_id`; the home reads "51 productos en 15 departamentos" (50 before UNO-236) and was 3,426 px tall at 390, 1,707 at 1280 before S19.8 (not re-measured); no "Ver todo" link with more than one group (by design, `page.tsx`) (#601) |
| category, six or more shops | scratch database, four invented approved shops with feeds and cloned offers on the oil products; 8 shops gives six Tienda chips and "Más tiendas (2)"; 7 shops gives seven chips with no control (`splitOverflow` draws a lone seventh in the row) (#601) |
| category strip, three-digit count | scratch database, 120 cloned products (slug `clone-fc-N`, category 5, one Tienda Demo Uno offer each, three also with a Dos offer); `/categoria/filtros-de-combustible?tienda=tienda-demo-uno` reads "121 productos" (the 120 clones and UNO-236 since S19.8; "120" before) and the check touches the final "s" at 390 (open item D-11, accepted; revisit when a real shop passes 99 products in one category) |
| D-4, one shop with two offers | scratch SQL: insert a second Tienda Demo Uno offer (`external_id` `UNO-223-b`, 1350 cents) for product 27; the card and the product page show no tag, no band, no phone bar, and the strip reads Uno "Más barata en 3" (the old rule gave 4) |
| home, no category has products | producible on a scratch database: `update feeds set is_approved=false` (S19.3 home: neutral h1, the tagline as subline, the empty card; the header search box shows because the hero form is absent) |
| category, three pages | `/categoria/mantenimiento-del-coche` (the root, 51 products on 3 pages: 24, 24, 3) |
| category, last page | `/categoria/mantenimiento-del-coche?pagina=3` (3 cards) |
| category, one page | `/categoria/aceite-de-motor` (16), `/categoria/filtros-de-aceite` (12), `/categoria/filtros-de-aire` (12), `/categoria/filtros-de-combustible` (1), `/categoria/filtros-de-habitaculo` (10), each one page |
| card with no brand | the first card on `/categoria/aceite-de-motor`; its product is `/producto/demo-aceite-de-motor-5w-30-1-l` |
| card with a 100-character title | the "DEMO Filtro de habitáculo de carbón activo con triple capa..." card on `/categoria/filtros-de-habitaculo` |
| product with no text offer (US-7.7) | on a scratch database run `update offers set description=null, title=null where product_id=1` (a CHECK ties description to title). `/producto/demo-filtro-de-aceite-oc-1234` then answers 404, and the reason `product_no_text` reads on `/admin/productos?q=OC%201234`, on `/admin/productos/1` and on both offer rows. For the supplier swap instead, run `update feeds set is_approved=false where id=1`: the page then reads the title "DEMO Filtro aceite OC1234 (Dos)" (offer 41, external_id DOS-100, Tienda Demo Dos) |
| product with four offers | `/producto/demo-filtro-de-habitaculo-mahle-ca-1118-antipolen` |
| product with one offer | `/producto/demo-filtro-de-aire-bosch-af-2287` |
| product with a long title | `/producto/demo-filtro-de-habitaculo-de-carbon-activo-con-triple-capa-para-varios-modelos-d` (Referencia FH-4000, no EAN) |
| product with EAN only, two offers | `/producto/demo-aceite-shell-10w-40-mineral-5-l` (the "Más barata" tag on the first shop line, S19.13) |
| product, five attributes (S15.3) | `/producto/demo-aceite-shell-10w-40-mineral-5-l` (EAN as a fact of the product card, 10 approvals: 8 shown, "Mostrar 2 más"); also `demo-aceite-castrol-5w-30-sintetico-4-l` (card plus Vehículos compatibles) and `demo-aceite-repsol-5w-30-sintetico-5-l` (Volumen "4,5 L"; a volume is written "4 L", "5 L", with U+00A0 before the capital L) |
| product, four attributes, no approvals fact; no attribute tags (S15.3; the "Características" card is gone since S19.13, the card holds tags and facts) | four attributes, no Homologaciones fact: `/producto/demo-aceite-mobil-5w-30-sintetico-4-l`; no attribute tags or facts: `demo-aceite-castrol-0w-40-sintetico-4-l` (oil) and `demo-filtro-de-aceite-oc-1234` (filter); only 4 of 16 demo oil products hold attributes: 12 of 16 hold none and none holds a partial set, so a partial row and a long-ACEA row exist only in a scratch database. A long-ACEA row (S17.2): on a scratch database `UPDATE products SET attr_acea` to all twelve closed-set tokens (tag 208 px wide, "+9"); after CR-1 the tag wraps inside its column at 225 to 320 px (225: 4 lines, 61 to 80 px tall; 256 to 310: 2 lines, 42 px; row 247 px at 256, 229 px at 290 to 310, 312 to 331 px at 225). A held ACEA list is stored in closed-set order, so a scratch list A3/B4, A5/B5, C3, C2, C4 is stored and shown as A3/B4, A5/B5, C2 (+2), not the order typed |
| root category and tagged oil rows (S17.2) | root category page 1 at the default sort holds no tagged oil row (the oils sit on `?pagina=2`); use `/categoria/mantenimiento-del-coche?pagina=2` for the mixed list with tags |
| a tag, hovered or pressed (S17.2) | a tag cannot be hovered in Playwright, because the row's stretched link intercepts the pointer (that is the design); read the tag's computed style and `elementFromPoint` instead |
| product, approvals above 8, decimal-comma volume (S15.3) | producible on the demo: approvals above 8 on `/producto/demo-aceite-shell-10w-40-mineral-5-l` (10, "Mostrar 2 más"); decimal-comma volume on `/producto/demo-aceite-repsol-5w-30-sintetico-5-l` ("4,5 L"). A dev database imported before 2dfaf31 keeps the old values (2 approvals, "5 L"), because a held attribute is never rewritten: use a fresh database |
| category, empty (404) | a category with no public product has no page (S18.1): since S19.8 the demo has none (the fuel category holds UNO-236), so make one on a scratch database (insert a category with no product) and open its address; it answers the not-found page |
| category, one brand | `/categoria/filtros-de-aire?marca=bosch` (2 cards) |
| category, no match (200) | `/categoria/aceite-de-motor?viscosidad=0w-20`: the "Nada coincide con esos filtros" card (`?marca=no-existe` lists the plain page since S17.5) |
| category, sorted | `?orden=precio-desc`, `?orden=nombre` on any populated category |
| category, sort switch (S19.5) | `[role=group]` named Ordenar por holds `ul` links with test id `category-sort-option`, the chosen one `aria-current=true`; no select, no button, no script; a scroll script (`CategorySortScroll`) moves the sort window (`[data-sort-window]`, beside the pinned "Filtros" button; the toolbar itself does not scroll, US-17.9) at 195 and 390 |
| filter sheet (S19.5) | open it with `[data-testid=filter-sheet-button]`, it is a native `dialog` with the `popover` attribute (US-17.9): opened by the button it is a modal (`matches(':modal')`), and `:popover-open` is true only where the browser has no `command`; it works with script off; keyboard: Enter on the button puts the focus on the title "Filtros", the first Tab lands on `filter-sheet-close`, Escape closes and returns focus to the button |
| four-digit counts on a scratch database (S19.5) | insert 1300 products (category 3) with one offer each, and copy `title`, set `description` and `feed_category` on each offer, or the products are not public; then `/categoria/filtros-de-aceite` reads 1.312 productos and the chip MarcaClon 1.300 |
| header height, script on versus off (S17.1b) | with script the header gains 52 px at 240 and 195 wide (the theme switch wraps: 152 to 204 and 158.5 to 210.5 measured), so a no-script versus script page comparison at those widths moves everything by 52 |
| category, brand overflow closed and open | `/categoria/mantenimiento-del-coche`: the root shows six brand options and Más marcas (9) in the one Marca group, at every width (S17.1); `brand-chips-narrow` and `brand-chips` testids no longer exist; `?marca=total` opens it on load |
| not found | `/categoria/no-existe` and `/categoria/mantenimiento-del-coche?pagina=4` (404) |
| not found, nested | `/categoria/no-existe` and `/producto/no-existe` render one header, one footer and one h1; no longer reproducible |
| old category slug (404, no redirect) | `/categoria/filtros`, `/categoria/automovil`, `/categoria/herramientas` |
| legal pages, identity set | `/aviso-legal`, `/privacidad`, `/como-nos-financiamos`; needs the fake-env recreate (§ Running the app and taking screenshots) |
| legal page, identity blank | `/aviso-legal` and `/privacidad` return 500 and render the public error page: header with search box, h1 "Ha ocurrido un error", "No se ha podido mostrar esta página. Reinténtalo ahora o vuelve al inicio; si sigue igual, prueba de nuevo en unos minutos.", "Reintentar", "Volver al inicio", footer |
| public error page | the blank-identity 500 above (no database change needed). A database that cannot be reached is producible on an own stack: an override service `app-nodb` that extends `app` with entrypoint `node server.js` and `DATABASE_URL` `postgres://x:x@127.0.0.1:1/x` answers a real 500 on `/categoria/aceite-de-motor`; the boundary draws after hydration (wait for `[data-testid=public-error]`). Since S20.8 the blank-identity 500 on `/aviso-legal` draws the boundary with drawing, Reintentar and Volver al inicio after hydration; a retry that fails again takes about 4 s on an app whose db is stopped, so wait 5 s before reading the label; the failed boundary remounts and focus lands on body |
| 404 and search panel, four public groups | scratch SQL inserts three roots (ids 7 to 9) and children, moves products with `update products set category_id`; the panel shows 3 groups, 8 chips and Ver todo el catálogo; restore `category_id` and delete the added rows |
| admin signed in | `docker compose exec -T app ./docker-entrypoint.sh create-admin` for an invented admin (email, then a password of 12 or more characters, on stdin), then `enrol-admin` the same way (email on stdin; the last stdout line is the 32-character key), then a script that imports `src/server/auth/totp.ts` by file URL (Node 22.20 strips types, no tsx) to compute the current 6-digit code from the key in memory, never saved or printed; then fill email, password and code at `/admin/acceso`. Without `-T`, `exec` still takes piped stdin. Delete the invented admin by its exact email afterwards |
| sign-in, empty and malformed code | submit empty (three messages); type `12345`, `12a456`, `1234567` (only the code field's message, no block) |
| sign-in, spaced code | `000 000` reaches the refusal block, not a field message; a right code typed `123 456` signs in |
| sign-in, key setting missing | start a scratch server without `DATA_ENCRYPTION_KEY` (exported empty: `DATA_ENCRYPTION_KEY=`; a plain unset is refilled from `.env`): the page shows the Unavailable screen with no form, HTTP 500 |
| sign-in, refusal kinds | wrong password, unknown email, right password with a wrong code, the same code twice, an admin never enrolled, a locked admin: one identical block (compare the markup); five wrong codes with the right password lock that admin, so keep under five between real sign-ins |
| admin submitting | `page.route` delays the POST to `/admin/acceso*` |
| admin 404 | `/admin/no-existe` (signed in: the admin 404; anonymous: redirect to sign-in) |
| admin shops and feeds page | sign in with the "admin signed in" recipe above (the e2e admin has no key in a development database), open `/admin/tiendas` at 1280 wide only; re-approve every demo shop and feed you disable, or the e2e import finds no approved feed |
| admin shops and feeds, offer counts (US-2.6) | after `import-feeds`, demo shops 1 to 4 read 22/22, 35/32, 28/28, 40/39 (offers and on the site now); hiding Feed 1's offer on `/admin/productos/1` takes Demo Uno from 39 to 38 |
| admin shops and feeds, paused feed and shop note | press "Desactivar tienda" on a demo shop and confirm; its approved feed reads "Aprobado, en pausa" |
| admin shops and feeds, confirm open | press any "Desactivar …" button |
| admin shops and feeds, pending | `page.route` delays the action POST by 1.5 s, then press |
| admin shops and feeds, failed (transport) | `page.route` fulfils the action POST (header `next-action`) with a 500; the page stays and the row shows the error block "No se ha podido guardar el cambio" |
| admin shops and feeds, failed (returned) | `page.route` fulfils the action POST with a `text/x-component` body `0:{a:$@1,f:'',b:<buildId>}` then `1:{status:failed,kind:feed,id:1}` |
| admin shops and feeds, session expired | clear cookies in the context, then press a button; expect `/admin/acceso?aviso=sesion` with the notice |
| admin form routes (S3.1) | signed in, six routes under `/admin/tiendas`: `red/nueva`, `tienda/nueva`, `feed/nuevo`, `red/<id>/editar`, `tienda/<id>/editar`, `feed/<id>/editar`; each is also reached from a link on the list page |
| admin shops and feeds, shop with no feeds | create a shop through the new-shop form (it starts unapproved with no feed); it lists with the empty-feeds state |
| admin shops and feeds, empty lists, missing prerequisite | not producible on the shared dev database (demo rows always exist); empty states are proved in integration (`admin-source-pages.test.ts`); report not checked |
| admin shops and feeds, longest content | create rows through the forms with a 120-character name, a 64-character slug and a feed URL with a 253-character host; open `/admin/tiendas` and the forms at 1280 only |
| admin form, refused and failed | submit a form with a blank name, a bad slug, or an `http` URL (refused, field message); for failed use the `page.route` 500 as for the shop rows |
| admin feed form, file source (S3.7) | sign in, open `/admin/tiendas/feed/nuevo?tienda=<id>`, `selectOption` `#source-origin` to `catalogue_file` (label "Archivo de catálogo"); field ids `#source-file`, `#source-file-error`, `#source-file-hint`; an edit needs a file feed made through the form |
| admin feed form, collected file (S12.2) | as the S3.7 file source: `selectOption` `#source-origin` by label "Archivo recopilado (solo local)" (value `collected_file`); ids `#source-origin`, `#source-file`, `#source-file-hint`, `#source-file-error`; testids `collected-info`, `source-origin-fixed`, `source-feed-<id>`, `category-feed-<id>`; the list meta reads "Archivo recopilado (solo local)" |
| admin collected feed with a stored name that cannot be shown (S12.2) | psql `update feeds set url='../x' where id=<feed>` on a feed you made; rows and categories read "Archivo: no disponible", the edit field is empty with "El nombre guardado no es válido. Escribe uno nuevo."; delete the feed after |
| admin file feed edit, approved (S3.7) | create a file feed through the form, approve it in the list, open its Editar feed link; the warning shows before typing and a changed name opens the confirm |
| admin no network (S3.7) | not producible on the shared database (the demo network always exists); report not checked |
| admin feed edit, confirm | edit an approved non-demo feed and press submit with an address typed: the inline confirm opens |
| admin categories, populated (S4.2) | `admin-categories.spec.ts` signs in as the shared `E2E_ADMIN` through `signInAsAdmin`; open `/admin/categorias` at 1280; demo feeds 1 to 4 (every category Asignada) plus the e2e feeds 650 and 651 render |
| admin categories, not reviewed | press "Quitar asignación" and confirm on a demo category, then restore it with "Asignar" to the same target, which gives its products their category back (AC 26) |
| admin categories, empty states | not producible on the shared database except a feed with no import; report not checked otherwise |
| admin categories, saved, confirm, refused, failed, pending | on the e2e feed (host `e2e-categorias.example`, unapproved) use the data-testids `category-row`, `category-assign`, `category-change`, `category-mark-outside`, `category-remove`, `category-unmark`, `category-result`, `source-cancel`, `source-confirm-yes` |
| admin categories, create while mapping (S18.2) | a scratch database on the checkout's db service; a fixture shop and an unapproved feed by psql, with offers whose `feed_category` gives rows in the three states (a mapping with `category_id` for Asignada, a mapping with `category_id` null for Fuera del catálogo, none for Sin revisar); an admin made with `create-admin` on that database; test ids `category-new`, `category-new-panel`, `category-new-name`, `category-new-group`, `category-new-submit`, `category-new-cancel`, `category-new-tree-link`. Several groups: psql insert into `categories` with `parent_id` null. No group: `update products set category_id=null`, `delete from feed_category_mappings`, `delete from categories` (children first) |
| admin categories, fixtures by psql | a second offer of one product in the same feed and category tests distinct counts; a mapping row with no offer gives the 0-product row; a feed whose offers have a null category gives "no category column"; a 253-character host gives the longest host |
| admin categories, product page goes 404 at once | approve the e2e shop and feed 650 by psql for the check, assign, `curl /producto/e2e-cat-uno` (200), remove with confirm, curl again (404), then set both back to not approved |
| admin category tree (S18.1) | sign in with the "admin signed in" recipe above (the e2e admin has no key in a development database), open `/admin/arbol` at 1280; ids `tree-*` are listed in the S18.1 run's `07-frontend.md` handoff (`tree-group`, `tree-category`, `tree-rename`, `tree-move-up`, `tree-move-down`, `tree-move`, `tree-remove`, `tree-result`, `tree-slot-page`); an `aria-disabled` button is refused by Playwright `click()` as not enabled, so use `click({ force: true })` to prove it sends no POST |
| admin category tree, no group (S18.1) | a second scratch database, migrate, create-admin, `delete from categories`, a second `next start` on another port; the page answers 200 with `emptyGroups` |
| admin category tree, hidden-only category (S18.1) | `update products set is_hidden=true where category_id=<n>` and `delete from feed_category_mappings where category_id=<n>` isolate the products reason |
| admin products (S2.4) | list `/admin/productos` (the live count, which grows with e2e fixture rows: 59 at the S2.5 review, 9 of them with no category (4 demo non-car, 5 e2e-cat), so those read No with the no-category reason; pages of 50; `?q=`, `?ocultos=1`, `?pagina=`), product `/admin/productos/<id>`; the list state rides in the product URL and back link; page 2 needs `?q=demo` (55 rows since UNO-236, S19.8; 54 before), as `?q=filtro` is 35 (34 before) |
| admin products, not-public reasons (US-2.5) | psql fixture shops, feeds (`shop_upload`, or `collected_file`), products and offers with the flag set for each cause, deleted by slug prefix afterwards |
| admin, local setting on | `docker compose run -d --no-deps --rm --name <n> -e LOCAL_COLLECTED_DATA=true -e SITE_URL=http://127.0.0.1:<port> -p 127.0.0.1:<port>:3000 app server`, sign in on that origin, then `docker stop <n>` |
| admin gone state (S2.4) | fulfil the action POST with a `text/x-component` body `0:{"a":"$@1","f":"","b":<buildId>}` then `1:{"status":"gone","kind":"product","id":1}`; `buildId` is the `"b"` value in the page source. Tree form (`/admin/arbol`): the body is `0:{"a":"$@1","f":"","b":<contents of .next/BUILD_ID>}` then `1:{"status":"gone"}` (or `{"status":"failed"}`), fulfilled on the POST that carries the `next-action` header; it needs no kind or id |
| car selected | `?coche=seat-leon-iii-2012-2020-1-6-tdi-115cv`, or localStorage key `mi-coche` set to that slug (an init script; not `lostres.coche`, renamed by D-21), which reloads the page once to `?coche=` |
| recent car chips, build a list (S19.9, home) | build a list by picking through the dialog: `home-car-select`, then "Añadir coche" inside the list named "Tus coches recientes"; save the context with `storageState` and reuse it per width and scheme |
| recent car chips, stored form (S19.9) | under `mi-coche`: slugs joined by commas, newest first, the first is selected; a leading comma means none selected; a bare slug is one selected car |
| recent car chips, none selected, address car not in the list, unrecognised car (S19.9) | none selected: press the × of the selected chip. Address car not in the list: open `/?coche=<other slug>` with a list stored. Unrecognised car: `/?coche=no-existe` with a list |
| recent car chips, retired slug, storage refused (S19.9) | retired slug: an init script that sets `mi-coche` to `a,no-existe,b` only when it is null. Storage refused: an init script making `Storage.prototype.getItem`, `setItem` and `removeItem` throw |
| recent car chips, no public category (S19.9) | a scratch database after `db:migrate` with no seed; the home then has no `home-car-action` |
| car, longest label | `?coche=citroen-c3-aircross-i-2017-1-2-puretech-110cv` |
| unknown car | `?coche=no-existe` (the page renders as without a car, plus the notice "No reconocemos ese coche") |
| category, grouped, boundary (S5.8; `<car>` is `seat-leon-iii-2012-2020-1-6-tdi-115cv`) | `/categoria/mantenimiento-del-coche?coche=<car>` (11 fits, 23 no data, 17 hidden; page 1 holds 11 fits then 13 no data, page 2 holds 10 no data). Per category (fits/no data/hidden): aceite-de-motor 1/14/1, filtros-de-aceite 3/3/6, filtros-de-aire 3/2/7, filtros-de-habitaculo 3/4/3, filtros-de-combustible 1/0/0 |
| category, no fits | `/categoria/mantenimiento-del-coche?coche=<car>&marca=mahle` (0 fits, 1 no data, 5 hidden) |
| category, no no-data | `/categoria/mantenimiento-del-coche?coche=<car>&marca=bosch` (2 fits, 0 no data, 4 hidden) |
| category, all left out (brand) | `/categoria/filtros-de-aire?coche=<car>&marca=bosch` (also `marca=mahle`; 2 hidden) |
| category, zero-count chips absent | `/categoria/filtros-de-aire?coche=<car>` (Bosch and Mahle have no chip; Knecht 2, Filtron 1, Mann-Filter 1, Purflux 1) |
| category, singular counts | `/categoria/aceite-de-motor?coche=<car>` (1 fits, 14 no data, 1 hidden) is the only category page that shows both "1 compatible" and "1 no compatible oculto"; `/categoria/filtros-de-combustible?coche=<car>` also shows "1 compatible" (1 fits, 0 no data, 0 hidden) |
| category, longest car | `/categoria/mantenimiento-del-coche?coche=citroen-c3-aircross-i-2017-1-2-puretech-110cv` (0 fits, 23 no data, 28 hidden); it reaches the note, the no-data group and the all-left-out card, never the fits group |
| search, car, text query | `/buscar?q=filtro&coche=<car>` (10 fits, 9 no data, 16 hidden, one page; `?pagina=2` is the 404); with the longest car 0/9/26 |
| search, exact no-fit hit | `/buscar?q=OF-1124&coche=<car>` or `q=2000000100203` (a Mahle product with fitments, none the car; "0 no compatibles ocultos · 1 coincidencia exacta") |
| search, car, all left out | `/buscar?q=bosch%20aire&coche=<car>` (2 hidden) |
| category all left out without a brand, search left-out-only plus a fits group naming the longest car | category all left out without a brand: `/categoria/filtros-de-combustible?coche=citroen-c3-aircross-i-2017-1-2-puretech-110cv` (200, no card, "Hemos ocultado 1 producto"); the search half is not producible on the demo data; report not checked |
| car picker, steps without script | a Playwright context with `javaScriptEnabled: false`, open any page, press the car link: it lands on `/mi-coche?volver=...`; the make and model steps add `marca` and `modelo` (`/mi-coche?marca=seat&modelo=seat-leon-iii`; slugs are `makeSlug` and `modelSlug` in `src/db/vehicle-catalogue.ts`) |
| return path, header volver (#517) | read the SSR href with `curl -s <url> \| grep -oE 'href="/mi-coche[^"]*"'` and turn `&amp;` into `&`, since the no-car control is a button after hydration; follow it in a `javaScriptEnabled: false` context: click `[data-testid=car-select]`, then `button[name=marca][value=seat]`, `button[name=modelo][value=seat-leon-iii]`, `button[name=coche][value=<car>]` |
| car picker, dialog | with script, click `[data-testid=car-select]` (or `car-change` with a car); wait for `aria-haspopup="dialog"` first, since before hydration it is a link; then wait for `dialog[open]` (a native dialog, no `role` attribute); the home action's ids are `home-car-select` and `home-car-change`. The click that opens the dialog leaves the pointer where the header car control was; at 390 the full-screen sheet puts Cerrar there and the shot shows its hover (ink fill). Move the mouse to a corner and wait 400 ms before the capture |
| car header on the 404 and error page | with a stored car, the page reloads once to `?coche=` (D-18); the error page cannot resolve a car without a database, so it is not e2e-reachable with one |
| car header heights | no car (category page), measured on 9b82172 (issue 399: 3 px rule, 52 px row, 1 px hairline): one 56 px row from 390 px up (field 80.6 px at 390, placeholder "Buscar" whole, name, field, button, car glyph and switch all on one y), 104 px two rows from 352 to 389 px (measured at 389 and 360) with car and switch right-aligned on row 2; 195 px wide is 210.5 px; home and `/buscar` draw no header search; `/mi-coche` draws it (field, Buscar, theme circle) in one 56 px row at 390 (8b4f148); since S20.12 the 1 px hairline is a 1 px bottom padding, so the heights are unchanged; a selected car is 104 px at 390 and 1280 (car row at y 55, switch on row 1). The 5.1 px of slack at 390 holds for the Windows Chromium system-ui font only; a device font about 7 percent wider can wrap the group to 104 px, a known limit and not a failure. Not re-measured on 399: the selected-car heights at 320 to 351 px (S11.1 gave 138.4 px, 160.8 px at 320 with the longest car) |
| footer heights (S20.12) | 124 px at 390 and 360 (3 links one row, 40 + 44 + 40), 168 px at 320, 225 and 195 (links wrap to two rows) |
| car dialog, full-page capture | a fixed dialog and its scrim cover only the first viewport, so a full-page PNG shows the dialog over the top 844 px and the bare page below; take the dialog with a viewport-sized capture (no `fullPage`) when the dialog itself is judged (issue 399) |
| category list row height at 390 | a list row at 390 measures 101 to 137 px (box, brand, two-line title, Ref., footer line), not about 70 px; the category page of 12 rows is 2063 to 2176 px tall (issue 399) |
| dark by system setting | `--color-scheme=dark` on the CLI (or `colorScheme: 'dark'` in a script context), empty storage |
| dark by stored choice | init script `localStorage.setItem('tema','oscuro')`, light system |
| light by stored choice | init script `tema=claro`, dark system |
| theme switch absent | a context with `javaScriptEnabled: false` |
| theme storage refused | init script making `localStorage.getItem` and `setItem` throw |
| theme stored junk | init script `tema=otro` (follows the system setting) |
| admin dark | signed in, light system, `tema=claro`: the admin still renders the dark set |
| secondary button wrapped | `/buscar?q=zzzz` at 195 (wraps at 261 and below), `/categoria/aceite-de-motor?viscosidad=0w-20` at 195, `/buscar?q=bosch%20aire&coche=<car>` at 195; two lines, 66 px tall |
| retired car | not producible on the demo database (no retired vehicle in the shipped list); report not checked |
| product, banner fits (S5.9; `<car>` is `seat-leon-iii-2012-2020-1-6-tdi-115cv`, `<bosch>` is `demo-filtro-de-aceite-bosch-of-3306`) | `/producto/<bosch>?coche=<car>` |
| product, banner no fit (link) | `/producto/demo-filtro-de-aceite-mahle-of-1124?coche=<car>`; with the longest car, `/producto/<bosch>?coche=citroen-c3-aircross-i-2017-1-2-puretech-110cv` |
| product, banner no data | `/producto/demo-filtro-de-aceite-oc-1234?coche=<car>` |
| product, banner absent | any product with no `coche`, with `?coche=no-existe`, or with a stored car and the script blocked |
| product, could not check, unavailable car, a list of exactly 10, fits with the longest car | not producible on the demo; report not checked (the first two are integration only) |
| product, list, 1 vehicle | `/producto/demo-filtro-de-aceite-mahle-of-1124` (Corolla only) |
| product, list, 3 vehicles | `/producto/demo-filtro-de-aire-mann-filter-af-1318-275-200-mm` (3 tiles in 3 groups: Seat León III, Seat Ibiza V, Volkswagen Golf VII) |
| product, list, 12 vehicles, collapsed and open | `/producto/<bosch>` (12 vehicles, 6 makes; 10 shown, the control is the `summary` under the tenth tile, 2 behind it; the group that straddles the tenth tile is Dacia Sandero III); the collapsed card is 1167 px tall at 390 |
| product, no list | `/producto/demo-filtro-de-aceite-oc-1234` |
| product, selected car marked in the list | `/producto/<bosch>?coche=<car>` (one tile carries "Tu coche") |
| S17.3 product page, block and saving states | the demo gives the line on every 2+ shop product, one block row for Bosch AF-2287 and Mahle OF-1124, two for Mann-Filter OF-1873, none for oc-1234; four rows, equal prices, a four-figure saving and a 100-character title need a scratch database with cloned products (migrate, seed, import-feeds, then SQL clones of the demo products) |
| filters, no selection | `/categoria/aceite-de-motor` (viscosity 5W-30 3 and 10W-40 1; volume 4 L 2, 4,5 L 1, 5 L 1; ACEA A3/B4 1 and C3 3) |
| filters, one selection | press the 5W-30 chip (3 products, note "12 productos"); typed form `?viscosidad=5w-30` |
| filters, nothing held | `?viscosidad=0w-20` gives the neutral empty card |
| filters, group drawn for its selection (A-4) | brand Castrol plus viscosity 5W-30: Marca and Viscosidad SAE draw (each for its selection); Volumen and Norma ACEA do not (one value each) |
| filters, singular note | brand Mobil plus viscosity 5W-30 reads "1 producto no aparece ..." |
| filters with a car | `?coche=<car>` plus a selection; read both counts from the page |
| filters, long group overflow | synthetic only (DOM injection), not producible on the demo; for a real render see "filters, long group overflow, real render" |
| filters, all left out by the car (D-11) | not producible on the demo (the one car-hidden oil product holds no attribute); in a scratch database `insert into fitments(product_id, vehicle_id, feed_id)` for the Shell 10W-40 product with vehicle 26, then `?coche=<seat-leon>&viscosidad=10w-40` |
| filters, group with no option, list empty (D-1) | `?viscosidad=5w-30&volumen=5000` on a fresh demo database shows the ACEA group as the line "Sin opciones con tu selección." and no chip (replaces the lone "Cualquier norma" of the earlier D-9 row) |
| filters, group with no option, list not empty (D-1) | scratch database only: `update products set attr_acea = null` on the Castrol and Mobil 5W-30 4 l products (Shell and Repsol keep A3/B4 and C3, so ACEA still draws), then `?volumen=4000` lists 2 cards with the line in the ACEA group |
| category, selected brand at 0 under a car (D-19) | `/categoria/filtros-de-aire?coche=<car>&marca=bosch` (S17.1): the selected brand keeps its chip at count 0, "1 seleccionado", a strip chip and the all-left-out card |
| category, unknown marca (D-18) | `/categoria/filtros-de-aire?marca=no-existe` (S17.1): lists the 12 products as the plain page (S17.5); nothing is selected in the panel, no strip, no brand card; the card is unreachable from a request |
| filters, long group overflow, real render | a scratch database with 14 distinct grades in `attr_viscosity` gives 8 then "Más viscosidades (6)" in the bar and 6 then "(8)" in the column; no DOM injection needed |
| demo notice | shown on the demo product, `/categoria/mantenimiento-del-coche`, `?pagina=2`, `/categoria/aceite-de-motor`; absent on home, 404 (an empty category is a 404) and the legal pages |
| product page, S19.13: a long list for the sticky card | scratch database, insert 8 offers for `demo-filtro-de-aire-bosch-af-2287`: the card sticks at y 16 only when the shops column is taller than the card (about 5 or more lines); with the demo's 2 to 4 shops the card scrolls with the page |
| product page, S19.13: equal prices, a tie, a second offer in one shop | scratch SQL, the demo has none of these: equal = `update offers set price_cents` on all offers of `demo-filtro-de-habitaculo-bosch-ca-1873-carbon`; tie = set offer 101 to 1049 (`demo-filtro-de-habitaculo-mahle-ca-1118-antipolen`); a second offer in one shop = `insert into offers` from feed 4 |
| product page, S19.13: the phone bar | `[data-testid=best-price-bar]` with `data-shown`; it appears once the first best line (`#mejor-precio`) is fully above the window (390x844: scrollY 804 and beyond on the Mobil demo product (800 still shows a sliver; 700 and 750 on earlier builds); since #737 the best line ends at 803.8 px at 390); it is portaled to body, so a no-script page has no such node |
| product page, S19.13: approvals (CR-1) | scratch database, set `attr_approvals` of `demo-aceite-repsol-5w-30-sintetico-5-l` to 12 short entries (8 shown, "Mostrar 4 más"); shell 10W-40 gives ten long demo entries |
| product page, S19.13: the sticky card capped while stuck (CR-2) | the card is capped only while stuck: test it with 8 extra offers on a product whose card is taller than the window, since a list no taller than the card never sticks |
| S19.12 shop strip | demo `/categoria/aceite-de-motor` has four shops and a tie (Uno and Dos both "Más barata en 4"); typed form `?tienda=tienda-demo-<uno\|dos\|tres\|cuatro>`; test ids `category-shop-strip`, `category-shop-strip-title`, `category-shop-strip-hint`, `category-shop-card[data-shop][data-chosen]`, `category-shop-card-wins[data-top]`, `category-shop-bar`, `category-shop-bar-clear`, `card-hidden`, `card-foot[data-kind=cheapest-hidden]` |
| S19.12 one shop in the list (no strip) | not producible on the demo; on a scratch database `update offers set is_hidden=true where product_id in (30,34) and feed_id<>1`, then `/categoria/filtros-de-aire?marca=purflux` (add `&tienda=tienda-demo-uno` for one shop left with a choice) |
| S19.12 Tienda alone in the panel | needs a category with one brand and no attribute group; on a scratch database insert one and move products 38 and 51 (both Hengst) into it |
| S19.12 "the card is unchanged" with and without a shop filter | do not pixel-diff two card shots: it fails on sub-pixel offsets (the bar adds a fractional height above); compare the card's `innerHTML` |
| category, price range (S17.7; demo oil is 16 products, 6,50 to 54,90) | `/categoria/aceite-de-motor?precio_desde=10&precio_hasta=20` (2); `?precio_desde=20` (12); `?precio_hasta=20` (4); `?precio_desde=40` (3); swapped `?precio_desde=40&precio_hasta=10`; equal `?precio_desde=6,50&precio_hasta=6,50` (1); cents `?precio_desde=19.5` |
| category, price, bad value | `?precio_desde=abc&precio_hasta=20` (one end), `?precio_desde=abc&precio_hasta=-5` (both), `?precio_desde=1.200`, `?precio_desde=25%20%E2%82%AC`, `?precio_desde=0` (valid, draws the chip "Precio: desde 0 €") |
| category, price, nothing in range | `?precio_desde=100&precio_hasta=200`, `?precio_desde=100`, `?precio_hasta=1`, `?precio_desde=100&precio_hasta=100`; with a brand `?marca=castrol&precio_desde=100`; with a shop `?tienda=tienda-demo-cuatro&precio_desde=100`. Like `?viscosidad=0w-20`, an empty-range page draws no demo notice: its absence is not a defect |
| category, price with a shop or a car | `?tienda=tienda-demo-cuatro&precio_desde=10&precio_hasta=20`, `?coche=<car>&precio_hasta=20` |
| category, price, group page and one price | `/categoria/mantenimiento-del-coche?precio_hasta=20` (hint 3,90 € a 54,90 €); `/categoria/filtros-de-combustible` (one product, one price: no Precio group, no panel) |
| category, price, the sticky column | scroll the page 360 px before a viewport shot: the column then sits at y 16 and its own scroll (content 1,077 px in 766 at 1280 by 800) can be set with `scrollTop` |

Filter test ids (S15.5, S17.1, S19.5): `filter-column`, `filter-sheet-button`, `filter-sheet-close`, `filter-clear-all`, `filter-remove-all` (the strip, below 64rem), `filter-group` (`data-group` price, brand, viscosity, volume, acea or shop), `filter-price-from`, `filter-price-to`, `filter-price-apply`, `filter-price-hint`, `filter-price-error` (S17.7), `filter-option`, `filter-more`, `filter-active`, `filter-active-remove` (`data-key` brand, an attribute or `price`), `filter-note`, `category-fit-line`, `category-car-action`, `category-sort-option`, `breadcrumb`. `filter-bar` and `filter-bar-summary` no longer exist. `filter-active` is the strip; `filter-option-all` no longer exists. Sheet and column are two renders of the groups and one is display none, so scope every query to one container.

Take full-page phone shots clipped to the top 1250 px (the `clip` option of `page.screenshot`): a full page of 16 rows is unreadable when the viewer downsizes it. For focus, press Tab with a Playwright keyboard script and clip each focused box; the CLI cannot.

The image on 3010 can serve a build older than the filter panel (at eb08df2 it served pre-S17.1 markup): before using it, `curl -s http://127.0.0.1:3010/categoria/aceite-de-motor | grep -c filter-column` must print more than 0, and a price page also needs `filter-price-from`. The dev image on 3010 is stale and a dev database imported before 2dfaf31 holds Repsol 5 l, so the volume group reads 4 L 2, 5 L 2 with no 4,5 L; for the spec's values review on a fresh database (create database, migrate, seed, import-feeds) and a host `next dev`.

Every demo category is demo-only, so a rendered page never carries a canonical (noindex, no canonical): the canonical half of any check on `?marca=` is not observable in a screenshot or curl; the integration test carries it.

Any state this table cannot produce (a missing image, a product with no offers) is reported as `not checked` with the reason. Never mark
it satisfied. Add a row here through `pack_corrections` when a slice adds a way
to reach a state.

## Guardrails, in design terms

`project.md` § Hard guardrails holds the rules. What they mean for a screen:

- **(2)** A shop link is a plain link to `/go/<offer>`. It may look like a
  button. Never specify that it opens in a new tab.
- **(4)** Every price is the final price with IVA included, and the page says
  so. Never show shipping, a total, or a "from" price that is not an offer's
  price.
- **(5)** No cookies for public visitors, so no cookie banner and no consent
  UI. Fonts are self-hosted (`next/font`), never loaded from a font CDN, which
  would send each visitor's IP address to a third party.
- **(1)** A design never shows a hidden or unapproved item, even greyed out, on
  a public page.

## Spanish market conventions

- All copy is Spanish (`es-ES`): sentence case, *tú* form, plain verbs. A shop
  button says where it goes and names the shop: "Ir a {shop}" (S19.13).
- Prices: `1.234,50 €`, with the euro sign after the number and a non-breaking
  space before it.
- Dates: "18 oct 2026", in the `Europe/Madrid` time zone.
- Counts use real plurals: "1 tienda", "2 tiendas".
- The site name is configuration. Write `{siteName}` in copy, never "Los Tres".

## Definition of done for this lane

UX mode:

- [ ] Every screen has a phone wireframe, every state the spec names is covered,
      and every string is written out in Spanish
- [ ] Every check names the screenshot observation that would prove it false
- [ ] `direction:` set, and a full `Design system` section written when it is
      not `unchanged`
- [ ] Data needs listed for the tech lead, with absence covered

UX-REVIEW mode:

- [ ] Phone and desktop screenshots of every public screen in scope, each opened
      and cited; admin screens desktop only (see Who the screens are for)
- [ ] Every spec check marked `SATISFIED`, `GAP`, `DRIFTED` or `not checked`
- [ ] Taste observations in `handoff` as `SHOULD_FIX`, never in the verdict
