import 'server-only';

import { asc, sql } from 'drizzle-orm';

import { getDb } from '../../db/client';
import { categories, feeds, offers, products, shops } from '../../db/schema';
import { LOCALE } from '../../i18n/locale';
import { errorCode } from '../error-code';
import { formatEuroCents } from '../money';
import { isWellFormedSlug } from '../slug';
import { visibleOfferWhere, visibleProductWhere } from '../visibility';
import { categoryPath, productPath } from './paths';
import { getSearchPanelProducts, type SearchPanelProduct } from './search-page';

// The backend/frontend contract of the home search panel (S19.4, 04-design § Contract):
// GET /api/buscar?q=<term> answers SearchPanelAnswer. The products are /buscar's own
// (search-page.ts); the categories are read here, through the one visibility scope,
// naming no flag. Every count, plural, price text and the summary are finished here,
// so the client draws text only. Nothing about the visitor or the car is read, and no
// term is ever logged (guardrail 5).

/** The most category rows the panel offers (S19.4 Q-8). */
export const SEARCH_PANEL_CATEGORIES = 3;

/** One category the panel offers, as read. */
export type SearchPanelCategory = {
  /** categories.slug, well-formed. */
  slug: string;
  /** categories.name, as stored. */
  name: string;
  /** Public products in the category and every descendant. >= 1. */
  productCount: number;
  /** min(offers.price_cents) over the visible offers of those products. Integer cents, > 0. */
  lowestPriceCents: number;
};

export type SearchPanelData = { categories: SearchPanelCategory[]; products: SearchPanelProduct[] };

// --- The wire type: the client imports these with `import type` only. ---

export type SearchPanelAnswer = {
  /** parseSearchTerm(q). '' for an empty or absent q. */
  term: string;
  /**
   * The status-region text, finished: '' when term is ''; Home.liveCount
   * { count: categories.length + products.length } when that sum >= 1;
   * Home.liveNoMatch { term } when term !== '' and both lists are empty.
   */
  summary: string;
  /** 0..3, in tree order. */
  categories: SearchPanelCategoryRow[];
  /** 0..5, in /buscar's first-page order. */
  products: SearchPanelProductRow[];
};

export type SearchPanelCategoryRow = {
  /** categoryPath(slug): '/categoria/<slug>', no query, no car. */
  path: string;
  /** categories.slug; the client's drawing key is toIllustrationKey(slug). */
  slug: string;
  /** categories.name, as stored, never empty. */
  name: string;
  /** Public products in this category and every descendant. Integer >= 1. */
  productCount: number;
  /** Home.productCount with es-ES grouping always: "1 producto", "1.234 productos". */
  countText: string;
  /** Lowest visible offer price of those products. Integer cents EUR, IVA incl., > 0. */
  lowestPriceCents: number;
  /** formatEuroCents(lowestPriceCents): "12,50 €" (U+00A0 before €). */
  priceText: string;
};

export type SearchPanelProductRow = {
  /** productPath(slug): '/producto/<slug>', no query, no car. */
  path: string;
  /** The product's shown title, as stored, never empty. */
  title: string;
  /** categories.slug of the product's own category; the client's drawing key. */
  categorySlug: string;
  /** Distinct shops with a visible offer. Integer >= 1. */
  shopCount: number;
  /** shops.name of the lowest visible offer; tie: price, shops.name, offers.id. */
  bestShopName: string;
  /** Home.liveShops: "1 tienda · X" / "3 tiendas · mejor en X". */
  metaText: string;
  /** Lowest visible offer price. Integer cents EUR, IVA incl., > 0. */
  lowestPriceCents: number;
  /** formatEuroCents(lowestPriceCents). */
  priceText: string;
};

/** The Home messages the answer is built from; a translator of the Home namespace. */
export type SearchPanelTranslator = (
  key: 'liveShops' | 'liveCount' | 'liveNoMatch' | 'productCount',
  values: Record<string, string | number>,
) => string;

// The home page's own count rule (page.tsx): es-ES leaves 1234 ungrouped by default.
const countFormat = new Intl.NumberFormat(LOCALE, { useGrouping: 'always' });

/** The wire answer for `term` (parseSearchTerm output) from the data read for it. Pure. */
export function buildSearchPanelAnswer(
  t: SearchPanelTranslator,
  term: string,
  data: SearchPanelData,
): SearchPanelAnswer {
  const categoryRows = data.categories.map(
    (row): SearchPanelCategoryRow => ({
      path: categoryPath(row.slug),
      slug: row.slug,
      name: row.name,
      productCount: row.productCount,
      countText: t('productCount', { count: row.productCount, countText: countFormat.format(row.productCount) }),
      lowestPriceCents: row.lowestPriceCents,
      priceText: formatEuroCents(row.lowestPriceCents),
    }),
  );
  const productRows = data.products.map(
    (row): SearchPanelProductRow => ({
      path: productPath(row.slug),
      title: row.title,
      categorySlug: row.categorySlug,
      shopCount: row.shopCount,
      bestShopName: row.bestShopName,
      metaText: t('liveShops', { count: row.shopCount, shop: row.bestShopName }),
      lowestPriceCents: row.lowestPriceCents,
      priceText: formatEuroCents(row.lowestPriceCents),
    }),
  );
  const rows = categoryRows.length + productRows.length;
  const summary =
    term === '' ? '' : rows >= 1 ? t('liveCount', { count: rows }) : t('liveNoMatch', { term });
  return { term, summary, categories: categoryRows, products: productRows };
}

/**
 * What the panel lists for `term` (parseSearchTerm output): '' reads nothing.
 * The categories and the products are read side by side; each failure logs its
 * own fixed-code line and the call rejects with a fixed error.
 */
export async function getSearchPanel(term: string): Promise<SearchPanelData> {
  if (term === '') return { categories: [], products: [] };
  const [categoryRows, productRows] = await Promise.all([matchPublicCategories(term), getSearchPanelProducts(term)]);
  return { categories: categoryRows, products: productRows };
}

type SubtreeRow = { ancestor_id: number; product_count: number; lowest_price_cents: number };

/**
 * The categories whose name holds every word of `term`, by the word rules of the
 * shown title (textMatchIdsSql without the brand's part, D-8), that hold a public
 * product, in the tree's order (a root, then its children, each level by
 * position, name, id; D-7), both levels, at most SEARCH_PANEL_CATEGORIES. At most
 * two statements: the tree with a match flag, then, only when a category of the
 * first two levels matched, the subtree count and lowest price of those alone.
 */
async function matchPublicCategories(term: string): Promise<SearchPanelCategory[]> {
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: categories.id,
        parentId: categories.parentId,
        slug: categories.slug,
        name: categories.name,
        matches: sql<boolean>`coalesce(to_tsvector('public.search_es'::regconfig, public.search_fold_codes(${categories.name})) @@ public.search_text_query(${term}), false)`,
      })
      .from(categories)
      .orderBy(asc(categories.position), asc(categories.name), asc(categories.id));

    // The tree's two levels, in order: each root, then its direct children.
    const ordered: typeof rows = [];
    for (const root of rows.filter((row) => row.parentId === null)) {
      ordered.push(root, ...rows.filter((row) => row.parentId === root.id));
    }
    const candidates = ordered.filter((row) => row.matches && isWellFormedSlug(row.slug));
    if (candidates.length === 0) return [];

    // UNION, not UNION ALL, so a malformed parent cycle terminates (category-tree.ts).
    const ids = sql.join(
      candidates.map((row) => sql`${row.id}`),
      sql`, `,
    );
    const subtree = await db.execute<SubtreeRow>(sql`
      with recursive closure(ancestor_id, descendant_id) as (
        select ${categories.id}, ${categories.id} from ${categories} where ${categories.id} in (${ids})
        union
        select closure.ancestor_id, child.id from ${categories} as child
        join closure on child.parent_id = closure.descendant_id
      )
      select closure.ancestor_id as ancestor_id,
             count(distinct ${products.id})::int as product_count,
             min(${offers.priceCents})::int as lowest_price_cents
      from closure
      join ${products} on ${products.categoryId} = closure.descendant_id
      join ${offers} on ${offers.productId} = ${products.id}
      join ${feeds} on ${offers.feedId} = ${feeds.id}
      join ${shops} on ${feeds.shopId} = ${shops.id}
      where ${visibleProductWhere()} and ${visibleOfferWhere()}
      group by closure.ancestor_id
    `);
    const figures = new Map(
      subtree.rows.map((row) => [
        Number(row.ancestor_id),
        { productCount: Number(row.product_count), lowestPriceCents: Number(row.lowest_price_cents) },
      ]),
    );

    const offered: SearchPanelCategory[] = [];
    for (const row of candidates) {
      const figure = figures.get(row.id);
      if (figure === undefined || figure.productCount < 1) continue;
      offered.push({ slug: row.slug, name: row.name, ...figure });
      if (offered.length === SEARCH_PANEL_CATEGORIES) break;
    }
    return offered;
  } catch (error) {
    // The Postgres code lives on the cause of Drizzle's wrapper. Never the
    // message: it embeds the term.
    console.error(
      `search panel: failed (${errorCode(error instanceof Error && error.cause !== undefined ? error.cause : error)})`,
    );
    throw new Error('search panel: failed');
  }
}
