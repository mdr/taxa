import type { ActivityType, FieldChange } from "@taxa/shared/activity/activity"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { uuidv7 } from "@taxa/shared/ids"
import type { KindName } from "@taxa/shared/kinds/kind"
import { Refusal } from "@taxa/shared/kinds/operation"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import type { Instant, Version } from "@taxa/shared/units"
import type { LocalContext } from "../kinds/client-kind.ts"
import type { QueuedKind } from "../kinds/client-kinds.ts"
import { QUEUED_FORMAT, type QueuedOp } from "./queued-op.ts"
import { statusOf } from "./send-outcome.ts"

/** A refusal made on the device, as the server would have answered it. */
const refusedAsProblem = <T>(work: () => T): T => {
  try {
    return work()
  } catch (error) {
    if (error instanceof Refusal)
      throw new TaxaApiError(statusOf(error.type), { type: error.type, message: error.message })
    throw error
  }
}

/** What a record's called, as a person would know it: its ref and title, or its title. */
const nameOf = (value: unknown): string | undefined => {
  const { ref, title } = (value ?? {}) as { ref?: unknown; title?: unknown }
  if (typeof title !== "string") return undefined
  return typeof ref === "string" ? `${ref} ${title}` : title
}

export interface Asked {
  kind: KindName
  type: string
  record: string
  request: unknown
  undoes: LoggedChange | undefined
  said?: boolean
  base?: Record<string, string>
}

/** A new operation, ready to queue, and what it shows: applied here by its kind's rules, refused as the server would refuse it. */
export const newOp = (
  queued: QueuedKind,
  { kind, type, record, request, undoes, said: already, base }: Asked,
  context: LocalContext,
  { now, seen, build }: { now: Instant; seen: Version | undefined; build: string }
): {
  op: Omit<QueuedOp, "seq" | "needs">
  value: unknown
  changes: Record<string, FieldChange>
  activity: ActivityType | undefined
} =>
  refusedAsProblem(() => {
    const made = {
      id: uuidv7(now),
      format: QUEUED_FORMAT,
      kind,
      type,
      record,
      madeAt: now,
      seen,
      undoes,
      ...(base && { base }),
      madeBy: build,
      attempts: 0
    }
    const said = already ? request : queued.said(type, request, record, context, () => uuidv7(now))
    const { value, outcome } = queued.apply(
      { ...made, request: said, changes: {}, activity: undefined, needs: [], seq: 0 },
      context
    )
    const activity = outcome.activity ?? queued.activity(type)
    const named = nameOf(value)
    return {
      op: { ...made, request: said, changes: outcome.changes, activity, ...(named && { named }) },
      value,
      changes: outcome.changes,
      activity
    }
  })
