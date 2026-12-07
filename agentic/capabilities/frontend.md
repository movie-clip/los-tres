# Capability pack: frontend — project `los-tres`

For the `frontend` lane (`engineer`). The public catalogue (search, category and
product pages) and the admin area.

Slice A set the layout and i18n conventions below. Conventions for later
screens are written here by the slice that adds them, through
`pack_corrections`.

---

## Index

Read this block first. You are not expected to read this file end to end — read
what your order touches. Reading one extra section is cheap; acting on a
convention you never read is not.

**Always read:** **Before the stack is recorded** · **Layout** · **Next.js and i18n** · **Guardrails, in code terms** · **Definition of done for this lane**

| Section | Read it when |
|---|---|
| Spanish market conventions | your order adds user-facing copy, prices or dates |

**Tests.** A lane that owes tests (the test targets its order names, or those
picked by `PROTOCOL.md` § 2) or adds, edits or removes any test file reads the testing pack's `## Index` (`testing.md`)
and the topic sections its "read it when" rows select, writes the tests of its
test targets before the code, and calls `mattpocock-skills:tdd` when it writes
them (0006 amendment 2026-12-04).

---

## Before the stack is recorded

The stack is recorded in `CLAUDE.md` § Stack. Report `BLOCKED` if the tech-lead plan names no directory or file for what you are asked to build, or if it needs a framework or package-manager choice no recorded decision covers (`project.md` § Building before the stack exists).

## Layout

UI under `src/app` (pages), `src/components`, `src/i18n` (`locale.ts`, `request.ts`), `messages/es-ES.json`, `src/app/globals.css` (CSS Modules, owner ruling 2026-10-17, `docs/decisions/0011`: co-located `*.module.css`; `globals.css` keeps the reset and the CSS custom properties; add no new global classes). Public pages under `src/app/(public)/`, admin under `src/app/admin/`. A component never imports `src/db`, `src/server` or `src/config`, with one named exception that takes precedence over the `src/server` ban for that file only: `JsonLd.tsx` imports `serializeJsonLd` and `type ProductJsonLd` from `src/server/catalogue/product-jsonld.ts` (a pure module, no `server-only`; ruled in the S6.1 run, decision D-2). Every other component receives finished strings: the layout or page reads configuration and passes it down as a prop. A page (`page.tsx`) is a server component and may import `src/server` read functions, `formatEuroCents`, `formatVolumeMl` (`src/server/category-attributes.ts`, pure) and `goPath` (`src/server/clicks/go-path.ts`); it never imports `src/db`.

`src/components/CategoryIllustration.tsx` owns the six inline SVGs (the five and the generic nut, S18.3), painted by classes of its module (tokens only). `toIllustrationKey(slug)` is the only slug-to-drawing mapping, and it is total: `GENERIC_ILLUSTRATION` (`'generic'`) for every slug but the five, never null. Every svg carries `data-illustration="<key>"` for tests. `ProductCard`, `ProductHero` and `ImagePlaceholder` take `IllustrationKey`, not null, and always draw. `ProductCard` always renders the `aria-hidden` `card-tile`. The product-page label is `t(illustrationLabelKey(key))`: `Product.imageByCategory.<slug>` or `Product.imageGeneric`. `Product.imagePlaceholder` is retired.

A page that branches its markup keeps the existing children at the same tree positions (sibling conditionals, not a new fragment), or React useId values after them change (S18.3: HomeSteps ids).

A link whose chevron must not wrap alone draws it on the count's own ::after inside an inline-flex nowrap span (home `.allCount`, CR-2).

`robots.ts` sits at `src/app/` root with `force-dynamic` and never names the user-agent identifier (omit the rules `userAgent` key; Next writes the wildcard group). Pages build metadata with `pageSeo(getPublicOrigin(), productPath|categoryPath(...), indexable)` from `src/server/catalogue`, never inline `/producto/` or `/categoria/` templates.

Listing components: `ProductCard`, `ProductGrid`, `Pagination`, `CategoryEmpty` (`homeLabel` optional: no link when omitted; optional action `{href,label}`: a secondary-button anchor for a way out other than home; optional `secondAction` for the two-action all-left-out card, and `testId` on an action), `FitMark` (`kind`, `label`, `id`; `fitMarkKind` maps a fit group to a mark), `ListingGroup` (section named by its h2, optional help; `groupRuns` splits a card list into runs of one group), `ListingNote` (`role=note`, composes the `DemoNotice` look), all in `src/components`; `ProductCard` takes optional `fit` and `headingLevel` (3 inside a group), `CategorySort` (client; GET form; button in server markup, removed after mount when select equals `selected`; rules in pure `sort-commit.ts`; commit by `form.requestSubmit()`; optional `applyHint`; option values are the public URL values), `CategoryResultsPanel` (slots: count, sort; S11.4, S17.1), `HomeDepartments` (props `labelledBy`, `departments: HomeDepartment[]`; `ul` `home-catalogue`, `li` `home-department`, the head link `home-department-link` holding an h3, the count `home-department-count`, the chips `home-department-chip` in a `ul` named by `chipsLabel`; always the generic drawing; S19.3), `SearchForm` (variants hero, page, header; replaces `HomeSearch`; ids and test ids per variant; button and field share a row with grow 1 against 1000 so a wrapped button takes the full line; the hero variant draws an `aria-hidden` magnifier span first in `.row` (a `clip-path` path, evenodd, `--color-muted`) and hides its label visually, the page and header variants are unchanged, S19.3), `SiteHeader` (styles in `SiteHeader.module.css`; it puts the car control in row 1 (`.carInline`, last item) when no car is selected and in row 2 (`.carRow`) when one is; the no-car control is a 44 x 44 CSS-drawn glyph button from 22rem to below 40rem, glyph plus words from 40rem and below 22rem; with no car, from 22rem to 24.37rem the trailing group is forced to row 2 (`.trailing:has(> .carInline)` basis 100%); header field basis 4.625rem (74 px); the header search field's inline padding is `--space-1` (8 px) below 40rem, so the placeholder "Buscar" (46.1 px) fits the 80 px field at 390; the name square's margin is `--space-0` at every width, and below 40rem the trailing group's column gap is `--space-0`, so the no-car row holds at 390 px (issue 399)), `SiteFooter`, `DemoNotice` (`p role=note`, first child of main), `LegalText` (42rem column plus `LegalTitle`/`LegalHeading`/`LegalParagraph`/`LegalList`/`LegalItem` and `legalRichTags`) in `src/components` (display strings only); legal page bodies live in a sibling `content.tsx` taking `{ t, siteName, owner }`; page-level styles in a `page.module.css` beside the `page.tsx`.

`CategoryFilters` (S15.5, S17.1): one `CategoryFiltersView` built by `filtersView` in `category-filter-copy.ts`, brand its first group (key `brand`); null means no panel. `FilterBar` (native details, below 64rem), `FilterColumn` (aside named by its h2, from 64rem) and `FilterStrip` render it, with `FilterNote`; groups are drawn once by `FilterGroupList`. Each `FilterGroupView` carries `visible: {bar, column}` (brand 6/6, attributes 8/6); `FilterGroupList` reads it and never branches on the group key. No group has an "all" option. A group with `noOptions` set (no option and no selection, D-1) draws `p data-testid=filter-group-empty` with `Category.filterNoOptions` in place of its `ul`; the group div and label stay (AC 35).

A chip list with an overflow control splits with `splitOverflow(items, visible)` from `CategoryFilters.tsx` (one hidden item is drawn in the row; no control reads "(1)"); the brand list now uses it through `FilterGroupList` (`VISIBLE_BRAND_OPTIONS` 6), and the 2 and 8 brand constants are gone.

The chip classes (group, label, list, chip, selected, check, name, count, more, details, summary, chevron) live in `CategoryFilters.module.css`; a chip reused elsewhere composes them from there.

`FilterStrip` (S17.1): the strip, first child of `.results`, outside the bar at every width; null with no selection; holds the remove chips and the only "Quitar todos".

The category page draws `.withFilters` (the 64rem grid with the column) whenever `filtersView` returns a view, so on every category with a panel (D-5), not only aceite-de-motor; the bar sits before the wrapper, and `.results` holds the strip, the results card, the note, the listing and the pagination.

A note in the neutral notice tint composes `note` from `ListingNote.module.css` and sets the tint under `:global(.page) .note` (0,2,0), so it wins over the composed accent whatever the sheet order.

A list row (`ProductCard`) is a grid of its two wrappers, `.head` and `.footer`; the 40rem four-column row is `.head` (box, text) beside `.footer` (a 6.5rem chip and 8rem price grid); never `display: contents` (issue 399).

A row state that follows a child (the best-price band) is a `:has()` selector on the row, not a second class set in TSX, so the band and the tag cannot disagree (issue 399).

A page module places a child component's root by element (`> form`), and keys a layout on its presence with `:has(> form)`, since it cannot name the child module's class (issue 399); the home module has no example of it.

The home hero (S19.3) is a centred one-column grid on the canvas (`.heroInner`): notice, h1 with its amber `::after` bar, `p.subline` (`home-subline`), the hero `SearchForm`, `HomeCarAction`; no band, no aside.

A second car control on a page (`HomeCarAction`, S17.4) is not a `role="group"` named "Tu coche" (the header's stays the only one), uses `home-` test ids, and picks through `pickCar` from `car-pick.ts`; the header's focus effect stays in `CarControl`. S19.3: no visible label and no browse link; props `car`, `options`, `links`, `strings {select, change, changeLabel, hint, dialog}`.

`getCarControlProps()` (React `cache()`, `src/app/PublicChrome.tsx`) is the one builder of the car control's props; a page that needs car strings, links or picker options reads it and never rebuilds them.

A page module's link look is reusable from a component by `composes: allLink from '../app/(public)/page.module.css'` (`HomeSteps`).

`SubcategoryLinks` (props `label`, `links: {key,href,name}[]`; `nav` aria-labelledby a visible block `span`, id `subcategory-links-label`; testids `subcategory-links` / `subcategory-link`; null for none; root category page only, between the title block and `CategoryResultsPanel`; S4.3). The category page reads the root's children with `getPublicSubcategories` inside its translations `Promise.all`, only when `ancestors` is empty (a category with no public product has no page, so no state is excluded, S18.1); a unit test rendering that page mocks `@/server/catalogue/category-tree`.

Product page fit (S5.9): the page loads the `Fit`, `ProductFit` and `CarPicker` namespaces and builds every finished string and href. `FitBanner` (props `kind`, `text`, `help`, `link`; server component; `role=note` on a `div`, `data-testid` `fit-banner` with `data-fit` fits, no-fit, unknown or unchecked, and `fit-banner-link`) sits between `ProductHero` and `OfferList` when `ProductFit.banner` is not null. The page passes `help` only for unknown and `link` only for no-fit (`withCar(categoryPath(product.categorySlug), car.vehicle.slug)`); the link composes `home` from `CategoryEmpty.module.css`, and a two-class selector `.banner .link` overrides the composed padding. `VehicleList` (props `heading`, `help`, `rows: VehicleListRow[]`, `yourCarLabel`, `moreLabel` (string or null), `fewerLabel`; server component, no script; testids `vehicle-list`, `vehicle-list-row`, `vehicle-list-your-car`, `vehicle-list-more`, `vehicle-list-toggle`) sits between `OfferList` and `ProductDescription` when the row list is not empty. The page builds each row (`groupName` from `ProductFit.groupName` trimmed, `detail` from `CarPicker.engineDetail`, `years`, `yearsOngoing`, `href` `withCar(categoryPath(product.categorySlug), vehicle.slug)`, `isSelectedCar` by slug) and passes `moreLabel` only when rows exceed `VEHICLE_LIST_VISIBLE`; `splitVehicleRows` in `vehicle-list-groups.ts` (pure; `VehicleListRow` is defined there and re-exported by `VehicleList.tsx`) splits by vehicle count, a straddling group in both halves. Tile links carry `rel="nofollow"` and are the one internal link whose `coche` is not the selected car. A visually hidden span is position absolute, 1px, margin -1px, overflow hidden, `clip-path: inset(50%)`, nowrap (`CarControl.module.css .words`, `VehicleList.module.css .hidden`); a visually hidden twin (spoken text beside an `aria-hidden` visible string) uses a co-located `.hidden` of the same rules (`ProductCard`, `ProductHero`, S17.2), the VehicleList pattern; a native `details` whose two labels swap by `.x[open] .a, .x:not([open]) .b { display: none }` needs no script.

`ProductAttributes` (props `heading`, `rows: ProductAttributeRow[]`, kinds `value` / `tokens` / `list`; server component) sits between `OfferList` and `VehicleList` when the page built a row from `product.attributes` (S15.3). Its testids are `product-attributes`, `product-attribute`, `product-attributes-more`, `product-attributes-toggle`; the page passes `moreLabel` only past `APPROVALS_VISIBLE` (8) approvals (S15.3). A second native details control with the VehicleList look composes `more`, `summary`, `moreLabel`, `fewerLabel` and `chevron` from `VehicleList.module.css` in its own module, so the open/closed label swap and chevron rules apply unchanged with no copied rules (`ProductAttributes.module.css`, S15.3). The approvals control is one `ul` of every approval (items past APPROVALS_VISIBLE carry the presence attribute `data-extra`) then a summary-only native `details`; `.listValue:has(> .more:not([open])) [data-extra]` hides the extras, and tests select them by `data-extra`, never by a class (#460), so DOM order equals visual order (S17.3 D-21, DL-13); VehicleList is unchanged.

`ProductHero` takes `shops: {kind:'chip'|'line'; text}` (chip testid `shop-count` for one shop; line `p` testid `shop-line` under the price group, before the VAT note, two or more shops) and `stackOnWide?` (S17.3). `SimilarProducts` (props `heading`, `cards: ProductGridItem[]`; section aria-labelledby its h2 via useId, testid `similar-products`; rows are ProductCard headingLevel 3, fit null) is the last child of the product page layout, rendered only when `getSimilarProducts` returned rows (S17.3). `ProductGrid` takes optional `labelledBy` (aria-labelledby on the ul); omitted, the markup is unchanged (S17.3).

The product page wraps hero, fit banner and offers in `.lead` on every product; with the attributes card it adds `.withCard` to `.layout` and the card in `.side`, a 20rem column from 64rem, and passes `stackOnWide` to the hero (S17.3 DL-14). A control inside the 20rem oil card column (from 64rem) has about 150 px beside the 8rem term; its labels need 138 to 146 px only with --space-1 inline padding (S17.3 CR-1). A short wrapping text line in a narrow column (the hero saving line) uses `text-wrap: balance` against a lone last word; it leaves a one-line text as it is (S17.3 CR-2).

Listings with a car (S5.8): a component that needs a unique id for `aria-labelledby` or `aria-describedby` (`ListingGroup`, `ProductCard`) uses React `useId`, which works in a server component; the page never invents ids. With a selected car the category page renders only chips with a listed count above zero, and the change-car action is `carLinks(car).change` (the no-script header "Cambiar" href, `volver` set), a plain anchor. The search page's car view mirrors the category page: `groupRuns` over `result.products`, one `ListingGroup` per run, `ListingNote` when `fitsCount` is 0, the exact-hit help count is `fit.exactNoFitCount` (the group total across pages, not the cards of the page), and the counts line is `carCountsLine(term, parts, pageIndicator)`, which returns a `CountsLine` element (prefix `Search.summaryCarPrefix`) inside the paragraph keeping `data-testid` `search-summary`. `CountsLine` (`src/components/CountsLine.tsx`; `prefix` optional, `parts: string[]`) renders no element of its own: each part is an inline-block span, every part but the last ends with a nested `nowrap` span holding " ·" (D-21), and a plain space sits between parts, so the text content is the parts joined by " · " and no wrapped line starts with the dot. Group heading and help copy for both pages come from `groupCopy(tFit, group, carName, exactCount | null)` in `src/components/listing-group-copy.ts`; never copy it into a page. `oil-row-copy.ts` (S17.2): `oilRowTags(t, oil, format)` and `perLitreCopy(t, cents, format)`; the page passes `{ euros: formatEuroCents, volume: formatVolumeMl }`, so the helper imports no runtime value from src/server. `ProductCard` gains optional `tags` (`ul` `card-tags`, `li` `card-tag` with `data-tag`) and `perLitre` (`card-price-per-litre`); with no tags the markup is as before, with tags the spec line and the list sit in `.specLine`. A second static chip in a module shares the rule by a selector list (`.shops, .tag` in `ProductCard.module.css`), never a copied block. A chip with long text (oil `.tag`) is `max-width: 100%`, `overflow-wrap: anywhere`, no `nowrap`: in a wrapping flex row it takes its own line first and wraps its text only when wider than the column (D-37). A chip kept level with the first line of a two-line price group is lifted by `margin-bottom: calc(<line font-size token> * <leading token>)` under a `:has(.perLitre)` row rule, reset where the chip stacks.

The root layout is `html` and `body` only. The public header and footer come from `src/app/PublicChrome.tsx`, used by `src/app/(public)/layout.tsx` and by `src/app/not-found.tsx` (which sits outside that layout). `SiteHeader` takes `search: SearchFormProps | null` from `PublicChrome`; `div.search` in `SiteHeader.module.css` owns the flex sizing and the `:global(body:has([data-search-page])) .search` hide rule, so `SearchForm`'s own `.header` flex rules are inert. Admin screens draw their own `AdminHeader` and never show them.

`NotFoundContent` (`src/components`) is the one 404 body; it takes an optional `homeHref` (finished, `withCar('/', selectedSlug(car))`) and both not-found files read the car and pass it; `src/app/not-found.tsx` wraps it in `PublicChrome` for unmatched top-level URLs, `src/app/(public)/not-found.tsx` renders it bare for `notFound()` raised inside `(public)`.

Admin UI is `src/components/admin/` (`AdminHeader`, `AdminNav`, `TextField`, `PendingButton`, `AdminNotice`, `ErrorBlock`, `AdminMessage`, `ActionButton`, `StatusTag`, `ConfirmPanel`, `SourceRow`, `ShopGroup`, `SourcesList`, `SourcesPage`), presentational; S3.9 adds `FeedDeleteResultLine` (client; the shop-box line after a feed delete, role status, tabIndex -1, testid shop-delete-result). S3.1 adds `FormScreen`, `FormActions`, `SelectField`, `FieldHint`, `ValueLine`, `DemoMark`, `TextLink`, `LinkButton`, `CreateToolbar`, `InfoBlock`, `EmptyList`, `NetworkList`, `NetworksSection`, and the clients `NameSlugForm` and `FeedForm`; `FeedForm` takes a create variant (source Select, then Red and URL or Nombre del archivo, one block rendered) and two edit variants keyed on `source`: affiliate_network, and a file variant whose `source` is catalogue_file or collected_file (S12.2). A collected file is a file source wherever `FeedForm` tests the file kind; only its label, hint, warning body and the static `collected-info` Info block differ, from `labels.collected` (S12.2); the source and the network choice live in client state because the server echoes neither (S3.7). A client form binds its action with `useSourceForm` (`components/admin`), receives finished strings from `source-form-labels.ts`, and never names the feed URL: it posts an uncontrolled input named `url` with no `defaultValue` and reads it nowhere but at submit. A server action reaches a component as a prop (`AdminHeader.signOut.action`). A stateful form that calls an action lives beside its page (`src/app/admin/acceso/SignInForm.tsx`). Client rows that call a server action (`ShopGroup`, which binds each `SourceRow` with `useSourceRowAction`) receive it as a prop from the page and may `import type` from `src/server/admin/sources` and from the route's `actions.ts` under `src/app` (a server action's state type); a component never imports a runtime value from `src/server`.

A row whose feedback a sibling's result ends gets that sibling's action state as a prop, lifted to the nearest common client parent (#384): `ShopGroup` passes the shop's state to each feed row as `shopResult`.

`ConfirmPanel` takes `holdWhilePending` (S3.9): Cancelar is a ConfirmPanel-owned button composing PendingButton's `button outlined`/`pending`, aria-disabled while the form is pending, and Escape is ignored; default off.

`ShopGroup` holds one feed-delete `useActionState` per shop (S3.9); `SourceRow` gets it as `deletion` {view, formAction, version, answer, pending}; the done and gone answers show in the shop box because the row unmounts.

A row with two actions shows only the newest answer: `SourceRow` keeps an `AnswerOrder` memo (own, shop, delete identities) replaced during render, beside the #384 memo.

`source-row-feedback.ts` ends the feedback by object identity of the state, during render (`SourceRow` keeps the memo in `useState` and calls `nextFeedbackMemo` in the render body); never end it in an effect or by a `key`.

Admin categories (S4.2): `CategoriesPage`, `CategoryFeedSection` (server); `CategoryFeedRows`, `CategoryRow`, `CategoryButton`, `CategorySelect`, `CategoryResultLine` (client); `CategoryStateTag`, `category-result.ts`, `useCountText`. One `useActionState` per feed, one form per row, buttons send `name=intent` (assign, outside, remove) and `CategoryFeedRows` picks the action. S18.2 adds `CategoryNewPanel` (client, its own form with hidden `intent=create`; test ids `category-new`, `category-new-panel`, `-name`, `-group`, `-submit`, `-cancel`, `-nogroup`, `-tree-link`) and `NewCategorySetup {groups, nameMax, treeHref}` passed page to rows.

`SelectField` takes `optionGroups` (native `optgroup`, after `options`) and `testId`; `targetOptionGroups(groups, targets)` in `CategorySelect.tsx` is the one place targets are put under their groups; a group with no target draws no heading.

Admin category tree (S18.1): `CategoryTreePage` (server); `CategoryTree`, `CategoryTreeNode` (`CategoryTreeGroup`, `CategoryTreeRow`), `CategoryTreeSlot`, `CategoryTreeButton`, `CategoryTreeEdgeButton`, `CategoryTreeNameField` (client). S18.4: `CategoryTree` takes `filterSets` (FILTER_SETS from `@/server/admin/category-tree-rules`, never `@/db`); `FilterSetForm` in `CategoryTreeNode.tsx` draws on category rows only; words by `FILTER_SET_WORD: Record<FilterSet, key>`.

A screen whose rows unmount on revalidation holds one useActionState at the top and returns `{origin, result}`: the origin is read from the form (`intent`, ids) because a refusal may carry no id; `placeResult` places the answer on the current tree and falls back to the page slot (`CategoryTreeSlot.tsx`).

A button disabled by position is `CategoryTreeEdgeButton`: `type=button`, `aria-disabled=true`, in no form, so a press sends nothing; T-13 in `category-tree-screen.test.ts` pins it.

Admin products (S2.4): `ProductsPage`, `ProductSearchForm` (GET form, `role=search`, hint joined by `describedBy`, Check field inside), `ProductRow`, `ProductState`, `ProductIdentifiers` (server); `ProductHideToggle` (client, one form per item); `ProductDetailPage`, `ProductBox`, `ProductOffersSection`, `ProductOfferRow` (server). `ProductHideToggle` receives its action as a prop and may `import type` `HideActionState` from `productos/actions`. US-2.5: `ProductState` takes `reasonLabel` and `reason` (finished text or null; testid `<prefix>-reason`, a full-width third flex child); codes map to keys only in `product-reason-labels.ts` (`REASON_KEY`, total over `NotPublicReason`); the toggle's shown-state choice is `hide-toggle-state.ts`.

Reusing a button look in a non-submit button: `composes: button outlined from './PendingButton.module.css'` in the new module, no copied rules (`ActionButton.module.css`).

`src/app/admin/error.tsx` is a client component and cannot read configuration or messages: `src/app/admin/layout.tsx` fills `AdminFallbackProvider` with finished strings and `error.tsx` reads them with `useAdminFallback()`.

`(public)/error.tsx` reads `usePublicFallback()`, filled by `PublicChrome`; no client file imports messages/es-ES.json. Its home link is a plain `<a href={fallback.homeHref}>` (no `next/link`); `homeHref` is `withCar('/', selectedSlug(car))` computed in `PublicChrome`, so the error page carries the selected car (T5.7.5).

Car control (S5.7): `CarControl` (client) is mounted by `SiteHeader` (`car` prop, optional, null draws none) from `PublicChrome`, which builds finished strings and the picker tree (`getPickerOptions`, `getPickerLabels`, exported for `/mi-coche`). `CarPickerStep` has no hooks and serves the dialog and the `/mi-coche` page; `CarNotice` is the first child of `main` on each public page; `car-storage.ts` owns `mi-coche`, `theme-storage.ts` owns `tema` (and `THEME_SCRIPT`, the root layout's head script). A public page builds every internal href with `withCar(path, selectedSlug(car))` from `src/server/catalogue/paths`; a component never imports it, it receives finished `href` strings (`homeHref` on `SiteHeader`, `CategoryEmpty`, `NotFoundContent`; the `car` slug on `SearchForm`; the `hidden` list on `CategorySort`). `goPath` is never wrapped.

A native `<dialog>` module sets `display` only on `.dialog[open]`, and from 40rem uses the fixed `height: min(44rem, calc(100% - 2 * var(--space-4)))` with `margin: auto` (`fit-content` resizes per step): an auto height on a modal dialog stretches between the insets. A CSS module cannot hold a selector with no local class, so a `body:has(dialog[open])` scroll lock cannot live in a module; the dialog sets `document.body.style.overflow` while mounted instead.

A `clip-path: path()` glyph on an empty aria-hidden span is the icon technique (`CarControl.module.css .glyph`); a media query cannot use a token, so the 22rem and 40rem breakpoints are written as 21.99rem and 39.99rem ranges.

`.page p { color: var(--color-muted) }` (specificity 0,1,1) beats a single-class module rule on any `<p>` inside `.page`: text that must not be muted is a `span` or `h2`, and `p` is for muted prose; where it must stay a `p` (the home tagline), override with a two-class selector under the container (`.panel .tagline`), never `!important`. A count that must not be muted inside `.page` is a `p` under a two-class selector (`.panel .count`), the home tagline precedent; `CategoryResultsPanel` does this (S11.4).

English in code, Spanish only in URLs and messages (owner ruling D-8): the rule and its URL-value table are in `backend.md` § Layout.

`body` is a flex column with `body > main { flex: 1 0 auto; width: 100% }` in `globals.css` so the footer sits at the bottom of short pages; `.page` centres with auto margins, which stops a flex item stretching, so any new full-width flex child of body needs an explicit width.

Tokens live only in `src/app/globals.css`: light values in `:root`; the dark set in `:root[data-theme='dark'], [data-theme='dark']` and its identical copy under `@media (prefers-color-scheme: dark) { :root:not([data-theme]) }`; a new alias token is redeclared in both dark blocks. An issue reference like `#398` in a CSS comment fails the raw-colour scan (it reads as a hex); write `issue 398`. `sed -i` in Git Bash strips CRLF from the whole file; restore with `perl -pi -e 's/\r?\n/\r\n/'` or edit with Edit, or Python with `encoding='utf-8', newline=''` on both open() calls (Windows Python writes cp1252 by default, and the next build then fails on any non-ASCII character). A client string naming the admin path in quotes trips the AC 26 seam (`['"`]/admin`) in `seams.test.ts`; `THEME_SCRIPT` tests `p.split('/')[1]==='admin'`. No `*.module.css` writes a raw colour (hex, `rgb()`, `hsl()`), `box-shadow`, `transition`, `transform` or `animation`, and a comment in a module must not contain those words either, because the static guard reads comments: avoid the banned property words in module comments (S11.1, #242; the owner ruled out shadows and motion). A chevron is a `clip-path` polygon on an empty `::after`, not a rotated border. A chevron that must flip when a `details` element opens is two `clip-path` polygons (down, and up under `[open]`); `transform` is banned, so never rotate it. The check mark on a selected chip is a `clip-path` polygon too (S11.4).

The home `main` has no `.page`: the hero section is full width and its inner div (`heroInner`) carries `max-width: var(--content-width)` and `padding-inline: var(--gutter)`; the rest of the page sits in a `div.page` plus `.below` (S11.1, #242), whose top padding `.hero + .below` zeroes so the catalogue head sits `--space-4` under the hero; with an unrecognised car, the notice is the first element of `heroInner`, in `.notice` capped at 36rem, above the h1. Never use `100vw` for a full-bleed band. `.notice > :only-child` (0,2,0) zeroes the child's composed margin; never key a style on `role`.

A CSS Module file next to a component is imported as `styles` and typed by Next's `*.module.css` declaration. Class names are hashed in the HTML, so tests select by `data-testid` or role, never by class.

Working-copy files are CRLF on Windows (autocrlf): edit existing files with the Edit tool and write new ones with Write. A heredoc containing an apostrophe in a comment fails the whole Bash command and writes nothing; use Write for files with prose comments. In Git Bash, `grep -q $'\r' file` reports no CR on CRLF files; check line endings with Python (`open(f,'rb').read().count(b'\r\n')`). Never run `npx prettier`: the repo has no Prettier, and npx fetches one whose defaults rewrite every quote and wrap in the file.

## Spanish market conventions

- User-facing copy is Spanish (`es-ES`). Put strings where the plan says
  translations live, not inline, so a second language is possible later.
- Format prices with `formatEuroCents` from `src/server/money.ts`, which forces
  `useGrouping: 'always'` so the output is `1.234,50 €`. The space before `€`
  is U+00A0. Plain `Intl.NumberFormat('es-ES')` drops the thousands separator
  on four digits. Never use string arithmetic.
- The public site name comes from configuration, never a literal in markup.
- Offers are sorted by price from lowest to highest. No shipping cost is shown
  anywhere.

## Next.js and i18n

- next-intl runs without middleware and without i18n routing: locale is the constant `es-ES` in `src/i18n/request.ts`, because next-intl's middleware sets a locale cookie (guardrail 5). Messages are namespaced in one file; the site name enters a message only as the `{siteName}` placeholder filled from `getSiteName()`. No literal site name anywhere in `src/` or `messages/`.
- Pages and the root layout that show configuration or data export `dynamic = 'force-dynamic'`; never read `SITE_NAME` or any env at module load. A changed `SITE_NAME` takes a container restart (`docker compose up -d`), not a rebuild.
- `next.config.ts` is wrapped with `createNextIntlPlugin('./src/i18n/request.ts')`; server components use `getTranslations(namespace)` and `getLocale()` from `next-intl/server`. A client component gets finished strings as props; the one exception is a client part whose strings depend on an action result, which its page wraps in `NextIntlClientProvider` (the S4.2 bullet below).
- `getRequestConfig` sets `timeZone: 'Europe/Madrid'`; dates are ICU placeholders in messages, for example `{date, date, medium}`. Counts use ICU plurals. Public product pages live at `src/app/(public)/producto/[slug]/page.tsx`, call one `cache()`-wrapped read function, and call `notFound()` on `null`.
- Messages with rich tags (`<b>`, `<email>`, `<aepd>`) are rendered with `t.rich` and tag functions from `legalRichTags`; owner values enter as ICU values and are escaped. The owner's identity is read only in the `page.tsx` of `aviso-legal` and `privacidad` via `getOwnerIdentity()`.
- Admin copy is the nested `Admin` namespace (`Admin.Chrome`, `Admin.SignIn`, ...), read with `getTranslations('Admin.SignIn')`. A client form receives its strings as a `labels` prop from the page, with no `NextIntlClientProvider` except the S4.2 case below.
- A `useActionState` form resets uncontrolled fields after the action. Return the typed value in the state and set `defaultValue` from it: the email survives, the password clears.
- A client row cannot call next-intl: the page precomputes every string for both states of the row (tag, button names, confirm, done, error) and passes them as `labels`. A count that can reach four digits is formatted in the page with `Intl.NumberFormat(LOCALE, { useGrouping: 'always' })` and passed as an ICU value, because es-ES drops the separator on four digits.
- A client row whose server read is revalidated after its action renders the action's stored answer only while the page's read is the one it arrived with: keep `{state, readKey}`, the key built by `hideReadKey` from hidden, publicNow and reason, so a read that changed only the reason supersedes the answer (US-2.5), in `useState` and replace it during render when the action state changes (`ProductHideToggle`); a refreshed read takes over.
- The admin list pager reuses the public `Pagination` component (display strings only); a GET search form needs no script and its state is the address; `adminProductListHref` and `adminProductHref` build every list and product link.
- A row that opens an inline panel keeps `openedFor` (the action state it was opened in) and derives `confirming = openedFor === state`, so any new result closes it without setState in an effect.
- A panel that must not close on every result keeps `{openedAt: actionState}` and closes during render only on its own row's closing answers (`CategoryRow`: created, refused gone); compare against the result object, never a version counter.
- A panel whose typed values must survive React's post-action form reset (a failure included) captures them in `onSubmit` from `new FormData(event.currentTarget)` into its own state, uses them as `defaultValue`, and puts the select back in an effect keyed on its own row's result only (`CategoryNewPanel`).
- `resultSentences` takes `formatAddress`; a screen that shows a `/categoria` address passes `Admin.CategoryTree.addressValue` through `clientMessages`, one home per string.
- A form with an inline confirm (`FeedForm`) keeps `openedFor` = the action state it was opened in, so any result closes it; an `onSubmit` that calls `preventDefault` stops React's form action, which is how the confirm intercepts the first submit. A native select has no `readOnly`: `SelectField` sets `aria-readonly` and ignores the pointer while pending, and never disables, because a disabled select drops out of `FormData`.
- React does not move a select's default when `defaultValue` changes, so a form reset after an action reverts a select to its first default; set the select again in an effect keyed on the action state (it runs after the reset). A `key` on the select was tried first and failed the e2e with three `#source-shop` selects in the DOM.
- A select whose stored value changes on revalidation (`FilterSetForm`) is set again in a no-deps effect after every commit: to the admin's last choice while the stored value is the one it was chosen against, else to the stored value.
- `tests/unit/messages.test.ts` allow-lists ICU placeholder names for `Admin` (since S2.4 it also holds `term`, `page`, `pages` and `title`; a new placeholder needs the allow-list edited in the same pass; the order must name that test in its fence, as S3.7 did for `kinds`) and scans every Admin namespace except Sources and Form for `olvid|registr|recuérd|recuerd|restablec` (`signInWordingOffenders`); new Admin copy may not say registr..., or the test needs Categories exempted by the test lane (`Categories.feedsEmpty` is exempted in `FEED_REGISTRATION_KEYS`, see `testing.md`); `Admin.Sources` and `Admin.Form` copy may say "registrar".
- Where only one form needs a limit the others do not give (`FormLimits.fileName`, `fileKinds`), the field is optional and the other forms' message strings for it are empty, never a made-up limit; `fileKindsText` in `source-form-labels.ts` formats the endings with `Intl.ListFormat`.
- Two uncontrolled inputs of the same component in the same slot of a conditional (FeedForm's file name and feed address) need distinct keys, or React reuses the DOM input and a typed value crosses the switch. The file-name input is keyed per file kind (`file-catalogue`, `file-collected`), so a name typed under one never survives a switch to the other (S12.2).
- A client part whose strings depend on an action result (a count, a target name) cannot be precomputed: the page wraps it in `NextIntlClientProvider` with only the messages it reads (`getMessages()`, a subset) and the part reads `useTranslations`; it is the exception to the `labels` rule above and the first such use (S4.2). /admin/tiendas passes `locale={LOCALE}` and a message picked with `t.raw`, with no `getMessages()`, so tests that mock next-intl/server with getTranslations only still render the page (S3.9).
- Several submit buttons in one form: each carries `name=intent` and `value`; `useFormStatus().data.get('intent')` says which was pressed, so only that one reads its pending label. React puts the submitter name and value into the `FormData` of a form action.
- `export type { ... } from` inside a `'use server'` file builds (confirmed by `npm run build` in S4.2): a client part may import action state types from the route's `actions.ts`.
- A list of selects with the same visible label: `SelectField` takes `labelledBy` (the id of the row's name element) and is named by its label plus that element.
- A field named by its label plus a row's name element is `CategoryTreeNameField` (`labelledBy`); `TextField` has no such prop.
- A client component that calls a server action through `useActionState` wraps it in try/catch: a transport failure rejects the promise and would reach `error.tsx`. Return a failed state, and rethrow an error whose digest starts with `NEXT_REDIRECT` so the sign-in redirect still navigates.
- A Next route built from `robots.ts` with `force-dynamic` shows as dynamic in the build and reads `SITE_URL` per request; confirmed by running one build against two env values.
- A missing product, missing category, or page or brand past the last is served as a full server-rendered 404 (header, main, footer, `lang`, stylesheets): `src/proxy.ts` rewrites it to the root not-found, so that page needs no client rendering. The root `not-found.tsx` needs `generateMetadata` only (a title element there loses to the layout title).
- Next dev and the production build differ on a thrown notFound(): dev uses the not-found boundary's metadata, production keeps the page's. Set the 404 title in both the page's generateMetadata (after requireAdminPage and the id/row check) and the boundary's.
- A search page past the last is served as a 404 through `src/proxy.ts` (matcher in `backend.md` § Layout) and `isMissingPublicPage`, like a missing category; a bare notFound() gives an empty-body 404.
- The public 500 is a client-rendered error shell: a head inline script does not run there; `layout.tsx` reruns `THEME_SCRIPT` by `next/script` `afterInteractive`, placed in head so its effect precedes the switch's.
- A server error on a public page renders `(public)/error.tsx` only after hydration: the response is a 500 with an empty-body error shell (`html#__next_error__`), so an HTTP-only check cannot see the error page.
- Listing pages read `?pagina` through `parsePageParam`, call `notFound()` on a null read, link page 1 as the clean path with no `?pagina=1`, and use plain `<a>` (not `next/link`) for every internal link in the public site; a soft navigation would keep a stale car header (D8). A public navigation that can change the selected car is a full document load (plain `<a>`, `location.replace`, `location.reload`): the `(public)` layout is not re-rendered on a soft navigation.
- A server component may pass `t.rich(...)` output (a ReactNode) as a prop to a client component; `CarControl` receives `Car.selected` that way, so the client needs no message provider.
- Dev checks of a client component through Playwright must open the dev server as `localhost`, not `127.0.0.1`: Next blocks the HMR resources for the other origin and the page never hydrates.
- Playwright with `javaScriptEnabled: false` against `next dev` never reached `load`; check no-script markup with `curl` on dev or against a production build.

## Guardrails, in code terms

- **(1)** Public pages show only what the server's visibility scope returned.
  The client never filters by approval or hidden state to compensate.
- **(2)** Shop links always point at `/go/<offer>`, never straight at a shop or
  affiliate URL, and the client never fetches shop pages.
  - Each offer row has one plain `<a rel="sponsored nofollow">` to `goPath(offerId)`; the page maps `goPath` and passes the finished href to the component.
  - Never `next/link` (it prefetches).
  - Never `target`, `noreferrer` or `referrerpolicy` (the source page comes from the Referer).
  - A product card has one link, to `/producto/<slug>`, stretched over the card with a `::after` pseudo-element on the title anchor; it never carries a `/go` link.
- **(3)** Admin screens rely on the server's role check. Hiding a button is a
  UX choice, not access control.
- **(4)** Show the final product price with IVA included. Never do money
  arithmetic in floats on the client.
- **(5)** Set no cookie for public visitors. No analytics script (0014), and
  no PII in client logs.

## Definition of done for this lane

- [ ] Every guardrail above checked against your diff
- [ ] Types mirror the backend contract notes exactly
- [ ] The tests your change affects run (`npm run db:up`, then `npx vitest related <changed or added files> --run`, and any browser spec you changed), then `npm run check` once and passing before you report (0006 rule 8); the full browser suite runs on the pull request (0006 amendment 2026-12-03)
- [ ] A deleted or renamed route can leave `npm run typecheck` red with no source error: Next's dev server writes `.next/dev/types/**` and `tsconfig.json` includes it, so a stale `validator.ts` still names the route until `.next/dev` is regenerated (a `next dev` or `next build`) or removed; it is generated and git-ignored, and the same note is in `backend.md`
- [ ] A new live admin nav entry changes the href pin in `tests/e2e/admin.spec.ts` (the shell test, serial): add the spec to the order's fence in the same pass, since unit and integration runs do not see it
- [ ] Any convention you established written as a `pack_corrections` entry for
      this file
