import type { ActivityType } from "@taxa/shared/activity/activity"
import { KindName } from "@taxa/shared/kinds/kind"
import { Refusal } from "@taxa/shared/kinds/operation"
import type { QueuedOp } from "../outbox/queued-op.ts"
import type { Records } from "../store-records.ts"
import type { ClientKind, Effect, LocalContext } from "./client-kind.ts"
import { COMMENT_CLIENT_KIND } from "./comment-client-kind.ts"
import { DAY_PLAN_CLIENT_KIND } from "./day-plan-client-kind.ts"
import { EVENT_CLIENT_KIND } from "./event-client-kind.ts"
import { appliedLocally, type Local } from "./local-apply.ts"
import { SESSION_CLIENT_KIND } from "./session-client-kind.ts"
import { TASK_CLIENT_KIND } from "./task-client-kind.ts"

/** A kind on the device, its records and requests taken as they come. */
export interface QueuedKind {
  apply(op: QueuedOp, context: LocalContext): Local<unknown>
  said(type: string, request: unknown, id: string, context: LocalContext, newId: () => string): unknown
  idOf(value: unknown, context: LocalContext): string
  sentRecord(id: string): string
  /** Whether the operation may be queued; otherwise it needs a connection. */
  offline(type: string): boolean
  creates(type: string): boolean
  activity(type: string): ActivityType | undefined
}

const queued = <State extends object, Shown>(clientKind: ClientKind<State, Shown>): QueuedKind => ({
  apply: (op, context) => appliedLocally(clientKind, op, context),
  said: (type, request, id, context, newId) => clientKind.said(type, request, id, context, newId),
  idOf: (value, context) => clientKind.idOf(value as Shown, context),
  sentRecord: (id) => clientKind.sentRecord?.(id) ?? id,
  offline: (type) => clientKind.kind.operations[type]?.offline ?? true,
  creates: (type) => clientKind.kind.operations[type]?.creates ?? false,
  activity: (type) => clientKind.kind.operations[type]?.activity
})

const QUEUED_KINDS: Partial<Record<KindName, QueuedKind>> = {
  [KindName.TASK]: queued(TASK_CLIENT_KIND),
  [KindName.EVENT]: queued(EVENT_CLIENT_KIND),
  [KindName.COMMENT]: queued(COMMENT_CLIENT_KIND),
  [KindName.DAY_PLAN]: queued(DAY_PLAN_CLIENT_KIND),
  [KindName.SESSION]: queued(SESSION_CLIENT_KIND)
}

/** The kind on the device; undefined for one whose changes aren't queued. */
export const queuedKind = (kind: KindName): QueuedKind | undefined => QUEUED_KINDS[kind]

/** What's shown, built up one operation at a time: each kind's map copied the first time it changes. */
class Shown {
  records: Records
  readonly #copied = new Set<KindName>()

  constructor(replica: Records) {
    this.records = replica
  }

  put(kind: KindName, record: string, value: unknown): void {
    const map = this.#copied.has(kind)
      ? (this.records[kind] as Map<string, unknown>)
      : new Map<string, unknown>(this.records[kind])
    this.#copied.add(kind)
    map.set(record, value)
    this.records = { ...this.records, [kind]: map }
  }
}

/** Applies what an operation changes besides its record, leaving alone what can't change, as the server's effects do. */
const applyEffects = (
  op: QueuedOp,
  effects: readonly Effect[],
  context: Omit<LocalContext, "records">,
  shown: Shown
): void => {
  for (const effect of effects) {
    const other = queuedKind(effect.kind)
    try {
      if (other)
        shown.put(
          effect.kind,
          effect.record,
          other.apply({ ...op, ...effect, undoes: undefined }, { ...context, records: shown.records }).value
        )
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
    }
  }
}

/** The copy as it's shown: what the server last said, with every queued operation not parked applied over it, in order. */
export const shownWith = (
  replica: Records,
  queue: readonly QueuedOp[],
  context: Omit<LocalContext, "records">,
  skipped: (op: QueuedOp, refusal: Refusal) => void = () => undefined,
  effected: (opId: string, effects: readonly Effect[]) => void = () => undefined
): Records => {
  if (queue.every(({ parked }) => parked)) return replica
  const shown = new Shown(replica)
  for (const op of queue) {
    const kind = queuedKind(op.kind)
    if (op.parked || !kind) continue
    try {
      const { value, effects } = kind.apply(op, { ...context, records: shown.records })
      shown.put(op.kind, op.record, value)
      applyEffects(op, effects, context, shown)
      effected(op.id, effects)
    } catch (error) {
      // What the server will say of it is shown when it says it.
      if (error instanceof Refusal) skipped(op, error)
      else throw error
    }
  }
  return shown.records
}
