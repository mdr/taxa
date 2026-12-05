import { createRoute } from "@hono/zod-openapi"
import { OPS_PATH, OpAnswerSchema, OpBodySchema, type OpBody } from "@taxa/shared/api/ops"
import { KindName } from "@taxa/shared/kinds/kind"
import type { OpAnswer, OpRequest } from "@taxa/shared/kinds/operation"
import type { Clock } from "@taxa/shared/clock"
import type { Instant } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import { COMMENT_SERVER_KIND } from "../comments/comment-server-kind.ts"
import type { Db } from "../database/database.ts"
import { DAY_PLAN_SERVER_KIND } from "../days/day-plan-server-kind.ts"
import { EVENT_SERVER_KIND } from "../events/event-server-kind.ts"
import { BEARER, PROBLEMS, json, jsonBody } from "../http/openapi.ts"
import type { TaxaApp } from "../http/taxa-hono.ts"
import type { ServerLogger } from "../telemetry/log.ts"
import { SESSION_SERVER_KIND } from "../sessions/session-server-kind.ts"
import { TASK_SERVER_KIND } from "../tasks/task-server-kind.ts"
import { applyOp, type Core } from "./apply-op.ts"
import { ProblemType } from "@taxa/shared/api/problem"
import { ProblemError } from "../http/problem-error.ts"

const opsRoute = createRoute({
  method: "post",
  path: OPS_PATH,
  summary: "One operation on a record of any kind",
  description:
    "What the web app sends from its queue of changes made offline or not yet sent. The same core as each kind's own routes: `id` makes a retry safe, `seen` reports what this replaced, and `madeAt` says when the person made it. Agents and the CLI use the kinds' own routes.",
  security: BEARER,
  request: jsonBody(OpBodySchema),
  responses: { 200: json(OpAnswerSchema, "What it came to"), ...PROBLEMS }
})

/** Applies one operation with its kind's rules. */
const applyAnyOp = (core: Core, caller: Caller, body: OpBody, now: Instant): Promise<OpAnswer<unknown>> => {
  const op: OpRequest = {
    id: body.id,
    type: body.type,
    record: body.record,
    request: body.request,
    ifMatch: undefined,
    seen: body.seen,
    madeAt: body.madeAt === undefined ? undefined : Date.parse(body.madeAt),
    base: body.base
  }
  switch (body.kind) {
    case KindName.TASK:
      return applyOp(core, caller, TASK_SERVER_KIND, op, now)
    case KindName.EVENT:
      return applyOp(core, caller, EVENT_SERVER_KIND, op, now)
    case KindName.COMMENT:
      return applyOp(core, caller, COMMENT_SERVER_KIND, op, now)
    case KindName.DAY_PLAN:
      return applyOp(core, caller, DAY_PLAN_SERVER_KIND, op, now)
    case KindName.SESSION:
      return applyOp(core, caller, SESSION_SERVER_KIND, op, now)
  }
}

export const opsRoutes = (app: TaxaApp, db: Db, log: ServerLogger, clock: Clock): void => {
  const core = { db, log }
  app.openapi(opsRoute, async (context) => {
    const body = context.req.valid("json")
    if (body.person !== undefined && body.person !== context.var.caller.user.id)
      throw new ProblemError(ProblemType.UNAUTHENTICATED, "This change was made by someone else, signed in before.")
    const answer = await applyAnyOp(core, context.var.caller, body, clock.now())
    return context.json(answer, 200)
  })
}
