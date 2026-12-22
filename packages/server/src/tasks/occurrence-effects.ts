import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm"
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
 * change brought the task to. One that corrects another voids it first.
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
  const replaced = LoggedOccurrenceSchema.safeParse(changes["occurrence"]?.from)
  if (replaced.success)
    await tx
      .update(occurrences)
      .set({ voidedAt: new Date(now) })
      .where(eq(occurrences.id, replaced.data.id))
  if (values.length > 0) await tx.insert(occurrences).values(values)
}

const idsIn = (logged: unknown): OccurrenceId[] => {
  if (logged === undefined) return []
  const parsed = z.array(z.object({ id: OccurrenceIdSchema })).safeParse(Array.isArray(logged) ? logged : [logged])
  if (!parsed.success) throw new ProblemError(ProblemType.INVALID_REQUEST, "That change has nothing left to undo.")
  return parsed.data.map(({ id }) => id)
}

const CHANGED_SINCE = "A day this recorded has been recorded again since: undo that first."

/**
 * Undoing a change that recorded occurrences: those it recorded are voided,
 * kept for redoing, and those it replaced brought back, as of the task's new
 * version; undoing that undo does the reverse. Refused if a day it recorded
 * has been recorded again since.
 */
export const occurrencesReverted = async (
  tx: Db,
  now: number,
  taskVersion: Version,
  undone: Record<string, FieldChange>
): Promise<void> => {
  const changes = OCCURRENCE_CHANGES.flatMap((key) => (undone[key] ? [undone[key]] : []))
  const voided = changes.flatMap(({ to }) => idsIn(to))
  const restored = changes.flatMap(({ from }) => idsIn(from))
  if (voided.length > 0) {
    const gone = await tx
      .select({ id: occurrences.id })
      .from(occurrences)
      .where(and(inArray(occurrences.id, voided), isNotNull(occurrences.voidedAt)))
    if (gone.length > 0) throw new ProblemError(ProblemType.VERSION_CONFLICT, CHANGED_SINCE)
    await tx
      .update(occurrences)
      .set({ voidedAt: new Date(now) })
      .where(inArray(occurrences.id, voided))
  }
  if (restored.length > 0) {
    const rows = await tx
      .select({ taskId: occurrences.taskId, date: occurrences.date })
      .from(occurrences)
      .where(inArray(occurrences.id, restored))
    for (const { taskId, date } of rows) {
      const [taken] = await tx
        .select({ id: occurrences.id })
        .from(occurrences)
        .where(and(eq(occurrences.taskId, taskId), eq(occurrences.date, date), isNull(occurrences.voidedAt)))
      if (taken) throw new ProblemError(ProblemType.VERSION_CONFLICT, CHANGED_SINCE)
    }
    await tx.update(occurrences).set(restoredOccurrence(taskVersion)).where(inArray(occurrences.id, restored))
  }
}
