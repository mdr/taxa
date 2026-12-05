import type { ActivityType } from "@taxa/shared/activity/activity"
import { KindName } from "@taxa/shared/kinds/kind"
import { Refusal } from "@taxa/shared/kinds/operation"
import type { QueuedOp } from "../outbox/queued-op.ts"
import type { Records } from "../store-records.ts"
import type { ClientKind, LocalContext } from "./client-kind.ts"
import { COMMENT_CLIENT_KIND } from "./comment-client-kind.ts"
import { DAY_PLAN_CLIENT_KIND } from "./day-plan-client-kind.ts"
import { EVENT_CLIENT_KIND } from "./event-client-kind.ts"
import { appliedLocally, type Local } from "./local-apply.ts"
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
  [KindName.DAY_PLAN]: queued(DAY_PLAN_CLIENT_KIND)
}

/** The kind on the device; undefined for one whose changes aren't queued (sessions, for now). */
export const queuedKind = (kind: KindName): QueuedKind | undefined => QUEUED_KINDS[kind]

/** The copy as it's shown: what the server last said, with every queued operation not parked applied over it, in order. */
export const shownWith = (
  replica: Records,
  queue: readonly QueuedOp[],
  context: Omit<LocalContext, "records">,
  skipped: (op: QueuedOp, refusal: Refusal) => void = () => undefined
): Records => {
  if (queue.every(({ parked }) => parked)) return replica
  const changed = new Map<KindName, Map<string, unknown>>()
  let records = replica
  for (const op of queue) {
    const kind = queuedKind(op.kind)
    if (op.parked || !kind) continue
    try {
      const { value } = kind.apply(op, { ...context, records })
      let map = changed.get(op.kind)
      if (!map) {
        map = new Map<string, unknown>(records[op.kind])
        changed.set(op.kind, map)
      }
      map.set(op.record, value)
      records = { ...records, [op.kind]: map }
    } catch (error) {
      // What the server will say of it is shown when it says it.
      if (error instanceof Refusal) skipped(op, error)
      else throw error
    }
  }
  return records
}
