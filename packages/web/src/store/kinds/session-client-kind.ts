import { ProblemType } from "@taxa/shared/api/problem"
import type { SessionId, TaskId } from "@taxa/shared/ids"
import { isOp, KindName } from "@taxa/shared/kinds/kind"
import { Refusal } from "@taxa/shared/kinds/operation"
import { SESSION_KIND, SessionOp } from "@taxa/shared/sessions/kind/session-kind"
import { statusMoves, type SessionState } from "@taxa/shared/sessions/kind/session-state"
import type { CreateSessionRequest, Session, UpdateSessionRequest } from "@taxa/shared/sessions/session"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import { definedFields } from "@taxa/shared/objects"
import type { ClientKind, LocalContext } from "./client-kind.ts"
import { instantOf, isoOf } from "./local-names.ts"

const NAME = "the session"

const tasksIn = (context: LocalContext): ReadonlyMap<string, unknown> => context.records[KindName.TASK]

/** Every task planned has to be one that's here, as the server has it be one its asker can see. */
const refuseUnseen = (context: LocalContext, ids: readonly TaskId[]): void => {
  const missing = ids.filter((id) => !tasksIn(context).has(id))
  if (missing.length)
    throw new Refusal(ProblemType.NOT_FOUND, `There's no task ${missing.join(", ")} that you can see.`)
}

/** Sessions on the device, each its person's: see `ClientKind`. */
export const SESSION_CLIENT_KIND: ClientKind<SessionState, Session> = {
  kind: SESSION_KIND,
  idOf: ({ id }) => id,
  held: (session, { me }) => ({
    state: {
      userId: me.actor.user.id,
      startedAt: instantOf(session.startedAt)!,
      endsAt: instantOf(session.endsAt)!,
      items: session.items.map(({ task, minutes, spentMs, outcome }) => ({
        taskId: task.id,
        minutes,
        spentMs,
        ...(outcome && { outcome })
      })),
      current: session.current && { taskId: session.current.taskId, since: instantOf(session.current.since)! },
      note: session.note,
      endedAt: instantOf(session.endedAt)
    },
    version: session.version,
    deletedAt: undefined,
    uncreated: false,
    name: NAME
  }),
  shown: (id, _before, { state, version }, context) => {
    const tasks = context.records[KindName.TASK]
    return definedFields({
      id: id as SessionId,
      startedAt: isoOf(state.startedAt)!,
      endsAt: isoOf(state.endsAt)!,
      // Tasks no longer here are left out, as the server leaves out those you can't see.
      items: state.items.flatMap(({ taskId, minutes, spentMs, outcome }) => {
        const task = tasks.get(taskId)
        return task ? [definedFields({ task, minutes, spentMs, outcome })] : []
      }),
      current: state.current && { taskId: state.current.taskId, since: isoOf(state.current.since)! },
      note: state.note,
      endedAt: isoOf(state.endedAt),
      version
    }) as Session
  },
  said: (type, request, id) => (isOp(type, SessionOp.CREATE) ? { ...(request as CreateSessionRequest), id } : request),
  resolve: (type, request, id, context) => {
    if (isOp(type, SessionOp.CREATE)) {
      const { id: _id, endsAt, ...rest } = request as CreateSessionRequest
      refuseUnseen(
        context,
        rest.items.map(({ taskId }) => taskId as TaskId)
      )
      const open = [...context.records[KindName.SESSION].values()].some(
        (session) => session.id !== id && session.endedAt === undefined
      )
      if (open)
        throw new Refusal(ProblemType.SESSION_OPEN, "You're already in a session: end it before starting another.")
      return { ...rest, endsAt: Date.parse(endsAt) }
    }
    const { set, ...rest } = request as UpdateSessionRequest
    if (set?.items)
      refuseUnseen(
        context,
        set.items.map(({ taskId }) => taskId as TaskId)
      )
    const planned = context.records[KindName.SESSION].get(id)?.items.map(({ task }) => task.id) ?? []
    return {
      ...rest,
      set: set && { ...set, endsAt: set.endsAt === undefined ? undefined : Date.parse(set.endsAt) },
      visible: new Set(planned.filter((taskId) => tasksIn(context).has(taskId)))
    }
  },
  effects: (before, after, context) =>
    statusMoves(before, after).flatMap(({ taskId, to, from }) => {
      const task = context.records[KindName.TASK].get(taskId)
      return task && from.includes(task.status)
        ? [{ kind: KindName.TASK, type: TaskOp.STATUS, record: taskId, request: { status: to } }]
        : []
    })
}
