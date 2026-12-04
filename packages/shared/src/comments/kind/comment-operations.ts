import { z } from "zod"
import { ActivityType } from "../../activity/activity.ts"
import type { TaskId } from "../../ids.ts"
import { changesBetween } from "../../kinds/changes.ts"
import type { ChangingOperation, CreatingOperation } from "../../kinds/operation.ts"
import { AddCommentRequestSchema, EditCommentRequestSchema } from "../comment.ts"
import { COMMENT_FIELDS, type CommentState } from "./comment-fields.ts"

export enum CommentOp {
  CREATE = "CREATE",
  EDIT = "EDIT"
}

/** A new comment, and the task it's on, named as typed. */
const CreateCommentRequestSchema = AddCommentRequestSchema.extend({ task: z.string() })

type CreateComment = z.infer<typeof CreateCommentRequestSchema>
type EditComment = z.infer<typeof EditCommentRequestSchema>

/** A new comment with its task found: by id, not as typed. */
interface ResolvedCreate {
  taskId: TaskId
  body: string
}

const create: CreatingOperation<CommentState, CreateComment, ResolvedCreate> = {
  request: CreateCommentRequestSchema,
  creates: true,
  activity: ActivityType.COMMENT_ADDED,
  effects: false,
  offline: true,
  apply: ({ taskId, body }) => ({ state: { taskId, body }, changes: { body: { to: body } } })
}

const edit: ChangingOperation<CommentState, EditComment, EditComment> = {
  request: EditCommentRequestSchema,
  creates: false,
  activity: ActivityType.COMMENT_EDITED,
  effects: false,
  offline: true,
  apply: ({ state }, { body }) => {
    const after = { ...state, body }
    return { state: after, changes: changesBetween(COMMENT_FIELDS, state, after) }
  }
}

/** What can be done to a comment, besides what the core does to anything: delete, restore, undo. */
export const COMMENT_OPERATIONS = { [CommentOp.CREATE]: create, [CommentOp.EDIT]: edit }
