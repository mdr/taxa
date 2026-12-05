import { createRoute, z } from "@hono/zod-openapi"
import { CHANGES_PATH, FeedPageSchema, SNAPSHOT_PATH, SnapshotPageSchema } from "@taxa/shared/api/changes"
import { domainId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { Db } from "../database/database.ts"
import { BEARER, PROBLEMS, json } from "../http/openapi.ts"
import type { TaxaApp } from "../http/taxa-hono.ts"
import { readFeed, readSnapshot } from "./feed.ts"

const feedRoute = createRoute({
  method: "get",
  path: CHANGES_PATH,
  summary: "What's changed since a point in the change log",
  description:
    "Each record changed since `since` that the caller can see, once, as it is now (`PUT`), or `GONE` if they can no longer see it; `SCOPE` when they've joined or left a domain. Read again from `cursor` while `more`. A 410 (`CURSOR_TOO_OLD`) means start again from the snapshot.",
  security: BEARER,
  request: {
    query: z.object({
      since: z.coerce.number().int().min(0).openapi({ description: "The cursor last read, or 0", example: 4812 }),
      feedId: z.string().optional().openapi({ description: "The feed the cursor came from" })
    })
  },
  responses: { 200: json(FeedPageSchema, "What's changed"), ...PROBLEMS }
})

const snapshotRoute = createRoute({
  method: "get",
  path: SNAPSHOT_PATH,
  summary: "Everything the caller can see, a page at a time",
  description:
    "Pages of up to 500 records, kind by kind and by id: ask for `next` until there isn't one. Then read the feed from the first page's `cursor`. With `domain`, only that domain's.",
  security: BEARER,
  request: {
    query: z.object({
      kind: z.enum(KindName).default(KindName.TASK),
      after: z.string().optional().openapi({ description: "The last id of the page before" }),
      domain: z.uuid().optional().openapi({ description: "Only this domain's records" })
    })
  },
  responses: { 200: json(SnapshotPageSchema, "A page of records"), ...PROBLEMS }
})

export const feedRoutes = (app: TaxaApp, db: Db): void => {
  app.openapi(feedRoute, async (context) => {
    const { since, feedId } = context.req.valid("query")
    return context.json(await readFeed(db, context.var.caller, { since, feedId }), 200)
  })
  app.openapi(snapshotRoute, async (context) => {
    const { kind, after, domain } = context.req.valid("query")
    const page = await readSnapshot(db, context.var.caller, {
      kind,
      after,
      domainId: domain === undefined ? undefined : domainId(domain)
    })
    return context.json(page, 200)
  })
}
