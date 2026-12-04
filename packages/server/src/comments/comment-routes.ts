import { createRoute, z } from "@hono/zod-openapi"
import type { Clock } from "@taxa/shared/clock"
import {
  AddCommentRequestSchema,
  COMMENTS_PATH,
  CommentSchema,
  EditCommentRequestSchema,
  UndoCommentRequestSchema,
  type Comment
} from "@taxa/shared/comments/comment"
import { CommentOp } from "@taxa/shared/comments/kind/comment-operations"
import { CoreOp } from "@taxa/shared/kinds/kind"
import { TASKS_PATH } from "@taxa/shared/tasks/task"
import type { Db } from "../database/database.ts"
import { askingOf } from "../kinds/op-door.ts"
import { BEARER, ChangeHeadersSchema, PROBLEMS, json, jsonBody, listOf } from "../http/openapi.ts"
import { ProblemSchema } from "@taxa/shared/api/problem"
import type { TaxaApp } from "../http/taxa-hono.ts"
import type { ServerLogger } from "../telemetry/log.ts"
import { addComment, commentOp } from "./comment-ops.ts"
import { getComment, listComments } from "./comment-service.ts"

const TaskRefSchema = z.object({
  ref: z.string().openapi({ description: "The task: H-142, 142 (the prefix is optional) or its id", example: "H-142" })
})
const IdSchema = z.object({
  id: z.string().openapi({ description: "The comment: H-142/3 (the third on H-142) or its id", example: "H-142/3" })
})
const COMMENT_PATH = `${COMMENTS_PATH}/{id}`
const CHANGE_PROBLEMS = { ...PROBLEMS, 403: json(ProblemSchema, "Someone else wrote it") }

const routes = {
  list: createRoute({
    method: "get",
    path: `${TASKS_PATH}/{ref}/comments`,
    summary: "A task's comments, oldest first",
    security: BEARER,
    request: { params: TaskRefSchema },
    responses: { 200: json(listOf(CommentSchema), "Its comments, leaving out deleted ones"), ...PROBLEMS }
  }),
  add: createRoute({
    method: "post",
    path: `${TASKS_PATH}/{ref}/comments`,
    summary: "Comment on a task: what's happened, or progress on it",
    description:
      "Doesn't change the task, nor its version. Send an Idempotency-Key header, or choose the id, to make retries safe.",
    security: BEARER,
    request: { params: TaskRefSchema, headers: ChangeHeadersSchema, ...jsonBody(AddCommentRequestSchema) },
    responses: { 201: json(CommentSchema, "The new comment"), ...PROBLEMS }
  }),
  get: createRoute({
    method: "get",
    path: COMMENT_PATH,
    summary: "A comment, deleted or not",
    description: "A deleted one has `deletedAt`, and can be restored.",
    security: BEARER,
    request: { params: IdSchema },
    responses: { 200: json(CommentSchema, "The comment"), ...PROBLEMS }
  }),
  edit: createRoute({
    method: "patch",
    path: COMMENT_PATH,
    summary: "Change what a comment of yours says",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema, ...jsonBody(EditCommentRequestSchema) },
    responses: { 200: json(CommentSchema, "The comment as it is now"), ...CHANGE_PROBLEMS }
  }),
  delete: createRoute({
    method: "delete",
    path: COMMENT_PATH,
    summary: "Delete a comment of yours (it can be restored)",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema },
    responses: { 200: json(CommentSchema, "The deleted comment"), ...CHANGE_PROBLEMS }
  }),
  undo: createRoute({
    method: "post",
    path: `${COMMENT_PATH}/undo`,
    summary: "Undo the change that brought a comment of yours to a version",
    description:
      "A comment added or restored is deleted, a deleted one restored, and an edit put back, unless it's been changed since (409). The undo is a change too: undo it to redo.",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema, ...jsonBody(UndoCommentRequestSchema) },
    responses: { 200: json(CommentSchema, "The comment as it is now"), ...CHANGE_PROBLEMS }
  }),
  restore: createRoute({
    method: "post",
    path: `${COMMENT_PATH}/restore`,
    summary: "Restore a comment of yours that was deleted",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema },
    responses: { 200: json(CommentSchema, "The restored comment"), ...CHANGE_PROBLEMS }
  })
}

const etagOf = (comment: Comment): { etag: string } => ({ etag: `"${comment.version}"` })

export const commentRoutes = (app: TaxaApp, db: Db, log: ServerLogger, clock: Clock): void => {
  const core = { db, log }
  app.openapi(routes.list, async (context) =>
    context.json({ items: await listComments(db, context.var.caller, context.req.valid("param").ref) }, 200)
  )
  app.openapi(routes.add, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = context.req.valid("json")
    const comment = await addComment(core, context.var.caller, ref, request, clock.now(), asking)
    return context.json(comment, 201, etagOf(comment))
  })
  app.openapi(routes.get, async (context) => {
    const comment = await getComment(db, context.var.caller, context.req.valid("param").id)
    return context.json(comment, 200, etagOf(comment))
  })
  app.openapi(routes.edit, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = context.req.valid("json")
    const comment = await commentOp(core, context.var.caller, CommentOp.EDIT, id, request, clock.now(), asking)
    return context.json(comment, 200, etagOf(comment))
  })
  app.openapi(routes.delete, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    return context.json(await commentOp(core, context.var.caller, CoreOp.DELETE, id, {}, clock.now(), asking), 200)
  })
  app.openapi(routes.undo, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = context.req.valid("json")
    const comment = await commentOp(core, context.var.caller, CoreOp.UNDO, id, request, clock.now(), asking)
    return context.json(comment, 200, etagOf(comment))
  })
  app.openapi(routes.restore, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    return context.json(await commentOp(core, context.var.caller, CoreOp.RESTORE, id, {}, clock.now(), asking), 200)
  })
}
