ALTER TABLE "offers" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_description_needs_title" CHECK ("offers"."title" IS NOT NULL OR "offers"."description" IS NULL);--> statement-breakpoint
-- S7.7 (US-7.7 AC 27): the creating offer of each stored product takes the product's text, once.
-- The creating offer is the product's lowest-id offer, accepted only when its created_at equals the
-- product's (one import transaction inserts both). Every other offer stays empty until the next
-- ordinary import fills it from its own row. No product row is written.
UPDATE "offers" o SET "title" = p."title", "description" = p."description"
FROM "products" p
WHERE o."product_id" = p."id"
  AND o."created_at" = p."created_at"
  AND o."id" = (SELECT min(o2."id") FROM "offers" o2 WHERE o2."product_id" = p."id");