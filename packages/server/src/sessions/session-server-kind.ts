import { and, eq, isNull } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import { SessionIdSchema, sessionId, type SessionId, type TaskId } from "@taxa/shared/ids"
import { SESSION_KIND, SESSION_OPERATIONS, SessionOp } from "@taxa/shared/sessions/kind/session-kind"
import type { SessionState } from "@taxa/shared/sessions/kind/session-state"
import type { Session } from "@taxa/shared/sessions/session"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { sessions } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { bound, type ServerKind } from "../kinds/server-kind.ts"
import { LOG_CODES } from "../telemetry/log.ts"
import { findTasksWithIds } from "../tasks/task-store.ts"
import { tasksOf } from "../tasks/tasks-shown.ts"
import { moveTasks } from "./session-effects.ts"
import { recordOf, sessionOf, sessionValues, type SessionRecord } from "./session-rows.ts"

const NAME = "the session"

/** Of these tasks, the ids of those this person can see. */
const visibleOf = async (tx: Db, caller: Caller, ids: readonly TaskId[]): Promise<Set<TaskId>> =>
  new Set((await findTasksWithIds(tx, caller.user.id, ids)).map(({ row }) => row.id))

/** Every task planned has to be one the caller can see. */
const refuseUnseen = async (tx: Db, caller: Caller, ids: readonly TaskId[]): Promise<void> => {
  const visible = await visibleOf(tx, caller, ids)
  const missing = ids.filter((id) => !visible.has(id))
  if (missing.length)
    throw new ProblemError(ProblemType.NOT_FOUND, `There's no task ${missing.join(", ")} that you can see.`)
}

/** One of the caller's sessions, locked if asked. */
export const findSession = async (tx: Db, caller: Caller, id: string, forUpdate = false): Promise<SessionRecord> => {
  const parsed = SessionIdSchema.safeParse(id)
  if (!parsed.success) throw new ProblemError(ProblemType.NOT_FOUND, `You have no session ${id}.`)
  const query = tx
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, parsed.data), eq(sessions.userId, caller.user.id)))
  const [row] = forUpdate ? await query.for("update") : await query
  if (!row) throw new ProblemError(ProblemType.NOT_FOUND, `You have no session ${id}.`)
  return recordOf(row)
}

/** As the API shows it, with each task as its person sees it now. */
export const shownSession = async (tx: Db, record: SessionRecord): Promise<Session> => {
  const ids = record.state.items.map(({ taskId }) => taskId)
  const tasks = await tasksOf(tx, await findTasksWithIds(tx, record.userId, ids))
  return sessionOf(record, new Map(tasks.map((task) => [task.id, task])))
}

/** Sessions as the server keeps them: in `sessions`, each its person's alone. */
export const SESSION_SERVER_KIND: ServerKind<SessionState, Session, SessionId> = {
  kind: SESSION_KIND,
  operations: {
    [SessionOp.CREATE]: bound({
      operation: SESSION_OPERATIONS.CREATE,
      code: LOG_CODES.session.created,
      resolve: async ({ tx, caller }, { id: _id, endsAt, ...request }) => {
        await refuseUnseen(
          tx,
          caller,
          request.items.map(({ taskId }) => taskId)
        )
        const [open] = await tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(and(eq(sessions.userId, caller.user.id), isNull(sessions.endedAt)))
        if (open)
          throw new ProblemError(
            ProblemType.SESSION_OPEN,
            "You're already in a session: end it before starting another."
          )
        return { ...request, endsAt: Date.parse(endsAt) }
      }
    }),
    [SessionOp.UPDATE]: bound({
      operation: SESSION_OPERATIONS.UPDATE,
      code: LOG_CODES.session.changed,
      codeFor: ({ state }) => (state.endedAt === undefined ? undefined : LOG_CODES.session.ended),
      resolve: async ({ tx, caller }, { set, ...request }, { held }) => {
        if (set?.items)
          await refuseUnseen(
            tx,
            caller,
            set.items.map(({ taskId }) => taskId)
          )
        const planned = held?.state.items.map(({ taskId }) => taskId) ?? []
        return {
          ...request,
          set: set && { ...set, endsAt: set.endsAt === undefined ? undefined : Date.parse(set.endsAt) },
          visible: await visibleOf(tx, caller, planned)
        }
      }
    })
  },
  idOf: sessionId,
  domainOf: () => Promise.resolve(undefined),
  audience: (_tx, { userId }) => Promise.resolve({ userId }),
  find: async (tx, viewer, record) => {
    if (!viewer) throw new Error("a session is only found for its person")
    const { id, version, state } = await findSession(tx, viewer, record, true)
    return { id, held: { state, version, deletedAt: undefined, uncreated: false, name: NAME } }
  },
  exists: async (tx, id) => (await tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, id))).length > 0,
  insert: async (tx, id, state, { caller, now, madeAt }) => {
    await tx.insert(sessions).values({
      id,
      userId: caller.user.id,
      ...sessionValues(state),
      createdAt: new Date(madeAt),
      updatedAt: new Date(now),
      version: 1
    })
  },
  save: async (tx, id, { outcome: { state }, version, now }) => {
    await tx
      .update(sessions)
      .set({ ...sessionValues(state), updatedAt: new Date(now), version })
      .where(eq(sessions.id, id))
  },
  shown: async (tx, id) => {
    const [row] = await tx.select().from(sessions).where(eq(sessions.id, id))
    if (!row) throw new Error(`no session ${id}`)
    return shownSession(tx, recordOf(row))
  },
  logged: (session) => ({
    name: "a session",
    fields: {
      sessionId: session.id,
      version: session.version,
      taskId: session.current?.taskId,
      tasks: session.items.length
    }
  }),
  effects: moveTasks
}
