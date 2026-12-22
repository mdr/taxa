import { createRoute, z } from "@hono/zod-openapi"
import { ActivitySchema } from "@taxa/shared/activity/activity"
import type { Clock } from "@taxa/shared/clock"
import type { ServerLogger } from "../telemetry/log.ts"
import {
  ChangeStatusRequestSchema,
  UndoTaskRequestSchema,
  RecordOccurrenceRequestSchema,
  SetOccurrenceRequestSchema,
  CreateTaskRequestSchema,
  ListTasksQuerySchema,
  UpdateTaskRequestSchema
} from "@taxa/shared/tasks/task-requests"
import { TASKS_PATH, TaskSchema, type Task } from "@taxa/shared/tasks/task"
import { OccurrenceSchema } from "@taxa/shared/tasks/occurrence"
import { ChecklistRequestSchema } from "@taxa/shared/tasks/checklist"
import { listOccurrences } from "./occurrence-service.ts"
import { BIN_PATH, PurgedSchema } from "@taxa/shared/tasks/bin"
import type { Db } from "../database/database.ts"
import { BEARER, ChangeHeadersSchema, PROBLEMS, json, jsonBody, listOf } from "../http/openapi.ts"
import type { TaxaApp } from "../http/taxa-hono.ts"
import { CoreOp } from "@taxa/shared/kinds/kind"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import { getTask, listTasks, taskActivity } from "./task-service.ts"
import { askingOf } from "../kinds/op-door.ts"
import { createTask, taskOp } from "./task-ops.ts"
import { emptyBin, purgeTask } from "./task-purge.ts"

const TASK_PATH = `${TASKS_PATH}/{ref}`
const RefSchema = z.object({
  ref: z.string().openapi({ description: "The task: H-142, 142 (the prefix is optional) or its id", example: "H-142" })
})

const RefAndDateSchema = RefSchema.extend({
  date: z.string().openapi({ description: "The date the occurrence is for, YYYY-MM-DD", example: "2026-12-21" })
})

const routes = {
  list: createRoute({
    method: "get",
    path: TASKS_PATH,
    summary: "Tasks you can see, most urgent first",
    security: BEARER,
    request: { query: ListTasksQuerySchema },
    responses: { 200: json(listOf(TaskSchema), "The matching tasks"), ...PROBLEMS }
  }),
  create: createRoute({
    method: "post",
    path: TASKS_PATH,
    summary: "Create a task",
    description: "Without a domain, it goes in your Inbox. Send an Idempotency-Key header to make retries safe.",
    security: BEARER,
    request: { headers: ChangeHeadersSchema, ...jsonBody(CreateTaskRequestSchema) },
    responses: { 201: json(TaskSchema, "The new task"), ...PROBLEMS }
  }),
  get: createRoute({
    method: "get",
    path: TASK_PATH,
    summary: "One task",
    security: BEARER,
    request: { params: RefSchema },
    responses: { 200: json(TaskSchema, "The task, with its version in the ETag"), ...PROBLEMS }
  }),
  update: createRoute({
    method: "patch",
    path: TASK_PATH,
    summary: "Set and clear a task's fields",
    security: BEARER,
    request: { params: RefSchema, headers: ChangeHeadersSchema, ...jsonBody(UpdateTaskRequestSchema) },
    responses: { 200: json(TaskSchema, "The task as it is now"), ...PROBLEMS }
  }),
  status: createRoute({
    method: "post",
    path: `${TASK_PATH}/status`,
    summary: "Move a task to a status: OPEN, IN_PROGRESS, WAITING, DONE or CANCELLED",
    security: BEARER,
    request: { params: RefSchema, headers: ChangeHeadersSchema, ...jsonBody(ChangeStatusRequestSchema) },
    responses: { 200: json(TaskSchema, "The task as it is now"), ...PROBLEMS }
  }),
  recordOccurrence: createRoute({
    method: "post",
    path: `${TASK_PATH}/occurrences`,
    summary: "Do or skip a repeating task's occurrence, moving it on to its next date",
    description:
      "Give the date it's for, its scheduled date, so a retry can't do it twice: once it's moved on, that date is refused (409).",
    security: BEARER,
    request: { params: RefSchema, headers: ChangeHeadersSchema, ...jsonBody(RecordOccurrenceRequestSchema) },
    responses: { 200: json(TaskSchema, "The task, at its next date"), ...PROBLEMS }
  }),
  setOccurrence: createRoute({
    method: "put",
    path: `${TASK_PATH}/occurrences/{date}`,
    summary: "Do or skip a repeating task's occurrence for a date: one gone by, or the one it's at",
    description:
      "A date gone by is recorded, or what's recorded for it corrected (a day missed, done after all), and the task stays where it is. The date it's at is done or skipped and moves it on, as POST does. `on` is the day it was done, the date itself by default. Asking for what's recorded already changes nothing. Refused for a day to come, a day it doesn't come round, a day before it started repeating, or a day after the one it's still at.",
    security: BEARER,
    request: { params: RefAndDateSchema, headers: ChangeHeadersSchema, ...jsonBody(SetOccurrenceRequestSchema) },
    responses: { 200: json(TaskSchema, "The task as it is now"), ...PROBLEMS }
  }),
  checklist: createRoute({
    method: "post",
    path: `${TASK_PATH}/checklist`,
    summary: "Add, tick, reword or remove an item on a task's checklist, or make one a task of its own",
    description:
      "Items are named by id, as the task shows them. ADD adds lines (after an item, or at the end), TICK ticks or unticks one, RENAME rewords one, REMOVE takes one off, and MAKE_TASK makes one a task of its own, following on from this one, in the same domain: the item stays, ticked when that task is done.",
    security: BEARER,
    request: { params: RefSchema, headers: ChangeHeadersSchema, ...jsonBody(ChecklistRequestSchema) },
    responses: { 200: json(TaskSchema, "The task as it is now"), ...PROBLEMS }
  }),
  occurrences: createRoute({
    method: "get",
    path: `${TASK_PATH}/occurrences`,
    summary: "A repeating task's occurrences, done or skipped: its history, the latest first",
    security: BEARER,
    request: { params: RefSchema },
    responses: { 200: json(listOf(OccurrenceSchema), "Its occurrences"), ...PROBLEMS }
  }),
  delete: createRoute({
    method: "delete",
    path: TASK_PATH,
    summary: "Delete a task (it can be restored)",
    security: BEARER,
    request: { params: RefSchema, headers: ChangeHeadersSchema },
    responses: { 200: json(TaskSchema, "The deleted task"), ...PROBLEMS }
  }),
  restore: createRoute({
    method: "post",
    path: `${TASK_PATH}/restore`,
    summary: "Restore a deleted task",
    security: BEARER,
    request: { params: RefSchema, headers: ChangeHeadersSchema },
    responses: { 200: json(TaskSchema, "The restored task"), ...PROBLEMS }
  }),
  purge: createRoute({
    method: "post",
    path: `${TASK_PATH}/purge`,
    summary: "Delete a task in the bin for good",
    description:
      "What was written in it, and in its log, is wiped, and it can't be restored. A task left in the bin for 30 days goes this way by itself.",
    security: BEARER,
    request: { params: RefSchema },
    responses: { 200: json(PurgedSchema, "How many were deleted for good: 1"), ...PROBLEMS }
  }),
  emptyBin: createRoute({
    method: "post",
    path: `${BIN_PATH}/empty`,
    summary: "Delete every task in the bin for good",
    security: BEARER,
    responses: { 200: json(PurgedSchema, "How many were deleted for good"), ...PROBLEMS }
  }),
  undo: createRoute({
    method: "post",
    path: `${TASK_PATH}/undo`,
    summary: "Undo the change that brought a task to a version",
    description:
      "Whoever made it. A task added is deleted, a deleted one restored, and an edit or status change put back, unless what it changed has changed since (409). The undo is a change too: undo it to redo.",
    security: BEARER,
    request: { params: RefSchema, headers: ChangeHeadersSchema, ...jsonBody(UndoTaskRequestSchema) },
    responses: { 200: json(TaskSchema, "The task as it is now"), ...PROBLEMS }
  }),
  activity: createRoute({
    method: "get",
    path: `${TASK_PATH}/activity`,
    summary: "Every change to a task, oldest first, with who made it",
    security: BEARER,
    request: { params: RefSchema },
    responses: { 200: json(listOf(ActivitySchema), "The task's changes"), ...PROBLEMS }
  })
}

const etagOf = (task: Task): { etag: string } => ({ etag: `"${task.version}"` })

export const taskRoutes = (app: TaxaApp, db: Db, log: ServerLogger, clock: Clock): void => {
  const core = { db, log }
  app.openapi(routes.list, async (context) =>
    context.json({ items: await listTasks(db, context.var.caller, context.req.valid("query"), clock.now()) }, 200)
  )
  app.openapi(routes.create, async (context) => {
    const asking = askingOf(context.req.valid("header"))
    const task = await createTask(core, context.var.caller, context.req.valid("json"), clock.now(), asking)
    return context.json(task, 201, etagOf(task))
  })
  app.openapi(routes.get, async (context) => {
    const task = await getTask(db, context.var.caller, context.req.valid("param").ref)
    return context.json(task, 200, etagOf(task))
  })
  app.openapi(routes.update, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const task = await taskOp(
      core,
      context.var.caller,
      TaskOp.UPDATE,
      ref,
      context.req.valid("json"),
      clock.now(),
      asking
    )
    return context.json(task, 200, etagOf(task))
  })
  app.openapi(routes.status, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const task = await taskOp(
      core,
      context.var.caller,
      TaskOp.STATUS,
      ref,
      context.req.valid("json"),
      clock.now(),
      asking
    )
    return context.json(task, 200, etagOf(task))
  })
  app.openapi(routes.delete, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    return context.json(await taskOp(core, context.var.caller, CoreOp.DELETE, ref, {}, clock.now(), asking), 200)
  })
  app.openapi(routes.restore, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    return context.json(await taskOp(core, context.var.caller, CoreOp.RESTORE, ref, {}, clock.now(), asking), 200)
  })
  app.openapi(routes.purge, async (context) => {
    await purgeTask(db, log, context.var.caller, context.req.valid("param").ref, clock.now())
    return context.json({ purged: 1 }, 200)
  })
  app.openapi(routes.emptyBin, async (context) =>
    context.json({ purged: await emptyBin(db, log, context.var.caller, clock.now()) }, 200)
  )
  app.openapi(routes.recordOccurrence, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = context.req.valid("json")
    const task = await taskOp(core, context.var.caller, TaskOp.OCCURRENCE, ref, request, clock.now(), asking)
    return context.json(task, 200, etagOf(task))
  })
  app.openapi(routes.setOccurrence, async (context) => {
    const { ref, date } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = { ...context.req.valid("json"), date }
    const task = await taskOp(core, context.var.caller, TaskOp.SET_OCCURRENCE, ref, request, clock.now(), asking)
    return context.json(task, 200, etagOf(task))
  })
  app.openapi(routes.checklist, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = context.req.valid("json")
    const task = await taskOp(core, context.var.caller, TaskOp.CHECKLIST, ref, request, clock.now(), asking)
    return context.json(task, 200, etagOf(task))
  })
  app.openapi(routes.occurrences, async (context) =>
    context.json({ items: await listOccurrences(db, context.var.caller, context.req.valid("param").ref) }, 200)
  )
  app.openapi(routes.undo, async (context) => {
    const { ref } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const task = await taskOp(
      core,
      context.var.caller,
      CoreOp.UNDO,
      ref,
      context.req.valid("json"),
      clock.now(),
      asking
    )
    return context.json(task, 200, etagOf(task))
  })
  app.openapi(routes.activity, async (context) =>
    context.json({ items: await taskActivity(db, context.var.caller, context.req.valid("param").ref) }, 200)
  )
}
