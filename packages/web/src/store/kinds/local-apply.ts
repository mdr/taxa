import { ProblemType } from "@taxa/shared/api/problem"
import { dateIn } from "@taxa/shared/dates/plain-date"
import { deleted, restored, uncreated } from "@taxa/shared/kinds/deletion"
import { coreOpOf, CoreOp, type Kind } from "@taxa/shared/kinds/kind"
import { Deletion, Refusal, type Held, type OpContext, type Outcome } from "@taxa/shared/kinds/operation"
import { reverted, RevertType } from "@taxa/shared/kinds/revert"
import type { Instant } from "@taxa/shared/units"
import type { QueuedOp } from "../outbox/queued-op.ts"
import type { ClientKind, Effect, LocalContext } from "./client-kind.ts"
import { actorIdsOf } from "./local-names.ts"

/** What an operation comes to on the device: the record as it'll be shown, and what it changed. */
export interface Local<Shown> {
  value: Shown
  outcome: Outcome<unknown>
  /** What else it changes, to apply after it. */
  effects: Effect[]
}

/** Ids for what an operation makes that its request didn't name: the same each time it's applied, from its own id. */
const idsFrom = (opId: string): (() => string) => {
  let made = 0
  return () => `${opId.slice(0, 24)}${(++made).toString(16).padStart(12, "0")}`
}

const contextOf = (op: QueuedOp, { me }: LocalContext): OpContext => ({
  actor: actorIdsOf(me.actor)!,
  now: op.madeAt,
  today: dateIn(me.timeZone, op.madeAt),
  newId: idsFrom(op.id)
})

/** A schema, as far as checking a request needs one. */
interface Checks {
  safeParse: (
    value: unknown
  ) =>
    | { success: true; data: unknown }
    | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } }
}

/** A request checked against its operation's schema, refused as the server words it. */
const checked = (schema: Checks, request: unknown): unknown => {
  const result = schema.safeParse(request)
  if (result.success) return result.data
  throw new Refusal(
    ProblemType.INVALID_REQUEST,
    result.error.issues
      .map(({ path, message }) => [path.map(String).join("."), message].filter(Boolean).join(": "))
      .join("; ")
  )
}

/** One of the core's operations, as the server's core does it; undefined if it isn't one. */
const coreOutcome = <State extends object>(
  kind: Kind<State>,
  held: Held<State>,
  op: QueuedOp,
  context: OpContext
): Outcome<State> | undefined => {
  const coreOp = coreOpOf(op.type)
  if (coreOp === undefined) return undefined
  if (coreOp === CoreOp.UNDO) {
    if (!op.undoes) throw new Refusal(ProblemType.INVALID_REQUEST, "Only the server knows what that undoes.")
    const result = reverted(kind, held, op.undoes, context)
    if (result.type === RevertType.CHANGED_SINCE) {
      const labels = [...new Set(result.fields.map((field) => kind.fields[field as keyof State & string].label))]
      throw new Refusal(
        ProblemType.VERSION_CONFLICT,
        `Can't undo that: ${held.name}'s ${labels.join(" and ")} ${labels.length === 1 ? "has" : "have"} changed since.`
      )
    }
    return result.outcome
  }
  if (!kind.deletion) throw new Refusal(ProblemType.INVALID_REQUEST, `A ${kind.noun} can't be deleted or restored.`)
  if (coreOp === CoreOp.DELETE) return deleted(held, context)
  if (coreOp === CoreOp.UNCREATE) return uncreated(held, context)
  return restored(held)
}

const deletedAtAfter = (
  held: Held<unknown> | undefined,
  deletion: Deletion | undefined,
  at: Instant
): Instant | undefined => {
  if (deletion === Deletion.RESTORE) return undefined
  if (deletion === undefined) return held?.deletedAt
  return held?.deletedAt ?? at
}

/**
 * An operation applied to the copy as the server would apply it, by the
 * kind's own rules: what it'll show until the server answers. Throws a
 * `Refusal` where the server would refuse it, or can't be predicted here.
 */
export const appliedLocally = <State extends object, Shown>(
  clientKind: ClientKind<State, Shown>,
  op: QueuedOp,
  context: LocalContext
): Local<Shown> => {
  const { kind } = clientKind
  const before = (context.records[op.kind] as ReadonlyMap<string, Shown>).get(op.record)
  const opContext = contextOf(op, context)
  const operation = kind.operations[op.type]
  const resolved = (): unknown =>
    clientKind.resolve(op.type, checked(operation!.request, op.request), op.record, context)
  let held: Held<State> | undefined
  let outcome: Outcome<State>
  if (operation?.creates) {
    if (before) throw new Refusal(ProblemType.INVALID_REQUEST, `That ${kind.noun} has been made already.`)
    outcome = operation.apply(resolved(), opContext)
  } else {
    held = before ? clientKind.held(before, context) : clientKind.absent?.(op.record, context)
    if (!held) throw new Refusal(ProblemType.NOT_FOUND, `There's no ${kind.noun} like that here.`)
    const core = coreOutcome(kind, held, op, opContext)
    if (core) outcome = core
    else if (operation) outcome = operation.apply(held, resolved(), opContext)
    else throw new Refusal(ProblemType.INVALID_REQUEST, `A ${kind.noun} has no operation ${op.type}.`)
  }
  const value = clientKind.shown(
    op.record,
    before,
    {
      state: outcome.state,
      deletedAt: deletedAtAfter(held, outcome.deletion, op.madeAt),
      // A version on for each change, as the server will count it, so what's shown moves on as it will.
      version: (held?.version ?? 0) + (Object.keys(outcome.changes).length > 0 ? 1 : 0),
      at: op.madeAt
    },
    context
  )
  return { value, outcome, effects: clientKind.effects?.(held?.state, outcome.state, context) ?? [] }
}
