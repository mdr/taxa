import { createRoute, z } from "@hono/zod-openapi"
import { ActivitySchema } from "@taxa/shared/activity/activity"
import type { Clock } from "@taxa/shared/clock"
import {
  CreateEventRequestSchema,
  EVENTS_PATH,
  EventSchema,
  ListEventsQuerySchema,
  UndoEventRequestSchema,
  UpdateEventRequestSchema,
  type Event
} from "@taxa/shared/events/event"
import { EventOp } from "@taxa/shared/events/kind/event-operations"
import { CoreOp } from "@taxa/shared/kinds/kind"
import type { Db } from "../database/database.ts"
import { askingOf } from "../kinds/op-door.ts"
import { BEARER, ChangeHeadersSchema, PROBLEMS, json, jsonBody, listOf } from "../http/openapi.ts"
import type { TaxaApp } from "../http/taxa-hono.ts"
import type { ServerLogger } from "../telemetry/log.ts"
import { addEvent, eventOp } from "./event-ops.ts"
import { eventActivity, getEvent, listEvents } from "./event-service.ts"

const IdSchema = z.object({
  id: z.string().openapi({ description: "The event: H-E7, E7 (the prefix is optional) or its id", example: "H-E7" })
})
const EVENT_PATH = `${EVENTS_PATH}/{id}`

const routes = {
  list: createRoute({
    method: "get",
    path: EVENTS_PATH,
    summary: "Events on some days, in the order they happen",
    description: "Those touching any day from `from` to `to`; today and the next six days if not given.",
    security: BEARER,
    request: { query: ListEventsQuerySchema },
    responses: { 200: json(listOf(EventSchema), "The events, whole days first on each day"), ...PROBLEMS }
  }),
  add: createRoute({
    method: "post",
    path: EVENTS_PATH,
    summary: "Add an event: something happening at a time or on some days",
    description:
      "Firm unless it says otherwise. Send an Idempotency-Key header, or choose the id, to make retries safe.",
    security: BEARER,
    request: { headers: ChangeHeadersSchema, ...jsonBody(CreateEventRequestSchema) },
    responses: { 201: json(EventSchema, "The new event"), ...PROBLEMS }
  }),
  get: createRoute({
    method: "get",
    path: EVENT_PATH,
    summary: "An event, deleted or not",
    description: "A deleted one has `deletedAt`, and can be restored.",
    security: BEARER,
    request: { params: IdSchema },
    responses: { 200: json(EventSchema, "The event"), ...PROBLEMS }
  }),
  update: createRoute({
    method: "patch",
    path: EVENT_PATH,
    summary: "Change an event",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema, ...jsonBody(UpdateEventRequestSchema) },
    responses: { 200: json(EventSchema, "The event as it is now"), ...PROBLEMS }
  }),
  delete: createRoute({
    method: "delete",
    path: EVENT_PATH,
    summary: "Delete an event (it can be restored)",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema },
    responses: { 200: json(EventSchema, "The deleted event"), ...PROBLEMS }
  }),
  restore: createRoute({
    method: "post",
    path: `${EVENT_PATH}/restore`,
    summary: "Restore a deleted event",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema },
    responses: { 200: json(EventSchema, "The restored event"), ...PROBLEMS }
  }),
  undo: createRoute({
    method: "post",
    path: `${EVENT_PATH}/undo`,
    summary: "Undo the change that brought an event to a version",
    description:
      "Whoever made it. An event added is deleted, a deleted one restored, and a change put back, unless what it changed has changed since (409). The undo is a change too: undo it to redo.",
    security: BEARER,
    request: { params: IdSchema, headers: ChangeHeadersSchema, ...jsonBody(UndoEventRequestSchema) },
    responses: { 200: json(EventSchema, "The event as it is now"), ...PROBLEMS }
  }),
  activity: createRoute({
    method: "get",
    path: `${EVENT_PATH}/activity`,
    summary: "Every change to an event, oldest first, with who made it",
    security: BEARER,
    request: { params: IdSchema },
    responses: { 200: json(listOf(ActivitySchema), "The event's changes"), ...PROBLEMS }
  })
}

const etagOf = (event: Event): { etag: string } => ({ etag: `"${event.version}"` })

export const eventRoutes = (app: TaxaApp, db: Db, log: ServerLogger, clock: Clock): void => {
  const core = { db, log }
  app.openapi(routes.list, async (context) =>
    context.json({ items: await listEvents(db, context.var.caller, context.req.valid("query"), clock.now()) }, 200)
  )
  app.openapi(routes.add, async (context) => {
    const asking = askingOf(context.req.valid("header"))
    const event = await addEvent(core, context.var.caller, context.req.valid("json"), clock.now(), asking)
    return context.json(event, 201, etagOf(event))
  })
  app.openapi(routes.get, async (context) => {
    const event = await getEvent(db, context.var.caller, context.req.valid("param").id)
    return context.json(event, 200, etagOf(event))
  })
  app.openapi(routes.update, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = context.req.valid("json")
    const event = await eventOp(core, context.var.caller, EventOp.UPDATE, id, request, clock.now(), asking)
    return context.json(event, 200, etagOf(event))
  })
  app.openapi(routes.delete, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    return context.json(await eventOp(core, context.var.caller, CoreOp.DELETE, id, {}, clock.now(), asking), 200)
  })
  app.openapi(routes.restore, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    return context.json(await eventOp(core, context.var.caller, CoreOp.RESTORE, id, {}, clock.now(), asking), 200)
  })
  app.openapi(routes.undo, async (context) => {
    const { id } = context.req.valid("param")
    const asking = askingOf(context.req.valid("header"))
    const request = context.req.valid("json")
    const event = await eventOp(core, context.var.caller, CoreOp.UNDO, id, request, clock.now(), asking)
    return context.json(event, 200, etagOf(event))
  })
  app.openapi(routes.activity, async (context) =>
    context.json({ items: await eventActivity(db, context.var.caller, context.req.valid("param").id) }, 200)
  )
}
