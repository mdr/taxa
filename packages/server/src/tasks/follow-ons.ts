import { ProblemType } from "@taxa/shared/api/problem"
import { taskId as taskIdOf, type TaskId } from "@taxa/shared/ids"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import { parseTaskLookup } from "@taxa/shared/tasks/task-ref"
import { eq, sql } from "drizzle-orm"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { tasks } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { findTask } from "./task-store.ts"

/** Whether a task is on the trail back from another, that one included: the whole trail, however long. */
const onTrailBack = async (db: Db, from: TaskId, sought: TaskId): Promise<boolean> => {
  // `union`, not `union all`: a loop already there (made before this was checked) ends the walk, not hangs it.
  const found = await db.execute(sql`
    with recursive trail(id) as (
      select ${from}::uuid
      union
      select ${tasks.followsOnId} from ${tasks} join trail on ${tasks.id} = trail.id where ${tasks.followsOnId} is not null
    )
    select 1 from trail where id = ${sought}::uuid limit 1`)
  return (found as { rows: unknown[] }).rows.length > 0
}

/** Any number no other lock uses: whoever's linking a task to the one it follows on from holds it. */
const FOLLOW_ONS_LOCK = 7_340_212

/**
 * Whether following on from a task would make the trail a loop. Links are
 * checked and made one at a time, until the transaction ends: two made at
 * once, each fine alone, could make a loop between them.
 */
const makesLoop = async (tx: Db, taskId: TaskId | undefined, followsOnId: TaskId): Promise<boolean> => {
  // Saving the link locks this row too. Waiting for it while holding the lock below could be a deadlock.
  await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, followsOnId)).for("key share")
  await tx.execute(sql`select pg_advisory_xact_lock(${FOLLOW_ONS_LOCK})`)
  return taskId !== undefined && (await onTrailBack(tx, followsOnId, taskId))
}

/** Refuses to put back a link to a task that's come to follow on from this one since. */
export const refuseLoop = async (tx: Db, { changes }: LoggedChange, name: string, id: string): Promise<void> => {
  const from = changes["followsOnId"]?.from
  if (typeof from === "string" && (await makesLoop(tx, taskIdOf(id), taskIdOf(from))))
    throw new ProblemError(
      ProblemType.VERSION_CONFLICT,
      `Can't undo that: the task ${name} followed on from now follows on from it.`
    )
}

/**
 * The task named, by ref or id, for a task to follow on from: one the caller
 * can see, not deleted, and not the task itself or any that follows on from
 * it, which would make the trail a loop.
 */
export const followsOnIdFor = async (
  db: Db,
  caller: Caller,
  followsOn: string,
  taskId: TaskId | undefined
): Promise<TaskId> => {
  const lookup = parseTaskLookup(followsOn)
  if (!lookup)
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `${JSON.stringify(followsOn)} isn't a task: try H-142, 142 or an id.`
    )
  const { row } = await findTask(db, caller.user.id, lookup)
  if (row.deletedAt) throw new ProblemError(ProblemType.INVALID_REQUEST, "A task can't follow on from a deleted one.")
  if (await makesLoop(db, taskId, row.id))
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      "A task can't follow on from itself, or from one that follows on from it."
    )
  return row.id
}
