import { desc, and, eq, inArray, isNull } from "drizzle-orm"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { TaskId } from "@taxa/shared/ids"
import type { OccurrenceDay } from "@taxa/shared/tasks/task"
import type { Recorded } from "@taxa/shared/tasks/kind/task-repeating"
import type { Occurrence } from "@taxa/shared/tasks/occurrence"
import { actorsNamed } from "../activity/actor-names.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { occurrences } from "../database/schema.ts"
import { occurrenceActorIds, occurrenceOf } from "./occurrence-rows.ts"
import { lookupOf } from "./task-lookup.ts"
import { findTask } from "./task-store.ts"

/** A repeating task's occurrences, the latest first, leaving out those taken back. */
export const listOccurrences = async (db: Db, caller: Caller, ref: string): Promise<Occurrence[]> => {
  const { row: task } = await findTask(db, caller.user.id, lookupOf(ref))
  const rows = await db
    .select()
    .from(occurrences)
    .where(and(eq(occurrences.taskId, task.id), isNull(occurrences.voidedAt)))
    .orderBy(desc(occurrences.date))
  const actorOf = await actorsNamed(db, occurrenceActorIds(rows))
  return rows.map((row) => occurrenceOf(row, actorOf))
}

/** What's recorded for a task's date, if anything: what setting it again replaces. */
export const recordedFor = async (db: Db, taskId: TaskId, date: IsoDate): Promise<Recorded | undefined> => {
  const [row] = await db
    .select({ id: occurrences.id, outcome: occurrences.outcome, on: occurrences.on })
    .from(occurrences)
    .where(and(eq(occurrences.taskId, taskId), eq(occurrences.date, date), isNull(occurrences.voidedAt)))
  return row
}

/**
 * Enough recorded days to reach back to the Monday of last week, wherever
 * whoever asks is, so each can count this week's for their own today: a day
 * has one at most, and none is for a day to come.
 */
const RECENT_DAYS = 14

/** What's been recorded lately for each of some tasks repeating some times a week, oldest first, by task id. */
export const recentOccurrencesOf = async (
  db: Db,
  taskIds: readonly TaskId[]
): Promise<Map<TaskId, OccurrenceDay[]>> => {
  if (taskIds.length === 0) return new Map()
  const rows = await db
    .select({ taskId: occurrences.taskId, date: occurrences.date, outcome: occurrences.outcome })
    .from(occurrences)
    .where(and(inArray(occurrences.taskId, [...taskIds]), isNull(occurrences.voidedAt)))
    .orderBy(desc(occurrences.date))
  const recent = new Map<TaskId, OccurrenceDay[]>()
  for (const { taskId, date, outcome } of rows) {
    const days = recent.get(taskId) ?? []
    if (days.length < RECENT_DAYS) recent.set(taskId, [{ date, outcome }, ...days])
  }
  return recent
}

/** What's been recorded lately for a task: for one repeating some times a week, to count its week's. */
export const recentFor = async (db: Db, taskId: TaskId): Promise<OccurrenceDay[]> =>
  (await recentOccurrencesOf(db, [taskId])).get(taskId) ?? []
