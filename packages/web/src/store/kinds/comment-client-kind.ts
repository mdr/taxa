import type { Comment } from "@taxa/shared/comments/comment"
import type { CommentRef } from "@taxa/shared/comments/comment-ref"
import type { CommentState } from "@taxa/shared/comments/kind/comment-fields"
import { COMMENT_KIND } from "@taxa/shared/comments/kind/comment-kind"
import { CommentOp } from "@taxa/shared/comments/kind/comment-operations"
import type { CommentId } from "@taxa/shared/ids"
import { isOp, KindName } from "@taxa/shared/kinds/kind"
import { definedFields } from "@taxa/shared/objects"
import type { ClientKind } from "./client-kind.ts"
import { instantOf, isoOf, taskNamedIn } from "./local-names.ts"

/** Comments on the device: see `ClientKind`. */
export const COMMENT_CLIENT_KIND: ClientKind<CommentState, Comment> = {
  kind: COMMENT_KIND,
  idOf: ({ id }) => id,
  held: (comment) => ({
    state: { taskId: comment.taskId, body: comment.body },
    version: comment.version,
    deletedAt: instantOf(comment.deletedAt),
    uncreated: false,
    name: "that comment"
  }),
  shown: (id, before, { state, deletedAt, version, at }, context) => {
    const task = context.records[KindName.TASK].get(state.taskId)
    const edited = before !== undefined && before.body !== state.body
    return definedFields({
      id: id as CommentId,
      ref: before?.ref ?? (`${task?.ref ?? "?"}/…` as CommentRef),
      taskId: state.taskId,
      author: before?.author ?? context.me.actor,
      body: state.body,
      createdAt: before?.createdAt ?? isoOf(at)!,
      editedAt: edited ? isoOf(at) : before?.editedAt,
      deletedAt: isoOf(deletedAt),
      withVersion: before?.withVersion,
      version
    }) as Comment
  },
  said: (type, request, _id, context) => {
    if (!isOp(type, CommentOp.CREATE)) return request
    const { task, ...rest } = request as { task: string }
    return { ...rest, task: taskNamedIn(context, task) }
  },
  resolve: (type, request) => {
    if (!isOp(type, CommentOp.CREATE)) return request
    const { task, body } = request as { task: string; body: string }
    return { taskId: task, body }
  }
}
