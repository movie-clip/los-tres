CREATE TYPE "public"."category_filter_set" AS ENUM('none', 'engine_oil');--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "filter_set" "category_filter_set" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_group_filter_set_none" CHECK ("categories"."parent_id" IS NOT NULL OR "categories"."filter_set" = 'none');--> statement-breakpoint
-- S18.4 (AC 20, 33): the engine-oil category keeps its filters. Its address never changes (US-18.1 R2) and it could
-- not be removed before this story, so on a migrated database it is this one category row. Data, not a rule.
UPDATE "categories" SET "filter_set" = 'engine_oil' WHERE "slug" = 'aceite-de-motor' AND "parent_id" IS NOT NULL;