CREATE TABLE "admin_second_factors" (
	"user_id" text PRIMARY KEY NOT NULL,
	"sealed_key" text NOT NULL,
	"stamp" text NOT NULL,
	"last_step" integer,
	"failed_codes" integer DEFAULT 0 NOT NULL,
	"locks" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_second_factors_failed_codes_range" CHECK ("admin_second_factors"."failed_codes" between 0 and 4),
	CONSTRAINT "admin_second_factors_locks_range" CHECK ("admin_second_factors"."locks" between 0 and 3)
);
--> statement-breakpoint
ALTER TABLE "admin_second_factors" ADD CONSTRAINT "admin_second_factors_user_id_admin_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- US-2.2 (AC 48): a session made before the second factor existed was opened by a password alone, so all of them end
-- here, once. Every admin then needs a key from enrol-admin to sign in again.
DELETE FROM "admin_sessions";
