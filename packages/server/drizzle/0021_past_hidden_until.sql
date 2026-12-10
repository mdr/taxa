-- A hidden-until date now brings its task back to Today to reconsider, from the release on. Those already past
-- have had no effect, so they're cleared rather than all coming back at once. Repeating tasks keep theirs: it
-- moves with each occurrence.
UPDATE "tasks" SET "start" = NULL WHERE "start" <= CURRENT_DATE AND "repeat" IS NULL;
