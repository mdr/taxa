import { and, asc, eq, inArray, isNull } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Comment } from "@taxa/shared/comments/comment"
import type { CommentId, TaskId } from "@taxa/shared/ids"
import { actorsNamed } from "../activity/actor-names.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { comments, domains, tasks } from "../database/schema.ts"
import { parseCommentLookup } from "@taxa/shared/comments/comment-ref"
import { formatTaskRef, type TaskLookup } from "@taxa/shared/tasks/task-ref"
import { ProblemError } from "../http/problem-error.ts"
import { findAnyTask, findTask } from "../tasks/task-store.ts"
import { authorIdsOf, commentOf, type CommentRow } from "./comment-rows.ts"

export const commentsOf = async (db: Db, rows: readonly CommentRow[]): Promise<Comment[]> => {
  const actorOf = await actorsNamed(db, rows.map(authorIdsOf))
  const found =
    rows.length === 0
      ? []
      : await db
          .select({ id: tasks.id, number: tasks.number, prefix: domains.prefix })
          .from(tasks)
          .innerJoin(domains, eq(domains.id, tasks.domainId))
          .where(inArray(tasks.id, [...new Set(rows.map(({ taskId }) => taskId))]))
  const refOf = new Map(found.map(({ id, number, prefix }) => [id, formatTaskRef(prefix, number)]))
  return rows.map((row) => commentOf(row, refOf.get(row.taskId)!, actorOf))
}

export const commentFrom = async (db: Db, row: CommentRow): Promise<Comment> => (await commentsOf(db, [row]))[0]!

const NOT_FOUND = (id: string): ProblemError =>
  new ProblemError(ProblemType.NOT_FOUND, `There's no comment ${id} that you can see.`)

/**
 * A comment, deleted or not, on a task the viewer can see, or on any if
 * there's no viewer; named by id or by ref (`H-142/3`). Locked for changing
 * when `lock` is set.
 */
export const findComment = async (
  db: Db,
  viewer: Caller | undefined,
  record: string,
  lock = false
): Promise<CommentRow> => {
  const lookup = parseCommentLookup(record)
  if (!lookup)
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `${JSON.stringify(record)} isn't a comment: try H-142/3 or an id.`
    )
  const taskSeen = (task: TaskLookup): Promise<{ row: { id: TaskId } }> =>
    (viewer ? findTask(db, viewer.user.id, task) : findAnyTask(db, task)).catch(() => {
      throw NOT_FOUND(record)
    })
  const named =
    lookup.type === "ID"
      ? eq(comments.id, lookup.id)
      : and(eq(comments.taskId, (await taskSeen(lookup.task)).row.id), eq(comments.number, lookup.number))
  const query = db.select().from(comments).where(named)
  const [row] = lock ? await query.for("update") : await query
  if (!row) throw NOT_FOUND(record)
  await taskSeen({ type: "ID", id: row.taskId })
  return row
}

export const commentIdExists = async (db: Db, id: CommentId): Promise<boolean> =>
  (await db.select({ id: comments.id }).from(comments).where(eq(comments.id, id))).length > 0

/** What the comments on each of these tasks say, leaving out deleted ones, oldest first. */
export const commentBodiesOf = async (db: Db, taskIds: readonly TaskId[]): Promise<Map<TaskId, string[]>> => {
  const bodies = new Map<TaskId, string[]>()
  if (taskIds.length === 0) return bodies
  const rows = await db
    .select({ taskId: comments.taskId, body: comments.body })
    .from(comments)
    .where(and(inArray(comments.taskId, [...taskIds]), isNull(comments.deletedAt)))
    .orderBy(asc(comments.createdAt))
  for (const { taskId, body } of rows) bodies.set(taskId, [...(bodies.get(taskId) ?? []), body])
  return bodies
}
