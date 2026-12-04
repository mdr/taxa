import { and, eq, isNull } from "drizzle-orm"
import type { z } from "zod"
import { sessionId as newSessionId, uuidv7 } from "@taxa/shared/ids"
import { SessionOp } from "@taxa/shared/sessions/kind/session-kind"
import type { CreateSessionRequestSchema, Session, UpdateSessionRequestSchema } from "@taxa/shared/sessions/session"
import type { Instant } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { sessions } from "../database/schema.ts"
import type { Core } from "../kinds/apply-op.ts"
import { opDoor, type Asking } from "../kinds/op-door.ts"
import { recordOf } from "./session-rows.ts"
import { findSession, SESSION_SERVER_KIND, shownSession } from "./session-server-kind.ts"

/** Your session under way, if there is one. */
export const currentSession = async (db: Db, caller: Caller): Promise<Session | undefined> => {
  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, caller.user.id), isNull(sessions.endedAt)))
  return row ? shownSession(db, recordOf(row)) : undefined
}

export const getSession = async (db: Db, caller: Caller, id: string): Promise<Session> =>
  shownSession(db, await findSession(db, caller, id))

/** Starts a session, with the id its maker chose or one made here, moving its first task on with it. */
export const createSession = (
  core: Core,
  caller: Caller,
  request: z.infer<typeof CreateSessionRequestSchema>,
  now: Instant,
  asking: Asking
): Promise<Session> =>
  opDoor(
    core,
    caller,
    SESSION_SERVER_KIND,
    SessionOp.CREATE,
    request.id ?? newSessionId(uuidv7(now)),
    request,
    now,
    asking
  )

/** Changes a session, moving its tasks on with it. */
export const updateSession = (
  core: Core,
  caller: Caller,
  id: string,
  request: z.infer<typeof UpdateSessionRequestSchema>,
  now: Instant,
  asking: Asking
): Promise<Session> => opDoor(core, caller, SESSION_SERVER_KIND, SessionOp.UPDATE, id, request, now, asking)
