import { createRoute, z } from "@hono/zod-openapi"
import type { Clock } from "@taxa/shared/clock"
import {
  DAY_PLANS_PATH,
  DayPlanSchema,
  type DayPlan,
  MoveInDayPlanRequestSchema,
  SetDayPlanRequestSchema
} from "@taxa/shared/days/day-plan"
import { DayPlanOp } from "@taxa/shared/days/kind/day-plan-operations"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { askingOf, opDoor } from "../kinds/op-door.ts"
import { BEARER, ChangeHeadersSchema, PROBLEMS, json, jsonBody } from "../http/openapi.ts"
import type { TaxaApp } from "../http/taxa-hono.ts"
import type { ServerLogger } from "../telemetry/log.ts"
import { dayOf } from "./day-plan-key.ts"
import { DAY_PLAN_SERVER_KIND } from "./day-plan-server-kind.ts"
import { getDayPlan } from "./day-plan-service.ts"

const DAY_PLAN_PATH = `${DAY_PLANS_PATH}/{date}`
const DateSchema = z.object({ date: z.string().openapi({ description: "The day, written YYYY-MM-DD" }) })

const routes = {
  get: createRoute({
    method: "get",
    path: DAY_PLAN_PATH,
    summary: "The order you mean to do a day's tasks in",
    description: "The day's tasks are those scheduled for it; this only orders them. With no plan, it's empty.",
    security: BEARER,
    request: { params: DateSchema },
    responses: { 200: json(DayPlanSchema, "The plan, with its version in the ETag"), ...PROBLEMS }
  }),
  set: createRoute({
    method: "put",
    path: DAY_PLAN_PATH,
    summary: "Put a day's tasks in order",
    description:
      "Replaces the order. Tasks you can't see are left out. To move one task without replacing the rest, which another device may be reordering too, move it instead.",
    security: BEARER,
    request: { params: DateSchema, headers: ChangeHeadersSchema, ...jsonBody(SetDayPlanRequestSchema) },
    responses: { 200: json(DayPlanSchema, "The plan as it is now"), ...PROBLEMS }
  }),
  move: createRoute({
    method: "post",
    path: `${DAY_PLAN_PATH}/move`,
    summary: "Move one task in a day's order",
    description:
      "Puts the task after another, before another, or first, leaving the rest where they are. A task not in the plan joins it; one to go after or before that isn't in it puts it last.",
    security: BEARER,
    request: { params: DateSchema, headers: ChangeHeadersSchema, ...jsonBody(MoveInDayPlanRequestSchema) },
    responses: { 200: json(DayPlanSchema, "The plan as it is now"), ...PROBLEMS }
  })
}

export const dayPlanRoutes = (app: TaxaApp, db: Db, log: ServerLogger, clock: Clock): void => {
  const core = { db, log }
  app.openapi(routes.get, async (context) => {
    const plan = await getDayPlan(db, context.var.caller, dayOf(context.req.valid("param").date))
    return context.json(plan, 200, { etag: `"${plan.version}"` })
  })
  const change = (
    caller: Caller,
    type: DayPlanOp,
    date: string,
    request: unknown,
    headers: z.infer<typeof ChangeHeadersSchema>
  ): Promise<DayPlan> =>
    opDoor(core, caller, DAY_PLAN_SERVER_KIND, type, dayOf(date), request, clock.now(), askingOf(headers))
  app.openapi(routes.set, async (context) => {
    const { req } = context
    const plan = await change(
      context.var.caller,
      DayPlanOp.SET,
      req.valid("param").date,
      req.valid("json"),
      req.valid("header")
    )
    return context.json(plan, 200, { etag: `"${plan.version}"` })
  })
  app.openapi(routes.move, async (context) => {
    const { req } = context
    const plan = await change(
      context.var.caller,
      DayPlanOp.MOVE,
      req.valid("param").date,
      req.valid("json"),
      req.valid("header")
    )
    return context.json(plan, 200, { etag: `"${plan.version}"` })
  })
}
