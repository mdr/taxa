import { and, asc, eq, inArray, isNull } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Comment } from "@taxa/shared/comments/comment"
import type { CommentId, TaskId } from "@taxa/shared/ids"
import { actorsNamed } from "../activity/actor-names.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { comments } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { findAnyTask, findTask } from "../tasks/task-store.ts"
import { authorIdsOf, commentOf, type CommentRow } from "./comment-rows.ts"

export const commentsOf = async (db: Db, rows: readonly CommentRow[]): Promise<Comment[]> => {
  const actorOf = await actorsNamed(db, rows.map(authorIdsOf))
  return rows.map((row) => commentOf(row, actorOf))
}

export const commentFrom = async (db: Db, row: CommentRow): Promise<Comment> => (await commentsOf(db, [row]))[0]!

const NOT_FOUND = (id: CommentId): ProblemError =>
  new ProblemError(ProblemType.NOT_FOUND, `There's no comment ${id} that you can see.`)

/**
 * A comment, deleted or not, on a task the viewer can see, or on any if
 * there's no viewer; locked for changing when `lock` is set.
 */
export const findComment = async (
  db: Db,
  viewer: Caller | undefined,
  id: CommentId,
  lock = false
): Promise<CommentRow> => {
  const query = db.select().from(comments).where(eq(comments.id, id))
  const [row] = lock ? await query.for("update") : await query
  if (!row) throw NOT_FOUND(id)
  const task = { type: "ID", id: row.taskId } as const
  await (viewer ? findTask(db, viewer.user.id, task) : findAnyTask(db, task)).catch(() => {
    throw NOT_FOUND(id)
  })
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
