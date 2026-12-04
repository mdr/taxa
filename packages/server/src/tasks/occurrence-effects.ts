import { inArray } from "drizzle-orm"
import { z } from "zod"
import type { FieldChange } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { dateIn } from "@taxa/shared/dates/plain-date"
import { OccurrenceIdSchema, type OccurrenceId, type TaskId } from "@taxa/shared/ids"
import { LoggedMissedSchema, LoggedOccurrenceSchema } from "@taxa/shared/tasks/kind/task-repeating"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import type { Version } from "@taxa/shared/units"
import type { Db } from "../database/database.ts"
import { occurrences } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import type { OpRun } from "../kinds/server-kind.ts"
import { recordedBy, restoredOccurrence } from "./occurrence-rows.ts"

/** The changes that record occurrences: the one done or skipped, and the days missed. */
const OCCURRENCE_CHANGES = ["occurrence", "missed"] as const

/**
 * Stores the occurrences a change to a repeating task logged: the one done
 * or skipped, and each day missed that it caught up, as of the version the
 * change brought the task to.
 */
export const occurrencesRecorded = async (
  { tx, caller, now }: OpRun,
  taskId: TaskId,
  taskVersion: Version,
  changes: Record<string, FieldChange>
): Promise<void> => {
  const recorded = { taskId, at: new Date(now), ...recordedBy(caller), taskVersion }
  const on = dateIn(caller.user.timeZone, now)
  const missed = z.array(LoggedMissedSchema).safeParse(changes["missed"]?.to)
  const occurrence = LoggedOccurrenceSchema.safeParse(changes["occurrence"]?.to)
  const values: (typeof occurrences.$inferInsert)[] = [
    ...(missed.success ? missed.data : []).map((day) => ({
      ...day,
      outcome: OccurrenceOutcome.MISSED,
      on,
      ...recorded
    })),
    ...(occurrence.success ? [{ ...occurrence.data, ...recorded }] : [])
  ]
  if (values.length > 0) await tx.insert(occurrences).values(values)
}

const idsIn = (logged: unknown): OccurrenceId[] => {
  const parsed = z.array(z.object({ id: OccurrenceIdSchema })).safeParse(Array.isArray(logged) ? logged : [logged])
  if (!parsed.success) throw new ProblemError(ProblemType.INVALID_REQUEST, "That change has nothing left to undo.")
  return parsed.data.map(({ id }) => id)
}

/**
 * Undoing a change that recorded occurrences: they're voided, kept for
 * redoing; undoing that undo brings them back, as of the task's new version.
 */
export const occurrencesReverted = async (
  tx: Db,
  now: number,
  taskVersion: Version,
  undone: Record<string, FieldChange>
): Promise<void> => {
  for (const key of OCCURRENCE_CHANGES) {
    const change = undone[key]
    if (!change) continue
    const recorded = change.to !== undefined
    await tx
      .update(occurrences)
      .set(recorded ? { voidedAt: new Date(now) } : restoredOccurrence(taskVersion))
      .where(inArray(occurrences.id, idsIn(recorded ? change.to : change.from)))
  }
}
