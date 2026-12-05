import type { ActivityType, FieldChange } from "@taxa/shared/activity/activity"
import type { ProblemType } from "@taxa/shared/api/problem"
import type { KindName } from "@taxa/shared/kinds/kind"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import type { Instant, Version } from "@taxa/shared/units"

/** The outbox's own layout: raised when stored operations would be misread. */
export const QUEUED_FORMAT = 1

/** Why the server wouldn't take an operation: kept, with what was written, until it's tried again or discarded. */
interface Parked {
  type: ProblemType | undefined
  message: string
  at: Instant
}

/** A change made on this device, kept until the server's answered it (docs/offline.md, "The outbox"). */
export interface QueuedOp {
  /** Its place in the queue: first in, first sent. */
  seq: number
  /** A UUIDv7: sent again, the server answers as before and does nothing twice. */
  id: string
  format: number
  kind: KindName
  type: string
  /** The record's id, as the copy keeps it. */
  record: string
  /** As it'll be sent, saying what it means: see `ClientKind.said`. */
  request: unknown
  madeAt: Instant
  /** The record's version in the copy when it was made: what the person had seen. */
  seen: Version | undefined
  /** What it changed, applied here when it was made: for undoing it before the server's answered. */
  changes: Record<string, FieldChange>
  /** Text fields as the writer had them when they began, if they said: merged from rather than what the copy had. */
  base?: Record<string, string>
  /** What its record was called when it was made, `H-12 Fix the tap`, to name it if it's gone by the time it's refused. */
  named?: string
  /** What the activity log calls it. */
  activity: ActivityType | undefined
  /** For an undo of a change still queued: that change, to show what taking it back does. */
  undoes?: LoggedChange
  /** Records made by operations before it that it relies on: if one of those is refused, so is this. */
  needs: string[]
  /** The build that queued it. */
  madeBy: string
  /** Tries that the server failed: five, and it's parked. */
  attempts: number
  parked?: Parked
  /** Sending it's begun, here or in another tab: the server may have it, so it can't be taken back, only undone. */
  claimed?: true
}

/** Whether `later`, queued after `op`, changes the same record or relies on what `op` makes: `op` can't be taken back without it. */
export const dependsOn = (later: QueuedOp, op: QueuedOp): boolean =>
  later.seq > op.seq && !later.parked && (later.record === op.record || later.needs.includes(op.record))
