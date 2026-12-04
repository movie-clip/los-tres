# S7.7 A product shows the title and description of a feed whose offer is public

Status: **Approved 2026-12-04 (D-20, with the migration and the supplier rule; R-1 to R-8 ruled D-15 to D-23).** Built in the run's tickets #530, #531 and #532. Drafted from the approved delivery brief (`02-product.md`), the design pass (`03-design.md`) and the UX pass (`04-ux.md`) of run `2026-12-04-334-text-source`, under the owner's ruling D-1 (issue #334, comment of 2026-11-24) and the framing rulings D-3 to D-14. The ACs are written under those rulings and add none. The rulings R-1 to R-8 of § Open decisions were given (the drafted answers stand), and **approving this story approved migration `0012_offer_text` and the supplier rule** (the owner's note in `run.md`). Board status follows the human's own move.
Epic: E7 Matching (#15, reopened by D-3) · Priority: P1 · Size: set on the board
Issue: #334 · Tickets: T7.7.1 (#530), T7.7.2 (#531), T7.7.3 (#532)
Depends on: S7.1 (#40, shipped), S7.6 (#333, shipped), S12.2 (#306, shipped), S2.4 (hide, shipped), S2.5 (the "why not public" line, shipped). No open dependency. A precondition of any public deploy, not of S9.4 (#53).
Source: issue #334 and the owner's ruling D-1 (`decisions.md`); `02-product.md` (§ Framing answers, § Stories, § Coverage, § Same-behaviour fields, § Collected wall, § Guardrail test); `03-design.md` (the whole technical plan); `04-ux.md` (§ Copy, § Where it appears, § Public screens); `docs/product/stories/US-7.1-match-brand-part-number.md` (AC 10, AC 14, line 19, line 185); `docs/product/stories/US-7.6-converged-ean.md` (the sibling and the shape); `docs/decisions/0008-product-matching.md`; `docs/product/mvp.md`; `CLAUDE.md` guardrails 1 to 5.

## Open decisions

**Blocking ticketing.** Each has a recommendation in § Notes for the human. The ACs below are drafted on the recommended answer to each, so a different ruling moves only the AC named.

1. **R-1. The supplier rule** (the owner's ruling, as asked in the run's request). AC 3 states the proposed rule. Moves AC 3, 4, 18 and 19.
2. **R-2. How a stored product's current supplier is known.** The product's lowest-numbered offer, accepted only when it was stored in the same import as the product. Moves AC 27 and 28.
3. **R-3. Migration `0012_offer_text`.** Approving this story approves it, as described in AC 27. Moves AC 27 and 28.
4. **R-4. The mechanism for "no text source, not public"** (D-6 ruled the behaviour; this confirms that one shared rule makes it true on every public surface at once). Moves AC 6.
5. **R-5. The local-only edge.** An unmarked product whose only listed offers are collected (local flag on) leaves the local site. D-6 covers it (the brief's OD-3 listed this case); the design flags it as a change of local behaviour, so it is confirmed here. Moves AC 20.
6. **R-6. The admin reason line.** The recommended line, its shorter alternative, or the design's first copy. Moves AC 30.
7. **R-7. Offer text has no S7.6-style fill gate and prints no import line.** Moves AC 24 and 26.
8. **R-8. Public search matches the shown title plus the stored brand and no longer uses the search index.** Moves AC 14.

## Standing constraints

These bind this story and everything built from it.

- **The rule this story changes is recorded on purpose, and only for the text a visitor sees.** `mvp.md` § Product text, US-7.1 AC 10 and line 19, and 0008 § Consequences say the first feed's text stays. The owner has ruled (D-1) that a public product takes its title and description from a feed whose offer is public. The same pull request amends those documents (AC 34), so no record is left contradicting the code.
- **No stored product text is rewritten.** The product's own title and description are written once, when it is created, and never again (US-7.1 AC 10, kept for the join itself). Which text a visitor sees is chosen when the page is read, from the text each offer stored from its own feed row.
- **A product's address does not change** (D-4). A re-sourced title never moves a slug.
- **Title and description are the only text re-sourced** (D-11). Brand, part number, EAN and the five engine-oil attributes stay the creating feed's, under their own rules (US-7.1, US-7.6, S15.3).
- **Offer text is the importer's own write and nothing else** (D-10). It is written once and filled once; a changed cell in a later file is ignored. The feed file is the only source: a disabled feed is never re-read, and no page fetches anything (guardrail 2).
- **Guardrail 1 decides who may supply text.** Only an offer the public product page lists now can supply text. Text stored from a feed, shop or offer that is not public stays stored and is never shown, in any reader, including search (D-5, outcome G).
- **The S12.2 wall holds, whatever the local flag says** (guardrail 2). A collected row's text never reaches a product that is public without the flag. The flag decides what is shown, never which text is chosen.
- **No admin flag, screen, filter, command or setting** is added (the ruling chose none; D-12). The one admin change is one line of reason text in the existing "why not public" list.
- **Browser tests stay at the ceiling, 76.** Proof is at unit and integration level (D-13). One browser spec changes its seed only (AC 33).
- **The admin readers keep the stored title** (D-12). A product's admin row and its public page can show two titles when the text was re-sourced; that is accepted.
- **No real shop, host or the collector's target is named** in this file, in a fixture, in a test or in a doc this story amends. Fixtures use invented shops, feeds and products (the owner's note in `run.md`; there is no second real feed).

## Story

As a visitor, I want a product page, a result row and a search to show only the title and description of a feed the admin has approved, so that switching a feed off takes its text off the site and not only its offers.

As the owner, when a feed that made a product is disabled or unapproved and another approved feed still has an offer on it, I want the product to show that feed's text, and I want a product with no text from any public offer to stay off the site until there is one, so that "the admin decides what the public sees" holds for text too.

Today a product's title and description are written once, from the first feed whose row created it, and offers from other feeds converge on it (S7.1). If the first feed is later disabled, its offers leave the public site, but the page still shows that feed's title and description beside offers from other feeds, and search still finds the product by it. 0008 and US-7.1 recorded this as "flagged to the owner, not addressed". After this story, each offer keeps the text its own feed row gave; the text a visitor sees, searches and sorts by is that of an offer that is public now; and the product's own stored text is never rewritten.

## Scope

In:

- Per-offer title and description, written by the importer from the offer's own row (Q1 of `02-product.md`).
- The supplier rule: which public offer supplies a product's text (R-1).
- The migration `0012_offer_text` and the next-import backfill for products already stored (R-2, R-3).
- Every public reader of title or description (§ Readers in scope), search included.
- A product with no text source is not public, with its reason in the admin's "why not public" line (R-4, R-6).
- The guardrail test (AC 31).
- The docs of AC 34 and the US-7.1 AC 10 rewording of AC 35.

Readers in scope (from `02-product.md` § Coverage, as confirmed by the design): the product page body (title and description), the page `<title>`, the meta description (built from the title only), the JSON-LD `name` and `description`, category result rows (card title and name sort), `/buscar` rows and `/buscar` matching, and similar-product rows.

Out, nearest first (listed so a lane does not do them here):

- A flag, filter or screen in `/admin/productos` for text (D-1 "not chosen"; D-12).
- Rewriting a slug, a redirect or a second slug (D-4).
- Brand, part number, EAN and the five oil attributes (D-11): a brand's spelling or an attribute value from a disabled feed can still show on a page. That residual is accepted.
- A refresh of an offer's text on later imports (D-10), a command to backfill, an admin way to edit or clear text.
- Per-network feed mapping (#30), product photos (#439), #517, #518, #521, brand alias and merge (S7.3, S7.5), and the collector repository.
- The technical contract: column names and types, the shape of the text pick, SQL, query structure, file layout (the tech lead's, recorded in `03-design.md`).

Readers left out, with the reason (they read no product text, or are not public):

- Sitemap and `/sitemaps/*`: slug lists only. Their membership follows AC 6 through the shared "public now" rule; their entries are unchanged otherwise.
- Home page: category tree and figures, no product text.
- `/go/<offer>`: ids and URL, no text.
- `/mi-coche`, `/api/health` and other routes: no product text.
- Open Graph and Twitter metadata: none exist.
- Admin product list, detail and admin search: not public, and they keep the stored title (D-12).
- Brand filter on category pages: brand is out (D-11).

## Acceptance criteria

"Listed" means the offer is one the public product page shows now, under the one shared "public now" rule: its shop is approved, its feed is approved, it is not hidden, not removed, not in review, and the collected wall of US-12.2 lets it show (D-5; US-2.4 and S2.5 use the same meaning). "A text offer" is the offer the supplier rule of AC 3 picks. "The creating offer" is the offer made by the row that created the product. "Marked" is as in US-12.2: from a collected feed, or a product created from one. "The text" means the title and the description together. Each AC ends with how it is checked; "integration" means the database-backed suite and "unit" the database-free one. Copy in these ACs is intent only, except the reason line of AC 30.

What a visitor sees: the rule

1. A product whose creating offer is listed shows the same title and description it showed before this story, on every reader of § Readers in scope (outcome A). Checked by integration, through the public readers, with the first feed approved.
2. A product whose creating offer is not listed, and that has another listed offer which stored its text, shows the title and description of that other offer's feed row, and nothing of the creating feed's text, on every reader of § Readers in scope (outcome B). Checked by integration, one case for each way the creating offer stops being listed: feed unapproved, shop unapproved, offer hidden, offer removed.
3. **The supplier rule (R-1).** The text offer is chosen from the product's listed offers that stored their own row's text. On a product not made from a collected file, offers from a collected feed are left out. Of the rest, the text offer is the one stored first, that is, the lowest offer number. The product shows that offer's title and description. The price, the order the offers were attached in, and the order of rows in any table never change the answer, and the same request gives the same answer every time. Checked by integration: two or more candidate offers, the cheaper one stored later, the dearer one stored later, and a repeat read.
4. An offer that has stored no text yet is never a text offer. Checked by integration: a listed offer with no stored text beside a listed offer with text.
5. The title and the description come from the same offer. A description the text offer's row left blank is shown as absent, and is never taken from another offer or from the product's own stored description (outcome D). Checked by integration: a text offer with no description beside another listed offer that has one.
6. A product with no text offer is not public, on every public surface at once and until one exists: its page is not found, it is in no category list, search result, similar-products row, sitemap file or home count, and its offers' `/go` links behave as those of any product that is not public (outcome C, D-6). Checked by integration: a product whose listed offers have stored no text, through the product reader, category, search, similar, sitemap and `/go` readers.
7. When a feed, shop or offer is made listed again, the text it supplied returns on the next request, with no import and no admin action beyond the approval or the unhide (outcome E). Checked by integration: disable, read, re-enable, read, with no import between.
8. A re-sourced title does not change the product's slug, its public address, its canonical link or its sitemap entry (D-4). Checked by integration: the slug and the canonical read before and after the creating feed is disabled.

What a visitor sees: the readers

9. The product page shows the text offer's title and its description (the description card absent when the description is absent) (`product-page.ts` and the page). Checked by integration, through the public product reader.
10. The page `<title>` and the meta description are built from the text offer's title, as they are built from the product's title today. Checked by integration, through the page's metadata read.
11. The JSON-LD `Product` carries the text offer's title as `name` and its description as `description`, and carries no `description` when it is absent. Checked by integration, through the structured data builder.
12. Category result rows show the text offer's title, and the "by name" sort orders by that shown title, with the collation it uses today. Checked by integration, through the category reader, in price and name sort.
13. `/buscar` result rows show the text offer's title. Checked by integration, through the public search reader.
14. **(R-8.)** `/buscar` finds a product by the words of its shown title and its brand together, as it does today (S5.4: a word may be in either), and does not find it by a word that appears only in the title of an offer that is not a text offer. A search by EAN or by part number is unchanged (D-11). Checked by integration: a term only in a disabled feed's title finds nothing; a term in the shown title finds the product; a title word plus a brand word finds it.
15. Similar-product rows show the text offer's title. Which products are similar is unchanged. Checked by integration, through the similar-products reader.
16. The admin product list, the admin product detail and the admin search keep showing and searching the stored product title and its stored search text (D-12). Checked by integration, through the admin readers: a re-sourced product shows its stored title there.
17. Brand, part number, EAN and the engine-oil attributes show and filter as before, from the product's own stored values (D-11): the brand filter, the product details, the similar-products rule and searches by EAN and part number are unchanged. Checked by integration: the existing suites for these readers pass unchanged.

The collected wall (guardrail 2; US-12.2 ACs 28, 29 kept)

18. A collected row's text never reaches a product that is public without the local flag. A collected offer that joined an unmarked product (US-12.2 AC 29) never supplies its title or description, with the local flag on or off, and the product shows the same text in both states while it has another text offer. Checked by integration, with `LOCAL_COLLECTED_DATA` on and off.
19. A collected product (local flag on) shows the text of its own collected offers, chosen by the same rule; a collected offer stores a title and no description (decision 0017), so the description is absent. The flag decides only whether the product is shown, never which offer supplies the text. Checked by integration, the same product read with the flag on and off.
20. **(R-5.)** An unmarked product whose only listed offers are collected (local flag on) has no text offer and is not public, as AC 6 says; the admin's "why not public" line of AC 29 shows for it. Checked by integration.

What the importer stores

21. Every offer an import creates stores the title and the description of its own feed row, including an offer that joins a product another feed made. The creating offer's text equals the product's text. Checked by integration, through `importFeeds`.
22. A stored offer that has stored no text (an offer stored before this story) is given the title and the description of its own row, together, by the next ordinary `import-feeds` of its feed. No command, no re-match and no new argument is added (D-10). Checked by integration, with an offer stored beforehand.
23. Once an offer has stored its text it is never changed or cleared: a later file with a different title or description, or with a blank description or title cell changes nothing in the offer's text. Checked by integration.
24. **(R-7.)** An offer stores its text whether or not it is eligible: an offer of an unapproved shop, an unapproved feed, a hidden offer, an offer in review and a collected offer all store it. Nothing in this fill approves, hides, unhides or maps anything, and the text is shown nowhere until the offer is listed (outcome G, guardrail 1). Checked by integration, one case per condition, read through the public readers before and after.
25. A join, a fill of offer text and a repeat import write no product row: every column of every product, its slug and its search text included, is identical before and after. Checked by integration, the stored products compared column by column.
26. **(R-7.)** The import output gains no line and no change, and the exit code is unchanged: exit 1 still means a feed failed and nothing else. A repeat import over the same files changes nothing but prices and dates (US-7.1 AC 21 holds from the second import on; the first import after this story fills the stored offers' text by AC 22). Checked by integration, on the formatted report.

The migration (R-2, R-3, marked for the owner's approval)

27. **Migration `0012_offer_text`** (generated from the schema change, then one data statement appended by hand; the precedent for data in a migration is `0004_retire_legacy_demo_categories`). It does exactly this to stored rows:
    - **Adds** two nullable text columns to the offers table, for the offer's title and description, with no default and no index.
    - **Adds** one rule on the offers table: a description is never stored without its title, so "an offer has stored its text" is the one test "its title is set".
    - **Backfills** the creating offer of each stored product, once, from that product's stored title and description. The creating offer is the product's lowest-numbered offer, accepted only when its creation time equals the product's creation time (the product and its first offer are inserted in one import transaction, so they carry one timestamp; a later joiner carries a later one).
    - **Leaves every other offer with no text**: the offers that joined a product, and an offer whose creation time differs from its product's (the product's creating offer was deleted with its feed by S3.9, or the product was made outside an import). They are filled by the next ordinary import, by AC 22.
    - **Writes no product row.** No product column is added, written or recomputed: slugs, titles, descriptions and search text stay byte for byte as they are.
    - **Adds no generated search column** on offers, so the earlier search migration and its revert test are not touched.

    Checked by integration: the migration statements run on rows whose creation times the test sets, in a rolled-back transaction, in the pattern of `tests/integration/search-migration.test.ts`: a creating offer gets the product's text; a joiner and a differing-time offer stay empty; every product row is identical after.
28. After the migration and before the first import, a stored product whose creating offer is listed shows exactly the text it showed before (AC 1). A stored product whose creating offer is not listed or not confirmed, and that has no other offer with stored text, is not public (AC 6, D-6). In the development database that is 0 products, with the local flag off and on, and on a fresh deploy it is 0 (the container migrates an empty database, and the first import stores text at creation); the design's counting query is in `03-design.md` § D-6 count for a database carried over. Five stored products there (ids 55 to 59) are undecidable and get no backfill, and none is public. Checked by integration: a stored public product on each side of the confirmed test, read before and after the migration statements.

What the admin sees (R-6)

29. For a product that is otherwise public (it has a category, is not hidden, is not collected or the flag is on, and has a listed offer) but has no text offer, the admin sees one "why not public" reason: on its row in `/admin/productos`, in the product block of `/admin/productos/[id]` and on each offer row of that page, all with the same text. A product with a text offer shows no reason. A product with no listed offer still shows its offer's cause, never this reason. The reason is one new code in the closed set of S2.5 (17 codes become 18) and comes from the same rule the public readers use, so the line and the public site cannot disagree. Checked by integration, through the admin products reader as `admin-not-public-reason.test.ts` calls it, and by unit on the closed set.
30. The reason line's Spanish text is the owner's choice (R-6), kept in the message file and never inline. The recommended line (`04-ux.md` § Copy, 217 characters), whose subject comes first so it reads on both product and offer rows:
    `"el producto no tiene texto que mostrar: ninguna de sus ofertas en el sitio ha guardado el texto de su feed. Se guarda en la próxima importación. Un producto que no es recopilado no usa el texto de ofertas recopiladas."`
    The alternative (`04-ux.md`, 144 characters), which drops the collected-file sentence and so reads, for the AC 20 edge, as a missing import that no import fixes:
    `"el producto no tiene texto que mostrar: ninguna de sus ofertas en el sitio ha guardado el texto de su feed. Se guarda en la próxima importación."`
    The design's first copy (`03-design.md` § Not public, R-6), not recommended because it names the title only, says "les falta" for a state the admin cannot see and offers no action: `"ninguna de sus ofertas en el sitio puede darle título: les falta el texto de su feed, que llega con la próxima importación, o vienen de un archivo recopilado."`
    No existing reason line is reworded. Checked by review of the message file. This AC is not a test target.

The guardrail test (guardrail 1; D-13)

31. **A test fails if text from a disabled or unapproved feed reaches any public reader, search included.** It is an integration test in a new `tests/integration/text-source-sweep.test.ts`, modelled on `hide-public-sweep.test.ts`, and it is built only from invented feeds and products. Products are created through the real import from feed A (the creating feed) and joined by an offer from feed B with different text. Each side carries a planted marker string in both its title and its description, so a leak is a plain string check. State is changed through the real writers (the approval setters, `setOfferHidden`, a removal import and the local-flag stub), never by editing rows. The cases, one at a time:
    - (a) A's feed unapproved.
    - (b) A's shop unapproved.
    - (c) A's offer hidden.
    - (d) A's offer removed by an import.
    - (e) A is a collected offer on an unmarked product, with the local flag on, and again with it off.
    - (f) No listed offer on the product: it is found nowhere (AC 6).
    - (g) A made listed again: A's text returns (AC 7).
    - (h) Control: nothing disabled, A's text shows (AC 1).
    In (a) to (e), no reader of § Readers in scope contains A's marker (the product page body, the page `<title>` and meta description, the JSON-LD, category rows in price and name sort, search rows, the similar rows), and they show B's text. A search for A's marker finds nothing, and a search for B's text finds the product. The test lists every public reader the build found, and the acceptance review checks that list against § Readers in scope. Checked by this test itself.

What stays as it was

32. The existing tests that pin "a join changes no product text" stay as written and pass (D-14): `importer-brand-part-number.test.ts` (AC 10, AC 2 and AC 14 blocks), `importer-ean-fill.test.ts` (AC 16), `importer-attributes.test.ts` (AC 29) and `importer-demo.test.ts` (the shared product's text is the first demo feed's, which is its creating offer and listed). They remain the controls of AC 25. The demo product page still lists two shops cheapest first, and a second `import-feeds` changes nothing but prices and dates. Checked by the existing suites, unchanged.
33. No admin flag, screen, filter, command, argument, setting or public route is added, and no public page changes layout, state or copy: the only visible differences are which feed's title and description fill the same slots, a product with no text offer leaving every public surface, and the one reason line of AC 29. One browser spec changes its seed only: `tests/e2e/collected-public.spec.ts` gives its offers text, so its public assertions still hold; no browser test is added. Checked by review of the diff and by the unchanged browser suite.

Done when, in the same pull request

34. The docs state the rule as built. Checked by review, by the docs lane at close-out, from the actual diff.
    - `docs/product/mvp.md` § Product and offers, "Product text" (lines 98 to 102): the "first feed's text stays" sentence becomes the text-offer rule of AC 3, with brand, part number, EAN and attributes still the creating feed's. This is the owner's edit, made by approving this story (D-7).
    - `docs/product/mvp.md` § Before going live: one new line, "run one ordinary `import-feeds` after migrating a database that already holds products, and before opening the site" (D-6; on a fresh deploy the first import stores the text at creation).
    - `docs/decisions/0008-product-matching.md` § Consequences: the "first feed's text wins" bullet (lines 111 to 117) states that the product's own text is written once and the shown text is the text offer's; the sentence "flagged to the owner, not addressed" (lines 122 to 125) becomes resolved, citing #334.
    - `docs/product/stories/US-7.1-match-brand-part-number.md`: line 19 (Standing constraints), AC 10 as in AC 35, and line 185 (Notes for the human). AC 14 is not reworded.
    - `docs/product/stories/US-7.6-converged-ean.md` line 14 ("A product's text stays the first feed's, except for an empty EAN"): a pointer to this story for the shown text.
    - `docs/feeds/catalogue-file.md` lines 74, 77, 79 and 122 (the convergence limits: "the first file's text stays", "never changes a product's title ... or description", matching ignoring approvals, demo products absorbing a real row), and a note that an offer stores its row's text once.
    - `docs/product/stories/US-2.5-admin-not-public-reason.md`: its list of reason codes (18 codes).
    - `CLAUDE.md`: no edit; § Stack has no line on text, and the "Not done" sentence about what a join writes to a stored product stays true (a join writes offer text only).
    - The architecture and backend packs, by `pack_corrections` from the build lanes: the one place that picks a text offer and reads an offer's stored text, and the rule that a reader never bypasses it.
35. **The US-7.1 AC 10 rewording, given as text for the close-out docs lane. This story does not edit US-7.1.** Replace AC 10 with:

    > 10. When a row converges, the join itself changes nothing in the product's stored text: not its title, brand, part number or description, and its EAN only as US-7.6 allows. The title and description a visitor sees stay the first feed's for as long as the first feed's offer is public on the product page; when it is not, US-7.7 decides which feed's text is shown. *(The EAN part is superseded by US-7.6: an empty EAN may be filled once by an eligible row. The shown-text part is amended by US-7.7.)*

    AC 14 is unchanged: it says when a row converges and carries only a note about the EAN; it says nothing about text. Checked by review.

## Left to the tech lead

Decided in the design pass (`03-design.md`), within the ACs above:

- the column names and types, the shape of the text pick, and where it lives, so no reader can bypass it (the design proposes one new server file and one rule in the "public now" file);
- how the search match is built and what it costs; built as one uncorrelated set of matching product ids (`textMatchIdsSql`, `src/server/catalogue/product-text.ts`; search-page matches `products.id in (text ids union all exact-code ids)`), on read, with no stored column and no search index, which is R-8; the first per-product form passed PostgreSQL's JIT threshold on the with-car statements and was replaced (CR-1), and `tests/integration/search-plan-cost.test.ts` pins the plan cost;
- how a reason is added to the closed set of S2.5, and the one map entry the admin label file needs;
- whether the on-demand timing suites are run once at the end of T7.7.2 (recommended; the statement counts and ceilings of the cost tests do not change).

## Test plan

Unit and integration only. **No browser test is added and the e2e ceiling of 76 is untouched** (D-13). Test targets are the design's (`03-design.md` § Test targets); the tech lead and the build lane settle each one's interface and level. The test targets, and the behaviour each must cover:

| Target | ACs | Covers |
|---|---|---|
| 1. Guardrail sweep | 31, 2, 6, 7, 8, 18, 20 | text from a feed whose offer is not listed reaches no public reader and no search; cases (a) to (h); the planted markers; the real writers; the slug and canonical read unchanged in case (a). Integration, `tests/integration/text-source-sweep.test.ts`, backend, T7.7.2 |
| 2. Supplier rule | 1, 3, 4, 5, 19 | lowest offer number among listed text-bearing offers whatever the price or insert order; an unfilled offer is never a source; a blank description is absent, not borrowed; a collected product takes its collected text with the flag on. Integration, through the product reader and the category name sort, backend, T7.7.2 |
| 3. Offer text written once, filled once | 21, 22, 23, 24, 25, 26 | a new offer stores its row's text; the creating offer equals the product; an offer with no text is filled by the next import; a changed cell never changes or clears it; every eligibility case stores; no product row changes; no output change. Integration, through `importFeeds`, backend, T7.7.1 |
| 4. Migration backfill | 27, 28 | each confirmed creating offer gets its product's text; a joiner and a differing-time offer stay empty; no product row is written; a stored product reads as AC 28 says. Integration, the statements in a rolled-back transaction, backend, T7.7.1 |
| 5. The not-public reason | 29 | a product with listed offers and no text offer reads the new code and so do its offers; a product with a text offer reads none; a product with no listed offer reads its offer cause. Integration, through the admin products reader, backend, T7.7.2 |

Changes the design forces in existing tests and fixtures (not new targets):

- `tests/support/catalogue.ts` `insertOffer`: copies the product's title and description to the offer when the test passes neither, and an explicit `title` (`null` included, to build an unfilled offer) wins. Without it, every integration test that builds a public product through the helpers goes non-public (48 files use them).
- `tests/support/scale-fixtures.ts`: the raw offer inserts add the text, or the cost tests and timing suites list nothing.
- `tests/unit/visibility-reasons.test.ts`: the closed set goes from 17 to 18 codes.
- `tests/unit/seams.test.ts`: one new rule, that an offer's stored title and description may be named only in the schema, the importer, the "public now" rule and the one text-pick file, so no reader bypasses the pick. A guardrail protection, so a unit test.
- `tests/e2e/collected-public.spec.ts`: seed only, AC 33. `admin-categories.spec.ts` needs no change (its feed stays unapproved and its products stay non-public).
- Any integration test that shows an unmarked product public through collected offers alone (flag on) fails by design under AC 20. The design found none by reading; `npm run check` names one if it exists, and the build lane reports it.

Criteria that are **not test targets** and carry no test of their own (the acceptance review reads the code, the message file and the docs for them): AC 9 to 15, 17 and 19 are covered through targets 1 and 2, with no case of their own; AC 30 (copy), AC 33 (no new surface), AC 34 and AC 35 (docs). AC 16 and AC 32 are met by existing suites passing unchanged.

Notes for the build lane:

- The unit, integration and support test files do not read the clock (`CLAUDE.md` § Time in tests). The migration test sets creation times explicitly.
- Products and feeds are built with the support helpers (`importText`, `aFeedOf`, `stubLocalFlag`, `insertProduct`), not by editing rows, where the import can reach the state.
- No test touches a network, a feed URL or a real file outside the fixtures.

## Tickets

Ordered, contracts before consumers. Phases before the first ticket, dispatched by the orchestrator and not tickets: the owner approves this story with the migration and the supplier rule and rules R-1 to R-8 (the design pass and the UX pass are done). The tickets follow the design's lanes (`03-design.md` § Lanes): one build lane, backend, in two tickets; no frontend lane (no public type changes shape) and no test lane (every test rides with the code it tests). Docs at close. The issue numbers do not exist yet. No ticket instructs anyone to commit or to run a gate on its own work; the human runs the suite and commits, and the orchestrator dispatches the gates.

1. **T7.7.1 backend. Schema, migration and import write.** The two offer columns and the rule between them; migration `0012_offer_text` with its backfill (AC 27); the importer's write of an offer's text on insert and its fill-once on conflict, with the header comments updated (AC 21 to 26); the fixture changes in `tests/support/catalogue.ts` and `tests/support/scale-fixtures.ts`; test targets 3 and 4. The existing join tests of AC 32 stay as written. ACs 21 to 28, 32. Verification: `npm run db:up`, `npx vitest related <changed files> --run`, `npm run check`. Size M (proposed).
2. **T7.7.2 backend. The read side, the reason code and the sweep.** The "no text source" product rule and the text-source offer condition in the "public now" file; the one text-pick file; the product page, category, search and similar readers (AC 1 to 15, 18 to 20); the reason code, its map entry and its message-file line, per the owner's ruling on R-6 (AC 29, 30); `visibility-reasons.test.ts` and `seams.test.ts`; the seed change of `collected-public.spec.ts`; test targets 1, 2 and 5 (AC 31). Needs T7.7.1. Optionally, once at the end, `npm run test:timing`, both tables in the report (not a gate step). ACs 1 to 20, 29 to 31, 33. Verification: `npm run db:up`, `npx vitest related <changed files> --run`, `npm run test:e2e -- collected-public`, `npm run check`. Size L (proposed).
3. **T7.7.3 docs. The amendments in the same pull request.** Everything named in AC 34 and AC 35, reconciled from the actual diff at close-out, including the `pack_corrections` of the build lanes. Needs T7.7.1 and T7.7.2. ACs 34, 35. Size S (proposed).

## Notes for the human

What the approval covers, and each ruling still owed, with a recommendation. Everything else was ruled (D-1 to D-14) and is not reopened here.

- **R-1, the supplier rule (AC 3). Recommended: approve.** Among the product's listed offers that stored their text, the lowest offer number wins, and a collected feed's offers are left out of an unmarked product. It gives the creating feed's text whenever its offer is listed (outcome A), the same answer on every request, and the original text back on re-enable with no import. Rejected alternatives, from the design: the lowest feed number (a feed registered earlier that joins a product later would take the text of a product whose creator is fine); a stored pointer recomputed by the importer (a disabled feed's text would stay public until the next import, and the approval and hide writers would become writers of the product); the cheapest offer (the text would flip with price).
- **R-2, how a stored product's supplier is known (AC 27, 28). Recommended: approve.** The product's lowest-numbered offer, accepted when it was stored in the same import as the product. In the development database, 54 of 59 products are confirmed; 5 are not (ids 55 to 59, one offer each, made outside an import) and none is public. A product whose creating feed was deleted (S3.9) takes its next text from its earliest surviving offer's own row, never from the deleted feed. The rule assumes no code moves an offer to another product; a future merge or split (S7.5) must revisit it.
- **R-3, migration `0012_offer_text` (AC 27). Recommended: approve.** Two nullable offer columns, one rule, one backfill of confirmed creating offers; no product row written; no index. D-6 asked for the count of stored products taken off the site until the first import, and a large count to come back to the owner with the story: it is **0 in the development database (flag off and on) and 0 on a fresh public deploy**, so nothing returns on that ground. A database carried over from elsewhere is counted with the design's query before the move.
- **R-4, "no text source, not public" (AC 6). Recommended: approve.** D-6 ruled it; the design makes it one rule in the file that already holds "public now", so every reader, the sitemap, `/go` and every count follow it together, on the next request.
- **R-5, the local-only edge (AC 20). Recommended: approve.** An unmarked product whose only listed offers are collected (local flag on) leaves the local site. Before this story it showed there with the creating feed's text. It follows the wall (no collected text on a product that is public without the flag) and D-6; it is on the local stack only.
- **R-6, the reason line (AC 30). Recommended: the 217-character line of `04-ux.md`.** The shorter 144-character alternative is acceptable if the owner prefers it, at the cost that the collected case reads as a missing import that no import fixes. The design's first copy is not recommended (title only; "les falta"; no action). The choice moves one message-file line and nothing else.
- **R-7, no fill gate and no import line (AC 24, 26). Recommended: approve.** Offer text is the offer's own data, never written to a shared product, so it needs no S7.6-style eligibility test; the read rule decides who sees it. The import output and exit code do not change.
- **R-8, public search without the search index (AC 14). Recommended: approve.** The public match is built on read from the shown title and the stored brand, as one set of matching product ids (`textMatchIdsSql`), with no stored column and no search index. Built so; the first per-product form was replaced because it passed PostgreSQL's JIT threshold (CR-1). If it is ever slow, the fix is a stored search column on offers plus a change to the search migration's revert test, a separate story. Admin search keeps the stored title (D-12).
- **Approving the story is the owner's edit of `mvp.md`** § Product text and § Before going live (D-7), made by the docs lane at close-out. `CLAUDE.md` § Stack needs no edit.
- **A first import after this ships may change what a page shows, once.** By AC 22, a stored offer without text takes its text on the next ordinary import; a stored product whose creating feed is disabled and that has another offer shows that offer's text from then on (the issue's own case). D-6 asks the owner to run one import after migrating and before opening the site; on a fresh deploy the first import already stores text at creation, so the line is harmless there.
- **The admin and the public can show two titles** for a re-sourced product (D-12). **A slug can still carry words of a disabled feed's title** (D-4). Both accepted by the owner's rulings.
- **A brand's spelling or an oil attribute from a disabled feed can still show** (D-11). If the owner wants the brand's visible spelling re-sourced too, it is a second slice (it feeds the brand filter and the similar rule).
- **Two risks from the design, for the owner's eye:** every public statement gains one correlated condition and the text lookup per row, so the on-demand timing suites may move (statement counts do not); and public search loses its index (R-8).
- **Taken on trust, not opened by the drafting lane:** the design's development-database counts (59 products, 54 confirmed, 5 undecidable, D-6 count 0) and its file and line citations in the source tree; the e2e statements about `admin-categories.spec.ts` and the other specs; the length of the UX lines (217 and 144 characters). Opened: `mvp.md` lines 96 to 102 and the § Before going live heading; `0008` lines 108 to 126; `catalogue-file.md` lines 74, 77 and 79 (line 122 begins the demo-products paragraph, taken as the design cites it); `US-7.1` lines 19, 77, 84 and 185; `US-7.6` line 14.
- **Could not source:** the ticket issue numbers (none exist); the labels, parent and "blocks S9.1" link of #334 (the brief notes the S9.1 edge may point at a closed issue); no recorded decision on a slug redirect (D-4 leaves it out).
