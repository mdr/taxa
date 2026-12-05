CREATE TABLE "change_log" (
	"sequence" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"record_id" text NOT NULL,
	"version" integer NOT NULL,
	"fields" text[] NOT NULL,
	"domain_id" uuid,
	"left_domain_id" uuid,
	"user_id" uuid,
	"actor_user_id" uuid,
	"actor_agent_id" uuid,
	"op_id" text
);
--> statement-breakpoint
CREATE TABLE "server_meta" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "change_log_domain" ON "change_log" USING btree ("domain_id","sequence");--> statement-breakpoint
CREATE INDEX "change_log_left_domain" ON "change_log" USING btree ("left_domain_id","sequence");--> statement-breakpoint
CREATE INDEX "change_log_user" ON "change_log" USING btree ("user_id","sequence");--> statement-breakpoint
-- The feed's id: a database restored from a backup keeps it, but its log's head falls back, which the feed also checks.
INSERT INTO "server_meta" ("key", "value") VALUES ('feed_id', gen_random_uuid()::text);
