import type { FieldChange } from "../activity/activity.ts"
import { Deletion, type Held, type OpContext, type Outcome } from "./operation.ts"

const NO_CHANGES: Record<string, FieldChange> = {}

const iso = (instant: number): string => new Date(instant).toISOString()

/** Deleting a record: soft, so it can be restored. */
export const deleted = <State>(held: Held<State>, { now }: OpContext): Outcome<State> => ({
  state: held.state,
  changes: held.deletedAt === undefined ? { deletedAt: { to: iso(now) } } : NO_CHANGES,
  deletion: Deletion.DELETE
})

/** Undoing what made a record: deleted, and not even in the bin; the log says so, so redoing it and undoing that again does too. */
export const uncreated = <State>(held: Held<State>, { now }: OpContext): Outcome<State> => ({
  state: held.state,
  changes: held.deletedAt === undefined ? { deletedAt: { to: iso(now) }, uncreated: { to: true } } : NO_CHANGES,
  deletion: Deletion.UNCREATE
})

/** Restoring a deleted record. */
export const restored = <State>(held: Held<State>): Outcome<State> => ({
  state: held.state,
  changes:
    held.deletedAt === undefined
      ? NO_CHANGES
      : { deletedAt: { from: iso(held.deletedAt) }, ...(held.uncreated && { uncreated: { from: true } }) },
  deletion: Deletion.RESTORE
})
