ALTER TABLE "day_plans" ADD COLUMN "items" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "day_plans" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- Positions for lists stored in order, as spacedPositions in shared/src/kinds/positions.ts makes them.
CREATE FUNCTION taxa_position(n bigint) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', 2 + ((n - 1) / 61)::int, 1) || substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', 2 + ((n - 1) % 61)::int, 1)
$$;--> statement-breakpoint
CREATE FUNCTION taxa_positioned(items jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(item || jsonb_build_object('position', taxa_position(n)) ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements(items) WITH ORDINALITY AS t(item, n)
$$;--> statement-breakpoint
UPDATE "tasks" SET "checklist" = taxa_positioned("checklist") WHERE jsonb_array_length("checklist") > 0;--> statement-breakpoint
-- Logged checklists too, so undo still finds a checklist holding what a change left it at.
UPDATE "activity" SET "changes" = jsonb_set(
  "changes",
  '{checklist}',
  ("changes"->'checklist')
    || CASE WHEN jsonb_typeof("changes"->'checklist'->'from') = 'array'
      THEN jsonb_build_object('from', taxa_positioned("changes"->'checklist'->'from')) ELSE '{}'::jsonb END
    || CASE WHEN jsonb_typeof("changes"->'checklist'->'to') = 'array'
      THEN jsonb_build_object('to', taxa_positioned("changes"->'checklist'->'to')) ELSE '{}'::jsonb END
) WHERE "changes" ? 'checklist';--> statement-breakpoint
UPDATE "day_plans" SET "items" = (
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'position', taxa_position(n)) ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements_text("task_ids") WITH ORDINALITY AS t(id, n)
);--> statement-breakpoint
DROP FUNCTION taxa_positioned(jsonb);--> statement-breakpoint
DROP FUNCTION taxa_position(bigint);--> statement-breakpoint
ALTER TABLE "day_plans" DROP COLUMN "task_ids";
