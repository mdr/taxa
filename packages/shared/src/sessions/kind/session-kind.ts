import type { z } from "zod"
import type { TaskId } from "../../ids.ts"
import { changesBetween, changesFromNothing } from "../../kinds/changes.ts"
import { KeyRule, KindName, MergeRule, ScopeType, type FieldRule, type Kind } from "../../kinds/kind.ts"
import type { ChangingOperation, CreatingOperation } from "../../kinds/operation.ts"
import type { Instant } from "../../units.ts"
import { CreateSessionRequestSchema, UpdateSessionRequestSchema } from "../session.ts"
import { newSession, updateSession, type SessionState, type SessionUpdate } from "./session-state.ts"

export enum SessionOp {
  CREATE = "CREATE",
  /** Finish or stop the task under way, replan, start a task, or end it: one request, in that order. */
  UPDATE = "UPDATE"
}

const value = (label: string, more: Partial<FieldRule> = {}): FieldRule => ({ rule: MergeRule.VALUE, label, ...more })

const SESSION_FIELDS: Record<keyof SessionState, FieldRule> = {
  userId: value("person", { server: true }),
  startedAt: value("start", { instant: true, server: true }),
  endsAt: value("end", { instant: true }),
  items: { rule: MergeRule.LIST, label: "plan" },
  current: value("task under way"),
  note: { rule: MergeRule.TEXT, label: "note" },
  endedAt: value("ending", { instant: true })
}

type CreateSession = z.infer<typeof CreateSessionRequestSchema>

/** A new session with its end as an instant. */
type ResolvedCreate = Omit<CreateSession, "id" | "endsAt"> & { endsAt: Instant }

type UpdateSession = z.infer<typeof UpdateSessionRequestSchema>

/** A change with its times as instants, and the session's tasks its asker can see (others weren't shown them). */
type ResolvedUpdate = SessionUpdate & { visible: ReadonlySet<TaskId> }

const create: CreatingOperation<SessionState, CreateSession, ResolvedCreate> = {
  request: CreateSessionRequestSchema,
  creates: true,
  effects: true,
  offline: false,
  apply: ({ endsAt, items, start }, { actor, now }) => {
    const state = newSession(actor.userId, endsAt, items, start, now)
    return { state, changes: changesFromNothing(SESSION_FIELDS, state) }
  }
}

const update: ChangingOperation<SessionState, UpdateSession, ResolvedUpdate> = {
  request: UpdateSessionRequestSchema,
  creates: false,
  effects: true,
  offline: false,
  apply: ({ state }, { visible, ...request }, { now }) => {
    const after = updateSession(state, request, now, visible)
    return { state: after, changes: changesBetween(SESSION_FIELDS, state, after) }
  }
}

/** What can be done to a session. */
export const SESSION_OPERATIONS = { [SessionOp.CREATE]: create, [SessionOp.UPDATE]: update }

/**
 * Sessions, as a synced kind: each its person's alone, with no history, and
 * never deleted. Their changes move their tasks on, through the tasks' own
 * operations, in the same transaction.
 */
export const SESSION_KIND: Kind<SessionState> = {
  name: KindName.SESSION,
  noun: "session",
  format: 1,
  key: KeyRule.ID,
  scope: { type: ScopeType.PERSON, person: "userId" },
  fields: SESSION_FIELDS,
  operations: SESSION_OPERATIONS,
  history: undefined
}
