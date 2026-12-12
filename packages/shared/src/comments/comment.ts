import { z } from "zod"
import { VersionSchema } from "../domains/domain.ts"
import { ActorSchema } from "../identity/actor.ts"
import { CommentIdSchema, TaskIdSchema } from "../ids.ts"
import { CommentRefSchema } from "./comment-ref.ts"

export const COMMENTS_PATH = "/api/comments"

/** The longest a comment can be, as notes can. */
const MAX_COMMENT_LENGTH = 100_000

const BodySchema = z.string().trim().min(1).max(MAX_COMMENT_LENGTH)

/** A dated entry in a task's history, from a person or an agent: what happened, not what the task is. */
export const CommentSchema = z.object({
  id: CommentIdSchema,
  /** How it's named to people: `H-142/3`, the third comment on H-142. */
  ref: CommentRefSchema,
  taskId: TaskIdSchema,
  author: ActorSchema,
  /** Markdown. */
  body: z.string(),
  createdAt: z.iso.datetime(),
  /** When its author last changed it. */
  editedAt: z.iso.datetime().optional(),
  /** When it was deleted, if it has been: it can be restored. Lists leave deleted comments out. */
  deletedAt: z.iso.datetime().optional(),
  /** The version of its task that the change it came with brought it to: the timeline shows them together. */
  withVersion: VersionSchema.optional(),
  version: VersionSchema
})

export type Comment = z.infer<typeof CommentSchema>

/** A comment to save with a change to its task, shown with it in the timeline: why, or what happened. */
export const CommentWithChangeSchema = BodySchema.optional()

export const AddCommentRequestSchema = z.strictObject({
  /** Chosen by the client (a UUIDv7), so it can show the comment at once. */
  id: CommentIdSchema.optional(),
  body: BodySchema
})

export type AddCommentRequest = z.input<typeof AddCommentRequestSchema>

export const EditCommentRequestSchema = z.strictObject({ body: BodySchema })

export const UndoCommentRequestSchema = z.strictObject({
  /** The version the change to undo brought the comment to. */
  version: z.number().int().min(1)
})

export type EditCommentRequest = z.input<typeof EditCommentRequestSchema>
