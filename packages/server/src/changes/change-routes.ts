import { eq, inArray } from "drizzle-orm"
import { createMiddleware } from "hono/factory"
import { streamSSE } from "hono/streaming"
import type { MiddlewareHandler } from "hono"
import { CHANGED_EVENT, CHANGES_STREAM_PATH, HELLO_EVENT } from "@taxa/shared/api/changes"
import type { UserId } from "@taxa/shared/ids"
import type { Db } from "../database/database.ts"
import { domainMembers } from "../database/schema.ts"
import type { TaxaApp, TaxaEnv } from "../http/taxa-hono.ts"
import { LOG_CODES, type ServerLogger } from "../telemetry/log.ts"
import type { ChangeFeed } from "./change-feed.ts"
import { headOf } from "./feed.ts"

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])

/** How often a quiet stream says it's still there, so nothing between closes it as idle. */
const STILL_HERE_EVERY_MS = 25_000

/**
 * Who can see what someone changes: they themselves, and everyone sharing a
 * domain with them. More than some changes need, but never fewer: hearing of a
 * change only has a browser fetch again what it may see.
 */
const audienceOf = async (db: Db, userId: UserId): Promise<UserId[]> => {
  const theirs = db
    .select({ domainId: domainMembers.domainId })
    .from(domainMembers)
    .where(eq(domainMembers.userId, userId))
  const sharing = await db
    .selectDistinct({ userId: domainMembers.userId })
    .from(domainMembers)
    .where(inArray(domainMembers.domainId, theirs))
  return [...new Set([userId, ...sharing.map((member) => member.userId)])]
}

/**
 * Announces each change made through the API, once it's made: any request but
 * a read that succeeded. A change that can't be announced is still made; the
 * browsers that missed it catch up when next they fetch.
 */
export const announceChanges = (db: Db, feed: ChangeFeed, logger: ServerLogger): MiddlewareHandler<TaxaEnv> =>
  createMiddleware<TaxaEnv>(async (context, next) => {
    await next()
    const caller = context.get("caller") as TaxaEnv["Variables"]["caller"] | undefined
    if (SAFE_METHODS.has(context.req.method) || context.res.status >= 400 || !caller) return
    try {
      await feed.announce({ audience: await audienceOf(db, caller.user.id), head: await headOf(db) })
    } catch (error) {
      logger.warn(LOG_CODES.changes.announceFailed, "couldn't announce a change", {
        err: String(error),
        method: context.req.method,
        path: context.req.path
      })
    }
  })

/**
 * A stream of the changes its caller can see, as server-sent events, for as
 * long as it's open: first `hello`, with the server's build and the log's
 * head, then `changed` with the head after each change.
 */
export const changeRoutes = (app: TaxaApp, feed: ChangeFeed, db: Db, build: string): void => {
  app.get(CHANGES_STREAM_PATH, (context) => {
    const me = context.get("caller").user.id
    return streamSSE(context, async (stream) => {
      const stop = feed.listen(({ audience, head }) => {
        if (audience.includes(me)) stream.writeSSE({ event: CHANGED_EVENT, data: JSON.stringify({ head }) }).catch(stop)
      })
      stream.onAbort(stop)
      // Sent at once, so the browser knows it's following, and from where.
      await stream.writeSSE({ event: HELLO_EVENT, data: JSON.stringify({ build, head: await headOf(db) }) })
      while (!stream.aborted && !stream.closed) {
        await stream.sleep(STILL_HERE_EVERY_MS)
        await stream.write(": still here\n\n")
      }
      stop()
    })
  })
}
