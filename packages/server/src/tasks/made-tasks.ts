import { desc, eq } from "drizzle-orm"
import { z } from "zod"
import { ActivityType, type FieldChange } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import type { TaskId } from "@taxa/shared/ids"
import { LoggedChecklistItemSchema } from "@taxa/shared/tasks/checklist"
import type { Db } from "../database/database.ts"
import { activity, comments, domains, tasks } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"

const itemsOf = (value: unknown): z.infer<typeof LoggedChecklistItemSchema>[] => {
  const parsed = z.array(LoggedChecklistItemSchema).safeParse(value)
  return parsed.success ? parsed.data : []
}

/**
 * The tasks a change to a checklist made of its items, and those it took
 * back: an item on the checklist before and after, linked to a task in one
 * and not the other. An item added or removed with its link isn't either.
 */
const linksChanged = (change: FieldChange | undefined): { made: TaskId[]; unmade: TaskId[] } => {
  const before = new Map(itemsOf(change?.from).map((item) => [item.id, item]))
  const made: TaskId[] = []
  const unmade: TaskId[] = []
  for (const item of itemsOf(change?.to)) {
    const was = before.get(item.id)
    if (was?.taskId === undefined && item.taskId !== undefined && was) made.push(item.taskId)
    if (was?.taskId !== undefined && item.taskId === undefined) unmade.push(was.taskId)
  }
  return { made, unmade }
}

/** A task's ref as people know it, however it was asked for. */
const refOf = async (tx: Db, id: TaskId): Promise<string> => {
  const [found] = await tx
    .select({ number: tasks.number, prefix: domains.prefix })
    .from(tasks)
    .leftJoin(domains, eq(domains.id, tasks.domainId))
    .where(eq(tasks.id, id))
  return found ? `${found.prefix ?? "IN"}-${found.number}` : "That task"
}

/**
 * Whether nothing's been done to a task since it was made, or brought back by
 * a redo: its last change is that, and no one's commented on it. Locked
 * first, so a change being made to it now is seen.
 */
const untouched = async (tx: Db, id: TaskId): Promise<boolean> => {
  await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id)).for("update")
  const [comment] = await tx.select({ id: comments.id }).from(comments).where(eq(comments.taskId, id)).limit(1)
  if (comment) return false
  const [last] = await tx
    .select({ type: activity.type, changes: activity.changes })
    .from(activity)
    .where(eq(activity.entityId, id))
    .orderBy(desc(activity.sequence))
    .limit(1)
  return (
    last?.type === ActivityType.TASK_CREATED ||
    (last?.type === ActivityType.TASK_RESTORED && last.changes["uncreated"] !== undefined)
  )
}

/**
 * Undoing a change to a checklist, the tasks it made of items go too, as if
 * never made, unless they've changed since; and those an undo took back
 * come back, redoing it, unless they've been deleted for good since.
 */
export const madeTasksReverted = async (
  tx: Db,
  changes: Record<string, FieldChange>,
  { uncreate, restore }: { uncreate: (id: TaskId) => Promise<void>; restore: (id: TaskId) => Promise<void> }
): Promise<void> => {
  const { made, unmade } = linksChanged(changes["checklist"])
  for (const id of made) {
    if (!(await untouched(tx, id)))
      throw new ProblemError(
        ProblemType.VERSION_CONFLICT,
        `${await refOf(tx, id)} has changed since it was made from the checklist, so undoing that would lose it: undo its changes first, or delete it.`
      )
    await uncreate(id)
  }
  for (const id of unmade) {
    const [row] = await tx
      .select({ uncreated: tasks.uncreated, purgedAt: tasks.purgedAt })
      .from(tasks)
      .where(eq(tasks.id, id))
    if (!row?.uncreated) continue
    if (row.purgedAt)
      throw new ProblemError(
        ProblemType.VERSION_CONFLICT,
        `${await refOf(tx, id)} has been deleted for good since, so that can't be redone.`
      )
    await restore(id)
  }
}
