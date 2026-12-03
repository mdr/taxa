import { createRoute, z } from "@hono/zod-openapi"
import { ActivitySchema } from "@taxa/shared/activity/activity"
import type { Clock } from "@taxa/shared/clock"
import {
  CreateEventRequestSchema,
  EVENTS_PATH,
  EventSchema,
  ListEventsQuerySchema,
  UndoEventRequestSchema,
  UpdateEventRequestSchema
} from "@taxa/shared/events/event"
import { EventIdSchema } from "@taxa/shared/ids"
import type { Db } from "../database/database.ts"
import { onceFor } from "../http/idempotency.ts"
import { ifMatchVersion } from "../http/if-match.ts"
import { BEARER, IfMatchHeaderSchema, PROBLEMS, json, jsonBody, listOf } from "../http/openapi.ts"
import type { TaxaApp } from "../http/taxa-hono.ts"
import type { ServerLogger } from "../telemetry/log.ts"
import {
  addEvent,
  deleteEvent,
  eventActivity,
  getEvent,
  listEvents,
  restoreEvent,
  updateEvent
} from "./event-service.ts"
import { undoEvent } from "./event-undo.ts"

const IdSchema = z.object({ id: EventIdSchema })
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
    request: jsonBody(CreateEventRequestSchema),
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
    request: { params: IdSchema, headers: IfMatchHeaderSchema, ...jsonBody(UpdateEventRequestSchema) },
    responses: { 200: json(EventSchema, "The event as it is now"), ...PROBLEMS }
  }),
  delete: createRoute({
    method: "delete",
    path: EVENT_PATH,
    summary: "Delete an event (it can be restored)",
    security: BEARER,
    request: { params: IdSchema, headers: IfMatchHeaderSchema },
    responses: { 200: json(EventSchema, "The deleted event"), ...PROBLEMS }
  }),
  restore: createRoute({
    method: "post",
    path: `${EVENT_PATH}/restore`,
    summary: "Restore a deleted event",
    security: BEARER,
    request: { params: IdSchema },
    responses: { 200: json(EventSchema, "The restored event"), ...PROBLEMS }
  }),
  undo: createRoute({
    method: "post",
    path: `${EVENT_PATH}/undo`,
    summary: "Undo the change that brought an event to a version",
    description:
      "Whoever made it. An event added is deleted, a deleted one restored, and a change put back, unless what it changed has changed since (409). The undo is a change too: undo it to redo.",
    security: BEARER,
    request: { params: IdSchema, ...jsonBody(UndoEventRequestSchema) },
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

export const eventRoutes = (app: TaxaApp, db: Db, log: ServerLogger, clock: Clock): void => {
  app.openapi(routes.list, async (context) =>
    context.json({ items: await listEvents(db, context.var.caller, context.req.valid("query"), clock.now()) }, 200)
  )
  app.openapi(routes.add, async (context) => {
    const { caller } = context.var
    const now = clock.now()
    const event = await onceFor(db, context, caller, now, () =>
      addEvent(db, log, caller, context.req.valid("json"), now)
    )
    return context.json(event, 201, { etag: `"${event.version}"` })
  })
  app.openapi(routes.get, async (context) => {
    const event = await getEvent(db, context.var.caller, context.req.valid("param").id)
    return context.json(event, 200, { etag: `"${event.version}"` })
  })
  app.openapi(routes.update, async (context) => {
    const ifMatch = ifMatchVersion(context.req.valid("header")["if-match"])
    const { id } = context.req.valid("param")
    const event = await updateEvent(db, log, context.var.caller, id, context.req.valid("json"), ifMatch, clock.now())
    return context.json(event, 200, { etag: `"${event.version}"` })
  })
  app.openapi(routes.delete, async (context) => {
    const ifMatch = ifMatchVersion(context.req.valid("header")["if-match"])
    const { id } = context.req.valid("param")
    return context.json(await deleteEvent(db, log, context.var.caller, id, ifMatch, clock.now()), 200)
  })
  app.openapi(routes.restore, async (context) =>
    context.json(await restoreEvent(db, log, context.var.caller, context.req.valid("param").id, clock.now()), 200)
  )
  app.openapi(routes.undo, async (context) => {
    const { id } = context.req.valid("param")
    const event = await undoEvent(db, log, context.var.caller, id, context.req.valid("json").version, clock.now())
    return context.json(event, 200, { etag: `"${event.version}"` })
  })
  app.openapi(routes.activity, async (context) =>
    context.json({ items: await eventActivity(db, context.var.caller, context.req.valid("param").id) }, 200)
  )
}
