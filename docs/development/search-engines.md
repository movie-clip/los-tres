# Search engines

**Search engines (S6.2).** `SITE_URL` is also the public origin of canonical
links, the sitemap and the `Sitemap:` line of `/robots.txt`; **before any public
deploy it must be the public https origin**, or all of them point at
`127.0.0.1`. When it is unset, public pages still work but carry no canonical,
`/robots.txt` has no `Sitemap:` line and the sitemap answers 503.

- `/sitemap.xml` is an index of `/sitemaps/paginas.xml` (home and category pages)
  and `/sitemaps/productos-<n>.xml` (5,000 products per file). It lists a
  product only if it is public and has at least one offer from a feed that is
  neither demo nor collected (S12.2); a category only if its subtree holds such a
  product. No `lastmod`.
- Demo-only and collected-only products and categories are `noindex` and carry no
  canonical, whatever the local flag says.
- Canonical keeps only `?pagina=<n>` for n above 1; any other query parameter,
  including any future filter, is dropped from it; `marca` and `orden` on a
  category page (S11.4) are dropped like any other, and so are `viscosidad`,
  `volumen` and `acea` (S15.5), `tienda` (the shop filter, S19.12, repeated for
  several shops: a page with `tienda` is indexable like the other filtered views
  and its canonical is the page without it), `precio_desde` and `precio_hasta`
  (the price range, S17.7: a page with a price key is indexable like the other
  filtered views and its canonical is the page without both keys; the
  search page ignores them) and `coche` (S5.7). The search page has no canonical
  to drop them from: `/buscar` reads `marca` (one brand), `tienda` (repeated for
  several shops) and `orden` (`precio-desc` or `nombre`; the default sort carries
  none) from S17.8, every one of its responses is `noindex` with no canonical
  and disallowed in `robots.txt`, and it still ignores `viscosidad`, `volumen`,
  `acea` and the price keys. The proxy rule below already covers the whole
  `/buscar` query string.
- Every page opened with `coche` (S5.7), whether or not the car is recognised,
  is `noindex` and carries no canonical; `coche` never appears in the sitemap.
- A category page whose filters leave nothing (the no-match, price no-match and
  shop no-match cards, S20.8) answers 200 and is `noindex, follow`; on real data
  (a feed that is neither demo nor collected) its canonical stays the clean
  category address, as for any filtered view (`categoryListingSeo` in `seo.ts`).
  The car rule and the demo rule are unchanged and win first: a page opened with
  `coche`, and a demo or collected category, stay `noindex` with no canonical.
  The not-found page stays 404 and `noindex`, the error page 500 and `noindex`.
- `/robots.txt` disallows `/go/`, `/api/`, `/mi-coche` (the car picker page,
  S5.7: also `noindex` with no canonical, `Referrer-Policy: same-origin`) and
  `/buscar` (the search page,
  which exists since S5.4: disallowed here and also `noindex` with no
  canonical, and it answers `Referrer-Policy: same-origin`). The search term
  travels in the URL, which the app never logs or stores; **the S9.1 deploy
  must keep any reverse proxy from logging the `/buscar`, `/api/buscar`,
  `/mi-coche` or `/categoria` query string** (`/mi-coche?volver=` can hold a search term,
  `/api/buscar?q=` is the home panel's request for the term being typed, S19.4,
  and a `/categoria` address can hold the amounts a visitor typed, S17.7),
  and a
  managed PostgreSQL must allow `CREATE EXTENSION unaccent` (0002). It does not mention the admin area,
  which sends its own noindex signals. `/go/<offer>` also answers
  `X-Robots-Tag: noindex, nofollow`, and so does `/api/buscar` (the home
  panel's JSON route, S19.4, which also answers `Cache-Control: no-store`; the
  `/api/` line of `robots.txt` already covers it).
