# 0016 — Vehicle fitment: own vehicle list, fitment from feeds, selection on the device

Status: accepted, 2026-10-28 (owner rulings on the E5 car-selection feature).
Amends `docs/product/mvp.md` § Catalogue scope ("No vehicle fitment") and
§ Out of MVP. Feature spec: `docs/product/vehicle-fitment.md`.

## Decision

- **Vehicle = make + model generation + engine.** Not make/model/year (too
  coarse for filters) and not a plate lookup (a paid API and personal data).
- **Our own vehicle list, in code**, upserted on every migrate (the
  category tree it was compared to, 0015, is now data the admin manages, 0019;
  the vehicle list stays code), with stable slugs. No TecDoc or other licensed
  catalogue in the MVP; that stays an owner call for later.
- **Fitment links enter through feeds only**, as a field of a feed row (demo
  feeds now, a network's mapped field later). No scraping (guardrail 2). A
  fitment counts only while its feed and that feed's shop are approved
  (guardrail 1); there is no separate "enabled" flag, disabling a feed is
  unapproving it.
- **The selection lives in the URL (`?coche=<slug>`) and in the visitor's
  `localStorage`.** The server stores nothing about it: no cookie, session or
  log (guardrail 5). Pages render on the server from the URL.
- **Unknown fit is shown, not hidden.** With a car selected, listings show the
  parts that fit first, then the parts with no fitment data under a heading;
  parts whose fitment excludes the car are left out, except an exact EAN or
  exact part-number search hit, which is shown, marked as not compatible, after
  the unknown group, and not counted as left out. *Amended by S5.8 (D-1,
  2026-11-16, #274): drafted by the docs lane, approved by the owner 2026-11-18.*

## Why

- Real feeds rarely carry clean fitment, and a licence is a cost decision; our
  own small list makes the feature real on the demo catalogue now and leaves
  room for feed or licensed data later without rework.
- The URL keeps pages server-rendered, shareable and working without
  JavaScript; `localStorage` remembers the choice without a cookie, so the "no
  cookie, no banner" position (0014) holds.
- Hiding unknown parts would empty most listings while fitment data is thin.

## Consequences

- New tables for vehicles and product–vehicle fitments, and a `fitment` column
  in the demo feeds (shipped in S5.6; the import is the only writer of
  fitments).
- Every internal link must carry `coche` while one is selected, except
  four kinds named in US-5.7 AC 43: the link to `/go/<offer>`; the car
  control's change and remove links; the "change car" link of the
  all-left-out empty state; and the tiles of the vehicle list on the
  product page, which carry their own car's `coche`. The two change
  links carry the car only inside `volver`, never as a top-level `coche`.
  A page with `coche` is `noindex`.
- The privacy page names the stored car choice (local storage, kept only in the
  visitor's browser). Deferred in S5.7, done in S5.8 (D-18, D-22).

> **Amended 2026-11-26 (#387, owner ruling D-1 of run
> 2026-11-26-388-open-points).** The second Consequences bullet, "every internal
> link must carry `coche`", is superseded as built: it now names the four
> exceptions of `docs/product/stories/US-5.7-select-car.md` AC 43, which stays
> the source for them. The decision itself is unchanged.

> **Amended 2026-12-11 (#583, owner ruling D-2 of run 2026-12-11-583-recent-cars).** The Decision bullet "The selection lives in the URL (`?coche=<slug>`) and in the visitor's `localStorage`" and the Consequences bullet "The privacy page names the stored car choice" spoke of one car. As built they read as follows. The address still carries one car, the selected one, in `?coche=`. The visitor's `localStorage` keeps, under the one key `mi-coche` and written only by `src/components/car-storage.ts`, up to four recent cars, one of which may be the selected car, as vehicle slugs only: never a name, a plate, a time or anything the visitor typed. A car enters the list only when the visitor picks it in the car picker; a car that arrives in a shared link, or that a page shows, is never added. The list is ordered by the last pick, newest first, and a fifth pick drops the car that comes last. A visitor forgets one car from the list; "Quitar" does the same for the selected car, and neither touches the other cars. A slug the vehicle list no longer has is not shown and is dropped the next time the list is written. A car stored before this amendment, as a single value, stays: it is read as the selected car and the one car of the list. The server stores nothing about the list: no cookie, session, log, address parameter or header carries it (guardrail 5, 0009, 0014). The list is drawn only with script; without script the one car in the address works as before. The chips are buttons, not links, so no address with `coche` is added and the four exceptions of the second Consequences bullet are unchanged. The privacy page names the stored cars, up to four, in the same sentence as the theme (`Privacy.cookiesBody`). The decision itself is unchanged.
