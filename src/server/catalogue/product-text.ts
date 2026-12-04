import 'server-only';

import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import { alias, QueryBuilder } from 'drizzle-orm/pg-core';

import { feeds, offers, products, shops } from '../../db/schema';
import { textSourceOfferWhere } from '../visibility';

// The text a visitor sees (S7.7, US-7.7, D-15). A public product shows the
// title and the description of its text offer: of the offers the public page
// lists now that stored their own row's text (the collected wall applied), the
// one stored first, the lowest offer id. Who may be a source is the one "public
// now" rule (`textSourceOfferWhere`, visibility.ts); this file picks among them
// and is the only public reader of an offer's stored text, so no reader can
// show text the pick did not choose. It names no visibility flag. The product's
// own stored title and description are the admin's (D-12) and the slug's (D-4).

/**
 * The id of the product's text offer, correlated to the outer `products`, or
 * null when it has none (then the product is not public, rule `no_text`). The
 * point-read form: one product (the product page) or a handful (similar
 * products). A listing uses `joinTextOfferSet()`, the same rule as a set.
 */
export function textOfferIdSql(): SQL<number> {
  const pick = new QueryBuilder()
    .select({ id: offers.id })
    .from(offers)
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .where(and(eq(offers.productId, products.id), textSourceOfferWhere()))
    .orderBy(asc(offers.id))
    .limit(1);
  return sql<number>`(${pick})`;
}

/** The text offer, as a second copy of `offers` a reader joins with `joinTextOffer()`. */
export const textOffer = alias(offers, 'text_offer');

/**
 * Join condition for `textOffer`, the point-read form: an inner join keeps only
 * products with a text offer, which every public product has. The pick is
 * correlated, so it runs once per joined row; a listing, which joins every
 * offer row of its scope before GROUP BY and LIMIT, uses `joinTextOfferSet()`.
 */
export function joinTextOffer(): SQL {
  return eq(textOffer.id, textOfferIdSql());
}

/**
 * The text offer of every product that has one, read once per statement: of
 * the offers passing `textSourceOfferWhere()`, the lowest id per product (the
 * same rule, and the same offer, as `textOfferIdSql`). DISTINCT ON over the
 * offers, ordered by product then id. Uncorrelated: the inner `products` is its
 * own, so `markedProductSql()` in the rule reads the offer's own product.
 */
function textPick() {
  return new QueryBuilder()
    .selectDistinctOn([offers.productId], {
      productId: offers.productId,
      offerId: offers.id,
      title: offers.title,
      brand: products.brand,
    })
    .from(offers)
    .innerJoin(feeds, eq(offers.feedId, feeds.id))
    .innerJoin(shops, eq(feeds.shopId, shops.id))
    .innerJoin(products, eq(offers.productId, products.id))
    .where(textSourceOfferWhere())
    .orderBy(asc(offers.productId), asc(offers.id));
}

/**
 * Join condition for `textOffer`, the listing form (334 follow-ups): the same
 * text offer as `joinTextOffer()`, taken from one set per statement rather than
 * a pick per joined offer row, which a listing ran for every offer row of its
 * scope. `textOffer`, `textColumns` and `textNameOrder()` are unchanged.
 */
export function joinTextOfferSet(): SQL {
  const set = textPick().as('text_set');
  return and(eq(textOffer.productId, products.id), sql`${textOffer.id} in (select ${set.offerId} from ${set})`) as SQL;
}

/**
 * The shown title (never null for a public product: the join requires a text
 * offer, whose title is set) and the description of the same offer, or null.
 */
export const textColumns = {
  title: sql<string>`${textOffer.title}`,
  description: textOffer.description,
};

/** The name sort: the shown title in the ICU root collation (D-8, D-11 of S11.4). */
export function textNameOrder(): SQL {
  return sql`${textOffer.title} collate "und-x-icu" asc`;
}

/**
 * The /buscar text route (S5.4 rule, R-8): the ids of the products whose shown
 * title, stemmed and unaccented with viscosity codes folded (as migration 0005
 * builds the stored vector), together with the stored brand, unaccented, holds
 * every word of `term`. A word only in another offer's title never matches.
 *
 * A set, read once per statement, and not a condition per product (CR-1): the
 * text offer of every product is picked by DISTINCT ON (`textPick`, the same
 * lowest id of the same rule as `textOfferIdSql`), and only that offer's title
 * is matched.
 * Used as `products.id in (...)`, the planner estimates the match as a join on
 * the matching set. As a per-product subquery it could not, priced every
 * visible product as a match, and the with-car statements, which evaluate the
 * fit state per matched product, passed PostgreSQL's JIT threshold, whose
 * compile took the time. Uncorrelated: the inner `products` is its own.
 */
export function textMatchIdsSql(term: string): SQL {
  const pick = textPick().as('text_pick');
  return sql`select ${pick.productId} from ${pick} where (to_tsvector('public.search_es'::regconfig, public.search_fold_codes(${pick.title})) || to_tsvector('public.search_simple'::regconfig, coalesce(${pick.brand}, ''))) @@ public.search_text_query(${term})`;
}
