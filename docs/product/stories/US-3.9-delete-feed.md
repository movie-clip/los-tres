# S3.9 Admin deletes a feed registered by mistake

Status: **approved by the owner 2026-12-03 (D-15), built on #474** (run `2026-12-03-s3-9-delete-feed`). The framing rulings D-1 to D-8 are the owner's "yes" (grill round 1); D-9 to D-13 are the assumptions listed in the brief, not objected to. AC 5 is read per D-19: a malformed feed id is answered as a failed delete that writes nothing and is never a server error. Board status follows the human's own move.
Epic: E3 (#11) · Priority: P2 · Size: to be set on the board
Issue: #380 · Tickets: to be filed as sub-issues of #380 by the orchestrator (T3.9.1 to T3.9.4 below)
Depends on: nothing open. S3.1 (admin feeds), S3.7 (catalogue-file feeds), S3.3 and decision 0018 (the removal flag), S12.2 (collected feeds) and S2.4 (hide) are shipped. No blocked-by.
Source: issue #380 (outline only); the recon, the framing brief and the rulings of run `2026-12-03-s3-9-delete-feed` (`01-recon.md`, `02-product.md`, `decisions.md` D-1 to D-13); `docs/product/stories/US-3.1-admin-feeds.md` (D-7, AC 32, AC 34, AC 35, AC 25) and `US-2.4-hide-products-offers.md` (the admin story shape); decisions 0009 and 0018; guardrails 1, 3 and 5.

## Standing constraints

These bind this story and everything built from it.

- **The rulings are fixed; this story states them and reopens none.** D-1: a feed with a recorded click is not deleted, it is disabled instead. D-2: no product is touched. D-3: shops and networks are out. D-4: nothing is recorded in a log or in the import output. D-5: a demo feed is not deleted. D-6: only a feed that is not approved is deleted.
- **No migration (D-1).** No foreign key changes: `clicks.offer_id` stays `NOT NULL` with `ON DELETE restrict`, and migration 0012 stays unused. The database restrict is the backstop for AC 17.
- **The click log is never touched.** No click row is inserted, updated or deleted by this story, so every recorded click stays countable by offer, shop and product (the owner's note; decision 0009).
- **Roles are enforced on the server (guardrail 3).** The delete is an admin action like every other and checks the role first.
- **A delete never publishes anything (guardrail 1).** Only a feed that is not approved can be deleted, so its offers were already off the site; no import, seed or delete path makes anything public.
- **No feed URL anywhere (guardrail 5; US-3.1 ACs 23 to 28).** The feed is named as the list already names it: by its shop and its host, or by its file name for a file feed. Nothing about the deletion goes to a log, and no URL, email or token appears in copy, logs or errors.
- **Local-only until S2.2.** The admin area is still password-only and is not deployed or reachable from the internet before S2.2 (#23) is done. *Note 2026-12-12: S2.2 is built, so sign-in now also asks for an authenticator code; the admin area is still not deployed before the go-live checklist in `docs/product/mvp.md` is done.*
- **Admin screens: function and guardrails only.** No phone-width check and no visual polish (the owner's standing rule for `/admin`).

## Open decisions

None. D-1 to D-8 are ruled, and D-9 to D-13 stand as assumed. Where a ruling lands is in § Notes for the human. A different answer on any of them changes only the ACs named there.

## Story

As an admin, I delete a feed I registered by mistake, from `/admin/tiendas`, after a confirmation that names the feed and says how many offers go with it, so that the wrong entry no longer stays in the admin or in the `import-feeds` output.

Today the admin can create and edit a feed and can disable it, and that is all: a feed registered with the wrong source type or the wrong file name stays in the list for good, and removing it takes a hand-written SQL statement on the database. After this story the admin removes it in two steps, disable then delete, with no developer. What may be deleted is deliberately narrow: a feed that is not a demo feed, is not approved, and has no recorded click on any of its offers. Anything else is refused with a reason and left untouched; for a feed that has earned clicks, disabling stays the removal.

## Scope

In:

- A delete action on a feed's row in `/admin/tiendas`, with a server role and origin check, and a confirmation step that names the feed and counts its offers.
- Refusal, with a reason and no change, for a feed that is approved, is demo, or has a click on any of its offers; the same refusal on the server for a forged or stale request.
- The removal, in one transaction, of the feed's offers (every offer row, removed ones included), its category mappings and its fitment rows, then the feed.
- A result shown once on the admin screen, with the feed's id and counts and no URL.
- The same rule for every kind of feed: affiliate, catalogue-file and collected-file (D-9).
- The deliberate changes to the guard tests that bound it: the no-delete rule of `tests/unit/seams.test.ts` narrowed to feeds, the closed writer lists, the pinned export list of `tests/integration/admin-routes.test.ts`, and the stale comment in `tests/e2e/admin-feeds.spec.ts`.
- Spanish copy in the `Admin.Sources` messages.

Out, nearest first (listed so a lane does not do them here):

- Deleting a shop or a network (D-3). The rule against it stays in force. A shop left with no feed stays.
- Deleting a product, a product left with no offer, or any change to a product's title, description, EAN or attributes. The product text that outlives a mistaken feed is #334, not this story (D-2).
- A log line, an audit table or record, or a line in the `import-feeds` output for a deletion (D-4).
- Undo, restore, soft delete, a flag on the feed, and bulk delete or delete by shop.
- Deleting or changing a click row, and any change to `clicks`, decision 0009 or a foreign key (D-1).
- Deleting a demo feed, or an approved feed, or any change to the seed (D-5, D-6).
- Deleting or changing a file in `catalogue-files/` or `collected-files/`.
- Any change to the sitemap or indexing rules, the importer's rules, matching, the category tree, the visibility rule, or the S2.3 approve and disable actions.
- Public pages and public components, and `docs/design/system.md` (the other network's work on #436 runs in the main checkout).
- Phone widths and visual polish of the admin screens.
- The technical contract: where the writer lives, action and function names and signatures, query shapes, how the confirmation count is read, how a click that lands mid-delete is detected (the tech lead's); the screen layout and the Spanish wording (the UX pass's).

## Acceptance criteria

"The admin" is a signed-in admin. A **deletable feed** is a feed that is not a demo feed, is not approved, and has no click row on any of its offers, counting offers flagged removed. A **refusal** is a message in Spanish that says why, with nothing written or changed, and an answer that is not a server error. "The rows of X" are the full database rows, compared before and after. Copy in these ACs is intent only; wording and layout are the UX pass's.

Access and safety (guardrail 3)

1. The delete action refuses a request with no session, a forged cookie, an expired cookie or a signed-out cookie, deletes nothing, and checks the role before it reads the submission or touches the database, including when called directly with a crafted request and not from the page.
2. An integration test fails if that role check is removed from the action or moved after its first read or write: it calls the action with each of the four bad cookies against a feed the delete would otherwise succeed on, with offers, category mappings and fitment rows, and asserts a redirect to sign-in, that the form is never read, and that the feed and all its rows are unchanged.
3. The delete action refuses a submission from another origin and has no effect.
4. A crafted submission cannot delete anything but the one feed it names, and extra fields are ignored: it cannot set a state that skips a refusal of ACs 7 to 9.
5. A feed id that is not well formed, or that names no feed, is refused and writes nothing. This includes a feed the same admin or a second admin has just deleted, so a repeated submission, a stale page and two simultaneous submissions end with the feed deleted once and the other answer a refusal, never a server error.

What may be deleted (D-1, D-5, D-6, D-9)

6. A deletable feed is deleted, whatever its source type (affiliate network, catalogue file or collected file), whether its shop is approved or not, and including a feed with no offers, no mappings and no fitment rows, for which the result states zero for each.
7. An approved feed is refused with a reason that says it must be disabled first, nothing is changed, and this holds on the server for a forged or stale request, not only through the page (D-6).
8. A demo feed is refused with a reason, nothing is changed, whether it is approved or not, and this holds on the server for a forged request (D-5). The feed's row offers no delete control.
9. A feed with at least one click row on any of its offers, including an offer flagged removed, is refused with a reason that says it has recorded clicks and can only be disabled, and nothing is changed (D-1).
10. When more than one refusal reason applies, the refusal states at least one of them and nothing is changed.
11. An approved feed's row offers no delete confirmation, and the page tells the admin that the feed must be disabled first.

What goes and what stays (D-2, D-3)

12. A deleted feed takes with it, and removes from the database, the feed itself, every one of its offer rows including those flagged removed, every one of its category mapping rows whether mapped or marked outside scope, and every one of its fitment rows.
13. The rows of every product are unchanged by a delete, including the hidden flag, the category, the title, the EAN, the five engine-oil attributes and the collected marker, and no product is deleted (D-2).
14. Every offer, category mapping and fitment row of another feed is unchanged, and so are the rows of every shop, every network and every click (D-3, D-1).
15. A product that is left with no offer stays in `/admin/productos` with the state it had, and is on no public surface, as a product with no offer already is.
16. The shop of the deleted feed stays, with its other feeds and its approval state unchanged; if that was its last feed the page shows the shop with no feed, and a shop's demo marker is re-derived from the feeds it has left by the existing rule (US-3.1 AC 35).
17. After a delete, a feed with the same shop and the same address or file name can be registered again, so the mistake can be corrected by registering the right entry.

All or nothing (D-11)

18. The removal is one transaction: if any part of it fails, including a database error part-way, the feed and all its offers, category mappings and fitment rows are all still there, the admin sees the existing admin error message, and the log line is a fixed line and an error code only.
19. If a click is recorded for one of the feed's offers after the delete was authorised and before it completes, the delete is refused as in AC 9, nothing is removed and the click row is kept, and the answer is not a server error.
20. If the feed is approved by another request after the confirmation and before the delete completes, the delete is refused as in AC 7 and nothing is changed.
21. This story adds no migration and changes no foreign key; `clicks.offer_id` stays `NOT NULL` with `ON DELETE restrict`, and the applied migrations still equal the journal.

The confirmation (A2)

22. The delete is reached from the feed's row on `/admin/tiendas` and needs a confirmation step, and no feed is deleted until the admin confirms; cancelling leaves every row as it was.
23. The confirmation names the feed as the list names it, by its shop and its host or file name and nothing more of its address, and says how many offers go with it.
24. The offer count of the confirmation counts every offer row of the feed, including offers flagged removed, so it can be higher than the offer count the list shows for the feed (decision 0018, S2.6).
25. The confirmation says the deletion cannot be undone.
26. The control's accessible name names the feed it deletes, as the approve and disable controls do, and the control and the confirmation are reachable and operable from the keyboard alone.

The result (D-4)

27. After a successful delete the screen says once that the feed was deleted, with the feed's id and the number of offers, category mappings and fitment rows removed, and the feed is no longer listed.
28. The counts in the result are of the rows the delete actually removed, so they may differ from the confirmation's offer count if the feed changed in between.
29. The result is not stored: it is not shown again on a reload of the page or on another request.
30. A refusal of ACs 7 to 9 and 19 to 20 is shown on the screen next to the feed's row when the feed is still listed, in words that say why.

Nothing recorded (D-4, guardrail 5)

31. A successful delete writes nothing to any log or console output.
32. A refused or failed delete writes at most the fixed line and code the other source actions write (`admin-sources:` and a code), with no id, no URL, no shop name, no count and no email.
33. No table, row or file records that a feed was deleted; the result of AC 27 is shown on the screen and kept nowhere.
34. After a delete, `import-feeds` prints no line for the feed and its counts and exit code are those of the feeds that remain; `import-feeds --feed <id>` of the deleted id prints the line it prints today for an unregistered id.
35. No admin page's HTML, no data sent to a client component, no form field, no action response and no redirect target of this story contains a feed URL beyond the host or file name the list shows, or any part of an API key (US-3.1 ACs 23 to 25). A test that plants a recognisable key in a feed URL finds it nowhere in the captured output or in a page, for a success, a refusal and a failure.

Collected and file feeds (D-9)

36. A collected-file feed follows the same rules as any feed: it is deleted when it is deletable, and the products it created keep their collected marker and stay off every public page.
37. Deleting a catalogue-file or a collected-file feed never reads, writes, renames or removes a file in `catalogue-files/` or `collected-files/`.

Public site unaffected (guardrail 1)

38. A delete makes nothing public: no page, search result, count, sitemap entry or `/go` answer appears or gains content because of it, and this story changes no sitemap, indexing or visibility rule.
39. A delete leaves the approvals and the hidden flags of all other feeds, shops, products and offers as they were, and a delete cannot be made to approve or un-hide anything.

Guards in the test suite (deliberate changes, bounded)

40. `tests/unit/seams.test.ts` narrows its rule against deleting from the shops, feeds and networks tables so that deleting from `feeds` is allowed in one named writer file and nowhere else, and deleting from `shops` or `networks` still fails in every file. The rule is not vacuous: the test finds the writer and fails if it is gone or if it deletes a shop or a network, and offender fixtures show each part of the rule can fail.
41. `tests/unit/seams.test.ts` amends the closed writer lists for offers, fitments and feed category mappings to let that one writer delete rows and no more: it may not insert or update any of the three, and every other file that writes them fails as it does today. The rule that no file updates or deletes clicks stays as it is and applies to the new writer too.
42. `tests/integration/admin-routes.test.ts` replaces its list of the eight exports of the shops and feeds actions file with the full set including the new action, and keeps asserting that every server action calls the role check first and acts on its refusal, so an action added later and not named fails it.
43. The comment in `tests/e2e/admin-feeds.spec.ts` that says there is no delete verb, and any comment or documentation line in the code that says feeds cannot be deleted, is corrected.

The browser-test ceiling

44. The number of browser tests stays at or below 76, the `Total` line of `npx playwright test --list` (0006 rule 16), and this story adds none.
45. Journey J9 in `tests/e2e/admin-feeds.spec.ts`, which registers a network, a shop and a feed and disables them again, is extended to end by deleting the feed it made: the confirmation names the feed and counts zero offers, the result shows the feed's id and zero counts, the feed is gone from `/admin/tiendas` after a reload, and the public pages it already compares are unchanged.

The page and its copy

46. All visible text this story adds comes from the es-ES message files, in the `Admin.Sources` section kept apart from the public sections, with no inline user-facing strings, and the existing copy checks over admin text still pass.
47. No text this story adds says or implies that deleting a feed makes anything appear on the public site, or that disabling a feed deletes it, and the words for delete and disable are used for those two actions only.

## Left to the tech lead

Decided in the design pass, within the ACs above, and recorded there:

- the contract: whether the delete writer lives in the existing sources writer or beside it, the action's name and the result's shape (AC 27 to 30), and how a refusal and a failure are told apart in the response;
- how the checks and the removal are made one all-or-nothing write (ACs 18 to 20), including how a click that lands between them is caught and answered as the same refusal as AC 9;
- how the confirmation's offer count, which includes removed offers, is read, and whether it travels with the page or is read when the admin asks to delete (AC 24);
- which file the closed lists of ACs 40 and 41 name, and the exact edit of each rule;
- whether the three guard-test changes sit in the backend ticket, as in S3.1 and S2.4, or in the test ticket, given that the gate fails until they are made.

Left to the UX pass (direction: changed, since an existing admin screen gains a control; function and guardrails only): where the control sits on a feed row, how the confirmation reads and which words name the feed, the wording of the refusals (ACs 7 to 9, 19, 20) and the result, how an approved feed's row says "disable first" (AC 11), and how the result is shown once.

## Test plan

Test files and names are the test lane's after the tech lead's design. Coverage required, by behaviour and by level. Browser tests stay at 76 and none is added (AC 44).

**Unit (`npm run test:unit`, no database)**

| ACs | Check |
|---|---|
| 40, 41 | `tests/unit/seams.test.ts`: the feeds rule narrowed to one named writer and still failing for shops, networks and any other file; the offers, fitments and mappings lists letting that writer delete only; the clicks rule unchanged; each rule shown to fail on an inline offender fixture, and the writer found so the rules are not vacuous |
| 46, 47 | `tests/unit/admin-copy.test.ts` and `tests/unit/messages.test.ts`, extended for the new keys: all text from the message file, no sentence that promises publication, no URL placeholder |
| 34 | `tests/unit/import-feeds-cli.test.ts`, as it is: the line for an unregistered `--feed` id is unchanged |
| 23, 24 | `tests/unit/sources-page-counts.test.ts` only if the design reads the count in the page's own code; the count rule itself is an integration check |

**Integration (`npm run test:integration`, the database), in the pattern of `tests/integration/admin-source-actions.test.ts`, `admin-source-writers.test.ts`, `admin-source-pages.test.ts`, `admin-logs.test.ts` and `admin-source-privacy.test.ts`, with the support in `tests/support/admin.ts`**

| ACs | Check |
|---|---|
| 1 to 3 | the action as the role-and-origin matrix of the existing source actions: no, forged, expired and signed-out cookie, and a cross-origin submission, each redirecting or refusing with the form never read and a snapshot of feeds, offers, mappings, fitments and clicks unchanged. The fixture is a feed the delete would succeed on, with all four kinds of row, so the test fails the moment the role check is removed (AC 2) |
| 4, 5 | a crafted extra field; a malformed id; a missing id; a feed deleted twice, in sequence and two at once |
| 6 | a deletable feed of each source type, under an approved and an unapproved shop; a feed with no rows at all, with zeros in the result |
| 7 to 11 | an approved feed refused, a demo feed refused (approved and not), a feed with a click on a live offer and a feed with a click only on a removed offer refused, a feed meeting two reasons refused, each with every row compared before and after; the click rows never changed |
| 12 to 17 | the removed set (feed, every offer including removed, mappings mapped and outside scope, fitments) and the kept set compared as full rows: products (including hidden, categorised, collected), another feed's offers, mappings and fitments, shops, networks, clicks; a product left with no offer still listed in the admin product list and absent from the public page; the shop's demo marker re-derived; the same address registered again |
| 18 to 21 | a failure injected part-way leaving every row in place and the log holding a code only; a click inserted between the check and the delete giving the AC 9 refusal with the click kept; an approval landing in between giving the AC 7 refusal; the applied migration count equal to the journal (`tests/integration/migrations.test.ts`, unchanged) |
| 22 to 26, 30 | the page: the control on a non-demo, not approved feed; none on a demo feed; an approved feed's row says disable first; the confirmation naming the feed and counting every offer row including removed, higher than the list's own count; the accessible name |
| 27 to 29 | the result's id and counts; counts of what was removed; not shown on a second render |
| 31 to 35 | in the pattern of `admin-logs.test.ts` and `admin-source-privacy.test.ts`: success writes nothing; a refusal and a failure write only a fixed line and a code; a planted key in a feed URL, a planted shop name and a planted id absent from the captured output, the rendered page, the data sent to client components and every action response, for success, refusal and failure; no new table; an import after a delete printing no line for the feed |
| 36, 37 | a collected feed with the local flag on and off; the file in `collected-files/` and `catalogue-files/` untouched |
| 38, 39 | the public readers (product page, a category page, search, sitemap files, `/go`) and the approval and hidden flags the same before and after |
| 42 | `tests/integration/admin-routes.test.ts`: the full export set including the new action, every action guarded first |

**End to end (`npm run test:e2e`, the Compose stack)**

| ACs | Check |
|---|---|
| 43, 44, 45 | `tests/e2e/admin-feeds.spec.ts`, journey J9 (0006 rule 12) extended, not a new test: after the feed is disabled, delete it behind the confirmation; the confirmation names the feed with zero offers; the result shows its id and zero counts; it is gone after a reload; the sitemap and demo product page compare as before. The stale comment is corrected. The `Total` of `npx playwright test --list` stays 76 |

Notes for the test lane:

- The refusals, the race and the role check are integration tests, not browser tests, so the ceiling costs nothing.
- The e2e deletes only the feed J9 created, which is an e2e-only, not approved, non-demo feed with no offers; it never touches a demo feed (the seed would put it back and other specs read the demo rows).
- Ids are not stable constants in tests; read the feed id from the page or the database.

Existing tests this story reviews and changes by design, not loosens: `tests/unit/seams.test.ts` (ACs 40 and 41), `tests/integration/admin-routes.test.ts` (AC 42), the comment of `tests/e2e/admin-feeds.spec.ts` and its J9 (ACs 43 and 45), and `tests/unit/messages.test.ts` and `tests/unit/admin-copy.test.ts` for the new copy.

## Tickets

Ordered, contracts before consumers. Phases before the first ticket, dispatched by the orchestrator and not tickets: the human approves this story; a UX pass (direction: changed) fixes the control, the confirmation, the refusals and the copy; a design pass (tech lead) fixes the contract. The design pass may merge, split or rename the tickets. No ticket instructs anyone to commit or to run a gate on its own work; the human runs the suite and commits, and the orchestrator dispatches the gates. The orchestrator files each as a sub-issue of #380.

1. **T3.9.1 backend. The delete writer and action, the refusals and the all-or-nothing removal.** The server role and origin check on the action; the refusals for approved, demo, clicked, missing and malformed feeds; the removal of the feed's offers, category mappings and fitment rows and then the feed in one transaction, with a click or an approval landing mid-delete answered as the same refusal; the result's ids and counts; the confirmation's count of every offer row; logging that writes nothing on success and a code only otherwise; no migration. With the deliberate guard-test changes that bound it, as in S3.1 and S2.4 (ACs 40 to 42), if the design keeps them in this ticket. ACs 1, 3 to 21, 27 to 29, 31 to 35, 36 to 39, 40 to 42.
2. **T3.9.2 frontend. The delete control, the confirmation, the refusal and result messages and the copy.** On a feed's row in `/admin/tiendas`: the control (none on a demo feed), the "disable first" note on an approved feed, the confirmation that names the feed and counts its offers, the refusal and result messages, labels and accessible names, the new copy in `Admin.Sources`. Needs T3.9.1 and the UX pass. ACs 8 (the control), 11, 22 to 26, 27 and 30 (the display), 46, 47.
3. **T3.9.3 test. The role-check test, the integration matrix, the privacy and log checks, and J9 extended.** The coverage of the test plan not already carried by T3.9.1 and T3.9.2: the role-check test of AC 2, the refusal and race cases, the kept-and-removed comparison, the page and copy checks, the log and privacy checks, the unit and integration pins, and journey J9 extended with the comment corrected, with no new browser test. Needs T3.9.1 and T3.9.2. Every AC; coverage per the test plan.
4. **T3.9.4 docs. Close-out reconciliation (D-7).** Reconciled from the actual diff by the docs lane; see § Docs to reconcile at close-out. Needs T3.9.1 to T3.9.3.

## Docs to reconcile at close-out

Listed for the docs lane, which reconciles from the actual diff (D-7). None is made by this story's drafting.

- `docs/product/stories/US-3.1-admin-feeds.md`: D-7 (line 52, "Delete of any shop, feed or network"), line 36 ("Because there is no delete (D-7)"), AC 32 (line 111) and AC 34 (line 113) amended to say that shops and networks cannot be deleted and a feed can be deleted only by S3.9 under its rules. The ACs of S3.1 otherwise stay as approved.
- `docs/product/mvp.md` line 160 ("no delete (disable is the only removal)"): amended for feeds only, with a sentence that an admin deletes a feed that is not approved, not demo and has no recorded click, and that shops and networks cannot be deleted.
- `docs/decisions/0006-quality-gate.md` § journeys, the J9 row (line 258): the journey now ends with a feed delete.
- `CLAUDE.md`: no line says feeds are never deleted; a sentence in the catalogue-file steps, that a feed registered by mistake is disabled and then deleted, only if the docs lane judges the section the place for it.
- `docs/feeds/catalogue-file.md`: the same sentence for a mistaken file feed, if the docs lane judges it useful.
- `agentic/capabilities/backend.md` line 34 ("insert and update, no delete anywhere") and the testing pack's closed-writer-list text: through `pack_corrections` at close-out, for the one feed-delete writer.
- `messages/es-ES.json` admin section: the new copy, from the UX pass.
- This story file is not an index and is not edited by the docs lane except for its status.

## Notes for the human

- **Where the rulings land.** D-1 (clicks block the delete, no migration): ACs 9, 19, 21 and the Standing constraints. D-2 (products untouched): ACs 13, 15. D-3 (shops and networks out): ACs 14, 16, 40. D-4 (no log, no import output, result shown once): ACs 27 to 29, 31 to 34. D-5 (demo feeds refused): AC 8. D-6 (only a not approved feed): ACs 7, 11, 20. D-7 (docs amendment at close-out): T3.9.4. D-8 (framing go): this story. D-9 (collected feeds, same rule): ACs 6, 36, 37. D-10 (the count includes removed offers): AC 24. D-11 (one transaction, mid-delete click is the same refusal): ACs 18 to 20. D-12 (Spanish copy in `Admin.Sources`, no URL): ACs 23, 35, 46. D-13 (browser tests stay at 76, role check has a failing-if-removed test): ACs 2, 44, 45.
- **A feed that has earned clicks can never be deleted** (D-1). The admin disables it and it stays in the list. This is the cost of keeping every click countable without a migration.
- **The mistaken feed's product text can outlive it** (D-2, #334). If the corrected feed is imported later, its rows join the old product by EAN or brand and part number and the old text stays, because the first row wins. That is not fixed here.
- **A deletion leaves no trail** (D-4). With one admin, no audit table and no log line, the only evidence is a gap in the feed ids.
- **A shop with no feed is not demo.** A shop is marked demo only when it has a feed and all its feeds are demo, so deleting the one non-demo feed of a shop that also has demo feeds makes the shop read as demo again, by the existing derivation (AC 16).
- **The "removes its offers, mappings and fitments" of the issue is not automatic.** Every foreign key in the commerce tables is `restrict`, so the removal is explicit and ordered in code (recon § Foreign keys); that is a design matter, not an AC.
