import { and, asc, eq, isNull } from "drizzle-orm"
import type { Comment } from "@taxa/shared/comments/comment"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { comments } from "../database/schema.ts"
import { lookupOf } from "../tasks/task-lookup.ts"
import { findTask } from "../tasks/task-store.ts"
import { commentFrom, commentsOf, findComment } from "./comment-store.ts"

/** A task's comments, oldest first, leaving out deleted ones. */
export const listComments = async (db: Db, caller: Caller, ref: string): Promise<Comment[]> => {
  const { row: task } = await findTask(db, caller.user.id, lookupOf(ref))
  const rows = await db
    .select()
    .from(comments)
    .where(and(eq(comments.taskId, task.id), isNull(comments.deletedAt)))
    .orderBy(asc(comments.createdAt), asc(comments.id))
  return commentsOf(db, rows)
}

/** A comment, deleted or not, so one deleted can be looked at and restored. */
export const getComment = async (db: Db, caller: Caller, record: string): Promise<Comment> =>
  commentFrom(db, await findComment(db, caller, record))
