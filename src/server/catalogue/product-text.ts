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
 * null when it has none (then the product is not public, rule `no_text`).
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

/** Join condition for `textOffer`: an inner join keeps only products with a text offer, which every public product has. */
export function joinTextOffer(): SQL {
  return eq(textOffer.id, textOfferIdSql());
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
 * The /buscar text route over `products` alone (S5.4 rule, R-8): every word of
 * `term` is in the shown title, stemmed and unaccented with viscosity codes
 * folded (as migration 0005 builds the stored vector), or in the stored brand,
 * unaccented. A word only in another offer's title never matches.
 */
export function textMatchSql(term: string): SQL {
  return sql`exists (select 1 from ${offers} where ${offers.id} = ${textOfferIdSql()} and (to_tsvector('public.search_es'::regconfig, public.search_fold_codes(${offers.title})) || to_tsvector('public.search_simple'::regconfig, coalesce(${products.brand}, ''))) @@ public.search_text_query(${term}))`;
}
