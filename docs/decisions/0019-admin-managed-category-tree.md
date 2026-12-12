# 0019 — Admin-managed category tree

Status: accepted, 2026-12-04, by the owner. It replaces
[0015](0015-fixed-category-tree-from-migrate.md) (fixed category tree created by
migrate, from code), which is superseded. Source: the owner's
ten rulings of 2026-12-04 on issue #542 (story S18.1, epic #546). The story is
`docs/product/stories/US-18.1-admin-category-tree.md`.

## Decision

- **The tree is data, managed by the admin.** The admin creates, renames,
  reorders, moves and removes categories on an admin screen, with no code
  change. This reverses 0015's "the category tree is fixed and defined once, in
  code", and the S4.1 tree editor that 0015 replaced is, in this form, back.
- **Two levels, exactly.** A *group* holds only categories; a *category* holds
  products. Products go only into categories. A group cannot be put inside a
  group, and a category cannot become a group while it holds products.
- **The address comes from the name, once.** The name gives the address
  (`/categoria/<slug>`) at creation: "Pastillas de freno" gives
  `/categoria/pastillas-de-freno`. It never changes on a rename or a move, and
  the admin cannot type one. This replaces 0015's "the slugs are frozen,
  changing one is a new decision": a slug is still never changed, but it is now
  made from the name when the category is created, and not written in code.
- **A clash is refused.** A name whose address already exists is refused with a
  message and the admin picks another name. There is no automatic suffix, so no
  two categories or groups share a name, even in different groups. A name is 1
  to 60 characters after trim.
- **Removal is allowed only for an unused category:** no product at all, public
  or not, no feed-category mapping pointing at it, and no children. Its address
  then answers not found, with no redirect.
- **A category or group with no public product has no public page.** Its
  address answers not found, and it is on no public page and no sitemap, until
  it has one. A group counts the public products of its categories. A filter or
  a selected car that leaves no result is not this case: that page stays as it
  is. This replaces today's answer, a normal 200 page that says the category
  has no products yet.
- **The six rows of 0015 become data.** `mantenimiento-del-coche` and its five
  children are created only when the database holds no category. After that the
  start-up never creates, renames, reorders, moves or restores any category, so
  an admin's change stays. Their addresses do not change. This replaces 0015's
  "`runMigrations` calls `ensureFixedCategoryTree`, which upserts the six rows
  on every migrate path". The vehicle list stays an upsert in code, untouched
  by this decision.
- **An import never creates a category.** The importer, matching and the seed
  assign no category of their own making: a product gets its category only
  through a feed-category mapping, as today.
- **Engine oil is protected while its filters depend on its slug.** The
  category with the address `aceite-de-motor` can be renamed, moved and
  reordered, and cannot be removed, until the engine-oil setting (#545) frees
  the filters from the slug.
  *Amended 2026-12-05 (S18.4, #545, owner ruling D-5 of run
  `2026-12-05-545-filter-set`): the protection is gone. Each category now
  carries a filter set, "none" or "engine oil", chosen by the admin on
  `/admin/arbol` from a list held in code; the engine-oil filters, tags,
  per-litre sort, product card and similar-products order follow that setting,
  and no code compares a category's address with `aceite-de-motor`. The
  category that has "engine oil" is removed by the one rule above, like any
  other. The text above is kept as the record of 2026-12-04.*
  *Amended 2026-12-12 (S19.8, #582, owner ruling D-8 of run
  `2026-12-11-582-oil-change-kit`, with D-17): one recorded exception to the
  spirit of the amendment above. The five parts of the home's oil-change block
  are found by the five starting addresses (`aceite-de-motor`,
  `filtros-de-aceite`, `filtros-de-aire`, `filtros-de-combustible`,
  `filtros-de-habitaculo`), held as data in one constant in code
  (`src/server/catalogue/oil-change-parts.ts`), the fourth place the S18.4 guard
  in `tests/unit/seams.test.ts` allows to name the engine-oil address. The
  constant only finds the five parts: the part names are fixed in the message
  file and the part drawings are chosen by the constant's own keys, so an admin
  rename or move changes neither; a category the admin removes leaves its part
  with no product; a category made later with the same address is read again.
  The rules of this decision are unchanged. The way out, if an admin renames a
  part's category to another meaning or the owner wants a sixth part, is an
  admin setting per category for its part in the oil change, kept as a Backlog
  idea.*
- **Writers of a category are bounded.** Which source files may insert, update
  or delete a category is a closed, named list that a test enforces, changed
  in the same story as the writer it names (S18.1). The list is the tree's
  admin writer and the start-up step.
- **What stays from 0015.** Migration `0004_retire_legacy_demo_categories` is
  history and stays as written. The demo seed's rule that it creates no
  category stays, unless the design pass of S18.1 finds it cannot and brings
  that back to the owner.

## Why

- Catalogue growth ("Pastillas de freno" and what follows) should not need a
  code change and a deploy; 0015 made every name, position and new category a
  code change on purpose, for a tree that was expected to stay at six rows.
- An admin edit is only an edit if the next start leaves it alone. 0015's
  upsert on every migrate overwrites a hand edit by design, so the editor and
  that upsert cannot both stand; 0015 itself said an editor "has to account
  for this".
- An address that never changes keeps links, the sitemap and search results
  valid without a redirect table. Making the address from the name, not typed,
  keeps one rule for every category and no mistyped address.
- An empty category page is a dead end for a visitor and a thin page for a
  search engine. Not found is the answer an unknown address already gets, with
  no new state to maintain. A filter that leaves no result is different: the
  category does have products, and the visitor can change the filter.
- Two levels, exactly, match the site's two-level browsing (a group page and its
  category pages) and keep the public tree readers as they are.

## Consequences

- `src/db/category-tree.ts` no longer rewrites the six rows. The step that runs
  from `runMigrations`, `ensureStartingCategoryTree`, creates them only on an
  empty `categories` table, in one transaction under the table lock every tree
  writer takes, and only inserts. `FIXED_CATEGORY_TREE` stays exported as the
  starting data. The demo seed throws only on an empty `categories` table
  (`seed: category tree missing; run migrate first`) and skips, uncounted, a
  demo mapping whose category the admin removed.
- The mapping screen at `/admin/categorias` reads the tree: its targets are
  the categories (the second level, never a group), and the writer checks the
  same on the server, so a category an admin creates can receive products
  (S18.1, owner ruling 2026-12-04). Creating a category from the mapping
  screen was #543 and is built (S18.2): the save creates the category through
  `createCategoryInTransaction` in `src/server/admin/category-tree.ts`, still
  the only writer of `categories` besides the start step, inside the mapping's
  own transaction. A factual note, not a new decision. The engine-oil setting
  is #545 (S18.4, built 2026-12-05): see the amendment under the engine-oil
  protection above.
- After S18.1 a second group can exist. The home page reads the first group
  only, until #544 changes it; the home page is correct for several groups only
  after #544. *Amended 2026-12-10 (#601): the home page shows every group since
  #544 and #577 (one Department card per group that holds a public product);
  the sentences above are kept as the record of 2026-12-04.*
- An existing category with no public product, such as the demo category
  `filtros-de-combustible`, changes from a normal page to not found. No
  address changes and no redirect is added.
- The tests that pin the fixed tree (the constant, the upsert that restores a
  hand edit, the empty-category answer) are changed by design in S18.1, never
  loosened.
- The documents that say the tree is fixed (`CLAUDE.md`, `docs/product/mvp.md`,
  the packs, and the stories that mention it) are reconciled by the docs lane at
  close-out; `docs/product/mvp.md` is amended with this decision, approved by
  the owner on 2026-12-04.
