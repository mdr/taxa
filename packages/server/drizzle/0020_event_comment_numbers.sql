CREATE SEQUENCE "public"."event_numbers" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "number" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "number" integer;--> statement-breakpoint
UPDATE "comments" SET "number" = "numbered"."number" FROM (SELECT "id", row_number() OVER (PARTITION BY "task_id" ORDER BY "created_at", "id") AS "number" FROM "comments") AS "numbered" WHERE "comments"."id" = "numbered"."id";--> statement-breakpoint
UPDATE "events" SET "number" = "numbered"."number" FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS "number" FROM "events") AS "numbered" WHERE "events"."id" = "numbered"."id";--> statement-breakpoint
SELECT setval('event_numbers', (SELECT coalesce(max("number"), 0) FROM "events") + 1, false);--> statement-breakpoint
ALTER TABLE "comments" ALTER COLUMN "number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "number" SET DEFAULT nextval('event_numbers');--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "number" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "comments_task_number" ON "comments" USING btree ("task_id","number");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_number_unique" UNIQUE("number");
