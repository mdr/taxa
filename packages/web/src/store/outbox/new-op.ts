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

export interface Asked {
  kind: KindName
  type: string
  record: string
  request: unknown
  undoes: LoggedChange | undefined
}

/** A new operation, ready to queue, and what it shows: applied here by its kind's rules, refused as the server would refuse it. */
export const newOp = (
  queued: QueuedKind,
  { kind, type, record, request, undoes }: Asked,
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
      madeBy: build,
      attempts: 0
    }
    const said = queued.said(type, request, record, context, () => uuidv7(now))
    const { value, outcome } = queued.apply(
      { ...made, request: said, changes: {}, activity: undefined, needs: [], seq: 0 },
      context
    )
    const activity = outcome.activity ?? queued.activity(type)
    return {
      op: { ...made, request: said, changes: outcome.changes, activity },
      value,
      changes: outcome.changes,
      activity
    }
  })
