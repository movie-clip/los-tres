import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

import { FILTER_SETS } from '../filter-sets';
import { feeds } from './sources';

// PostgreSQL full-text vector (S5.4). Only ever written by the database, as the
// generated column below; no application code binds or reads a value of it.
const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

// S18.4: the filter set of a category, from the one list in src/db/filter-sets.ts.
export const categoryFilterSet = pgEnum('category_filter_set', FILTER_SETS);

export const categories = pgTable(
  'categories',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    parentId: integer('parent_id').references((): AnyPgColumn => categories.id, {
      onDelete: 'restrict',
    }),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // S18.4: which attribute filters the category's pages offer. A new row gets
    // 'none' from the store, whoever inserts it; written later only by the admin
    // tree writer (setCategoryFilterSet). A group (no parent) has 'none' (D-11).
    filterSet: categoryFilterSet('filter_set').notNull().default('none'),
  },
  (table) => [
    check('categories_group_filter_set_none', sql`${table.parentId} IS NOT NULL OR ${table.filterSet} = 'none'`),
  ],
);

export const products = pgTable(
  'products',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    brand: text('brand'),
    brandNormalised: text('brand_normalised'),
    partNumber: text('part_number'),
    partNumberNormalised: text('part_number_normalised'),
    ean: text('ean'),
    eanNormalised: text('ean_normalised'),
    description: text('description'),
    // The category a mapped feed category assigned. Null = unmapped = not
    // public. Two writers: the importer sets it from null only and never clears
    // it (D-3); the admin mapping writer (src/server/admin/category-mappings.ts,
    // S4.2) sets, moves and clears it when an admin saves a mapping.
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    // Set by an admin only (guardrail 1).
    isHidden: boolean('is_hidden').notNull().default(false),
    // S12.2: the product was created from a row of a collected feed (a marked product). Written once
    // by the importer's createProduct, never updated.
    isCollected: boolean('is_collected').notNull().default(false),
    // S15.3: the engine-oil attributes, in the stored forms of
    // src/server/category-attributes.ts (the closed sets live there only). Null
    // = absent; an array is never empty. Written by the importer only: at
    // creation, or filled once from null; never changed or cleared. Stored
    // whatever the category; the product page shows them only in a category
    // with the engine-oil filter set (S18.4).
    attrViscosity: text('attr_viscosity'),
    // Integer millilitres, never a float.
    attrVolumeMl: integer('attr_volume_ml'),
    attrAcea: text('attr_acea').array(),
    attrOilType: text('attr_oil_type'),
    attrApprovals: text('attr_approvals').array(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Searchable text (S5.4), generated and stored by PostgreSQL so the importer
    // never writes it and every insert or update refreshes it. The title is
    // stemmed and unaccented (public.search_es, viscosity codes folded by
    // public.search_fold_codes, D-6); the brand is unaccented only
    // (public.search_simple). The functions and configurations come from
    // migration 0005_search. Only the admin product search
    // (src/server/admin/products.ts) queries it; the public search builds its
    // match on read from the shown title (S7.7, textMatchIdsSql in
    // src/server/catalogue/product-text.ts).
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`to_tsvector('public.search_es'::regconfig, public.search_fold_codes(title)) || to_tsvector('public.search_simple'::regconfig, coalesce(brand, ''))`,
    ),
  },
  (table) => [
    index('products_ean_normalised_idx').on(table.eanNormalised),
    index('products_part_number_normalised_idx').on(table.partNumberNormalised),
    index('products_search_vector_idx').using('gin', table.searchVector),
    index('products_category_id_idx').on(table.categoryId),
    check('products_slug_format', sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check('products_attr_volume_ml_range', sql`${table.attrVolumeMl} BETWEEN 100 AND 220000`),
    check('products_attr_acea_nonempty', sql`cardinality(${table.attrAcea}) >= 1`),
    check('products_attr_approvals_nonempty', sql`cardinality(${table.attrApprovals}) >= 1`),
  ],
);

export const offers = pgTable(
  'offers',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    feedId: integer('feed_id')
      .notNull()
      .references(() => feeds.id, { onDelete: 'restrict' }),
    // The feed's own row id.
    externalId: text('external_id').notNull(),
    // Integer cents, EUR, IVA included (guardrail 4).
    priceCents: integer('price_cents').notNull(),
    // The feed's affiliate link. Kept for the /go slice; no public read returns it.
    url: text('url').notNull(),
    // The feed row's category cell, trimmed; null when empty. Feed data, so the
    // importer refreshes it on every import like the price.
    feedCategory: text('feed_category'),
    // Set by an admin only (guardrail 1).
    isHidden: boolean('is_hidden').notNull().default(false),
    // Waiting in the matching queue; nothing writes it until that slice.
    inReview: boolean('in_review').notNull().default(false),
    // Absent from this feed's latest import that passed the removal guard
    // (S3.3). Written by the importer only.
    isRemoved: boolean('is_removed').notNull().default(false),
    priceUpdatedAt: timestamp('price_updated_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // S7.7: the title and description of this offer's own feed row. Written by
    // the importer only: on insert, or filled once, together, while the title is
    // null (an offer stored before migration 0012); never changed or cleared
    // after (D-10). Null title = not filled yet; a set title with a null
    // description = the row had none. The product's own text is not this.
    title: text('title'),
    description: text('description'),
  },
  (table) => [
    unique('offers_feed_id_external_id_unique').on(table.feedId, table.externalId),
    index('offers_product_id_idx').on(table.productId),
    check('offers_price_cents_positive', sql`${table.priceCents} > 0`),
    check('offers_description_needs_title', sql`${table.title} IS NOT NULL OR ${table.description} IS NULL`),
  ],
);

// One feed's own category string mapped to one of our categories ("mapped
// once", mvp.md). Keyed per feed, not per network: merchant taxonomies differ
// within a network (D-1). Exact string match after trim.
export const feedCategoryMappings = pgTable(
  'feed_category_mappings',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    feedId: integer('feed_id')
      .notNull()
      .references(() => feeds.id, { onDelete: 'restrict' }),
    feedCategory: text('feed_category').notNull(),
    // Null = outside scope (S4.2, D-2): reviewed, deliberately not mapped.
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('feed_category_mappings_feed_id_feed_category_unique').on(
      table.feedId,
      table.feedCategory,
    ),
  ],
);
