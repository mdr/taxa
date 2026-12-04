import { createRoute, z } from "@hono/zod-openapi"
import { ActivitySchema, TIMELINE_PATH } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { KindName } from "@taxa/shared/kinds/kind"
import { activityOf } from "../activity/activity-store.ts"
import type { EntityId } from "../activity/entity-id.ts"
import type { Caller } from "../auth/caller.ts"
import { COMMENT_SERVER_KIND } from "../comments/comment-server-kind.ts"
import type { Db } from "../database/database.ts"
import { EVENT_SERVER_KIND } from "../events/event-server-kind.ts"
import { BEARER, PROBLEMS, json, listOf } from "../http/openapi.ts"
import { ProblemError } from "../http/problem-error.ts"
import type { TaxaApp } from "../http/taxa-hono.ts"
import { TASK_SERVER_KIND } from "../tasks/task-server-kind.ts"

/** What a timeline needs of a kind bound to the server: whether it keeps a history, and who may see a record. */
interface Timelined {
  kind: { noun: string; history: unknown }
  find(tx: Db, viewer: Caller | undefined, record: string): Promise<{ id: EntityId }>
}

/** The kinds that keep a history. */
const KINDS: Partial<Record<KindName, Timelined>> = {
  [KindName.TASK]: TASK_SERVER_KIND,
  [KindName.EVENT]: EVENT_SERVER_KIND,
  [KindName.COMMENT]: COMMENT_SERVER_KIND
}

const route = createRoute({
  method: "get",
  path: `${TIMELINE_PATH}/{kind}/{record}`,
  summary: "Every change to a task, an event or a comment, oldest first, with who made it",
  description:
    "The same as a task's or an event's own activity, for any kind that keeps a history. The record is its id, or its ref: H-142, H-E7 or H-142/3.",
  security: BEARER,
  request: {
    params: z.object({
      kind: z.enum(KindName),
      record: z.string().openapi({ description: "Its id, or its ref: H-142, H-E7 or H-142/3", example: "H-142" })
    })
  },
  responses: { 200: json(listOf(ActivitySchema), "Its changes"), ...PROBLEMS }
})

export const timelineRoutes = (app: TaxaApp, db: Db): void => {
  app.openapi(route, async (context) => {
    const { kind, record } = context.req.valid("param")
    const serverKind = KINDS[kind]
    if (!serverKind?.kind.history) throw new ProblemError(ProblemType.INVALID_REQUEST, `A ${kind} keeps no timeline.`)
    const { id } = await serverKind.find(db, context.var.caller, record)
    return context.json({ items: await activityOf(db, id) }, 200)
  })
}
