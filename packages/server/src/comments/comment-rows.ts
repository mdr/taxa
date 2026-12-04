import type { Comment } from "@taxa/shared/comments/comment"
import { formatCommentRef } from "@taxa/shared/comments/comment-ref"
import type { CommentState } from "@taxa/shared/comments/kind/comment-fields"
import type { Actor } from "@taxa/shared/identity/actor"
import type { ActorIds } from "@taxa/shared/identity/actor-ids"
import type { TaskRef } from "@taxa/shared/tasks/task-ref"
import { Deletion, type Held } from "@taxa/shared/kinds/operation"
import type { comments } from "../database/schema.ts"

export type CommentRow = typeof comments.$inferSelect

export const authorIdsOf = (row: CommentRow): ActorIds => ({
  userId: row.userId,
  agentId: row.agentId ?? undefined,
  agentContext: row.agentContext ?? undefined
})

export const commentOf = (row: CommentRow, task: TaskRef, actorOf: (ids: ActorIds) => Actor): Comment => ({
  id: row.id,
  ref: formatCommentRef(task, row.number),
  taskId: row.taskId,
  author: actorOf(authorIdsOf(row)),
  body: row.body,
  createdAt: row.createdAt.toISOString(),
  ...(row.editedAt && { editedAt: row.editedAt.toISOString() }),
  ...(row.deletedAt && { deletedAt: row.deletedAt.toISOString() }),
  ...(row.withVersion !== null && { withVersion: row.withVersion }),
  version: row.version
})

/** A comment as operations find it. */
export const heldOf = (row: CommentRow): Held<CommentState> => ({
  state: { taskId: row.taskId, body: row.body },
  version: row.version,
  deletedAt: row.deletedAt?.getTime(),
  uncreated: false,
  name: "that comment"
})

/** What deleting its task for good leaves of a comment. */
export const PURGED_COMMENT = { body: "", agentContext: null }

/** A record's deletion, as stored: when it was deleted, or nothing once restored. */
export const deletedAtFor = (deletion: Deletion, now: number): Date | null =>
  deletion === Deletion.RESTORE ? null : new Date(now)
