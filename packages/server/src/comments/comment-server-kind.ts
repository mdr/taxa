import { eq, sql } from "drizzle-orm"
import type { CommentNumber } from "@taxa/shared/units"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Comment } from "@taxa/shared/comments/comment"
import type { CommentState } from "@taxa/shared/comments/kind/comment-fields"
import { COMMENT_KIND } from "@taxa/shared/comments/kind/comment-kind"
import { COMMENT_OPERATIONS, CommentOp } from "@taxa/shared/comments/kind/comment-operations"
import { commentId, type CommentId } from "@taxa/shared/ids"
import { comments } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { asAsked, bound, type ServerKind } from "../kinds/server-kind.ts"
import { LOG_CODES } from "../telemetry/log.ts"
import { lookupOf } from "../tasks/task-lookup.ts"
import { findAnyTask, findTask } from "../tasks/task-store.ts"
import { deletedAtFor, heldOf } from "./comment-rows.ts"
import { commentFrom, commentIdExists, findComment } from "./comment-store.ts"

export type CommentServerKind = ServerKind<CommentState, Comment, CommentId>

/** Comments as the server keeps them: in `comments`, seen by whoever sees their task, and changed only by their author. */
export const COMMENT_SERVER_KIND: CommentServerKind = {
  kind: COMMENT_KIND,
  operations: {
    [CommentOp.CREATE]: bound({
      operation: COMMENT_OPERATIONS.CREATE,
      code: LOG_CODES.comment.added,
      // Its task locked, so comments added at once are numbered one after another, and none lands on one being deleted for good.
      resolve: async ({ tx, caller }, { task, body }) => ({
        taskId: (await findTask(tx, caller.user.id, lookupOf(task), true)).row.id,
        body
      })
    }),
    [CommentOp.EDIT]: bound({ operation: COMMENT_OPERATIONS.EDIT, code: LOG_CODES.comment.edited, resolve: asAsked })
  },
  codes: {
    deleted: LOG_CODES.comment.deleted,
    restored: LOG_CODES.comment.restored,
    undone: LOG_CODES.comment.undone
  },
  idOf: commentId,
  entityOf: (id) => id,
  domainOf: async (tx, { taskId }) => (await findAnyTask(tx, { type: "ID", id: taskId })).row.domainId,
  // Whoever sees its task: the task's domain, narrowed to one person while it's in their Inbox.
  audience: async (tx, { taskId }) => {
    const { row } = await findAnyTask(tx, { type: "ID", id: taskId })
    return { domainId: row.domainId, userId: row.inboxUserId ?? undefined }
  },
  find: async (tx, viewer, record) => {
    const row = await findComment(tx, viewer, record, true)
    return { id: row.id, held: heldOf(row) }
  },
  // A person's comments are theirs, and so are their agents'; an agent can change only its own.
  mayChange: async (tx, caller, id) => {
    const row = await findComment(tx, undefined, id)
    if (row.userId !== caller.user.id || (caller.agent && row.agentId !== caller.agent.id))
      throw new ProblemError(
        ProblemType.FORBIDDEN,
        "Only whoever wrote a comment, or the person whose agent wrote it, can change it."
      )
  },
  exists: commentIdExists,
  insert: async (tx, id, { taskId, body }, { caller, madeAt }) => {
    await tx.insert(comments).values({
      id,
      number: sql<CommentNumber>`(select coalesce(max(${comments.number}), 0) + 1 from ${comments} where ${comments.taskId} = ${taskId})`,
      taskId,
      userId: caller.user.id,
      agentId: caller.agent?.id,
      agentContext: caller.agentContext,
      body,
      createdAt: new Date(madeAt),
      version: 1
    })
  },
  save: async (tx, id, { outcome: { state, deletion, changes }, version, now }) => {
    await tx
      .update(comments)
      .set({
        body: state.body,
        ...(changes["body"] && { editedAt: new Date(now) }),
        ...(deletion && { deletedAt: deletedAtFor(deletion, now) }),
        version
      })
      .where(eq(comments.id, id))
  },
  shown: async (tx, id) => commentFrom(tx, await findComment(tx, undefined, id)),
  logged: (comment) => ({
    name: "a comment",
    fields: { taskId: comment.taskId, commentId: comment.id, version: comment.version }
  }),
  effects: () => Promise.resolve(),
  refusesByRecord: true,
  refuseUndo: () => Promise.resolve()
}
