import { and, desc, eq, inArray, isNull } from "drizzle-orm"
import type { TaskId } from "@taxa/shared/ids"
import { TaskStatus, type OccurrenceDay, type Task } from "@taxa/shared/tasks/task"
import { formatTaskRef } from "@taxa/shared/tasks/task-ref"
import { actorsNamed } from "../activity/actor-names.ts"
import type { Db } from "../database/database.ts"
import { domains, occurrences, tasks } from "../database/schema.ts"
import { recentOccurrencesOf } from "./occurrence-service.ts"
import { inProgressIdsOf, taskOf, type ItemTask } from "./task-rows.ts"
import type { FoundTask } from "./task-store.ts"

/** The tasks their checklists' items were made into, by id: their refs, and whether they're done. */
const itemTasksOf = async (db: Db, found: readonly FoundTask[]): Promise<Map<TaskId, ItemTask>> => {
  const ids = found.flatMap(({ row }) => row.checklist.flatMap(({ taskId }) => taskId ?? []))
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({ id: tasks.id, number: tasks.number, status: tasks.status, prefix: domains.prefix })
    .from(tasks)
    .innerJoin(domains, eq(domains.id, tasks.domainId))
    .where(and(inArray(tasks.id, ids), isNull(tasks.deletedAt)))
  return new Map(
    rows.map(({ id, number, status, prefix }) => [
      id,
      { ref: formatTaskRef(prefix, number), done: status === TaskStatus.DONE }
    ])
  )
}

/** Repeating tasks' latest occurrences, by task id, leaving out those taken back. */
const lastOccurrencesOf = async (db: Db, found: readonly FoundTask[]): Promise<Map<TaskId, OccurrenceDay>> => {
  const ids = found.flatMap(({ row }) => (row.repeat ? [row.id] : []))
  if (ids.length === 0) return new Map()
  const rows = await db
    .selectDistinctOn([occurrences.taskId], {
      taskId: occurrences.taskId,
      date: occurrences.date,
      outcome: occurrences.outcome
    })
    .from(occurrences)
    .where(and(inArray(occurrences.taskId, ids), isNull(occurrences.voidedAt)))
    .orderBy(occurrences.taskId, desc(occurrences.date))
  return new Map(rows.map(({ taskId, date, outcome }) => [taskId, { date, outcome }]))
}

export const tasksOf = async (db: Db, found: readonly FoundTask[]): Promise<Task[]> => {
  const actorOf = await actorsNamed(
    db,
    found.flatMap(({ row }) => inProgressIdsOf(row) ?? [])
  )
  const itemTasks = await itemTasksOf(db, found)
  const lastOccurrences = await lastOccurrencesOf(db, found)
  const recent = await recentOccurrencesOf(
    db,
    found.flatMap(({ row }) => (row.repeat?.times === undefined ? [] : [row.id]))
  )
  return found.map(({ row, prefix }) =>
    taskOf(row, prefix, actorOf, (id) => itemTasks.get(id), lastOccurrences.get(row.id), recent.get(row.id))
  )
}

export const taskFrom = async (db: Db, found: FoundTask): Promise<Task> => (await tasksOf(db, [found]))[0]!
