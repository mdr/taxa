import type { ActivityType, FieldChange } from "../activity/activity.ts"
import { changesBetween, holds, unloggedValue } from "./changes.ts"
import { deleted, restored, uncreated } from "./deletion.ts"
import type { Kind } from "./kind.ts"
import type { Held, OpContext, Outcome } from "./operation.ts"

/** Whether taking back a change could, or which of its fields have changed since. */
export enum RevertType {
  REVERTED = "REVERTED",
  CHANGED_SINCE = "CHANGED_SINCE"
}

export type Reverted<State> =
  | { type: RevertType.REVERTED; outcome: Outcome<State> }
  | { type: RevertType.CHANGED_SINCE; fields: string[] }

/** A change as the activity log keeps it. */
export interface LoggedChange {
  type: ActivityType
  changes: Record<string, FieldChange>
}

/** What deleting and restoring log, which isn't a field's to put back. */
const DELETION_CHANGES = new Set(["deletedAt", "uncreated"])

/** What a change logged beside its fields (an occurrence recorded), turned round: taken back, or brought back. */
const factsReverted = <State>(kind: Kind<State>, changes: Record<string, FieldChange>): Record<string, FieldChange> =>
  Object.fromEntries(
    Object.entries(changes)
      .filter(([key]) => !(key in kind.fields) && !DELETION_CHANGES.has(key))
      .map(([key, { from, to }]) => [
        key,
        { ...(to !== undefined && { from: to }), ...(from !== undefined && { to: from }) }
      ])
  )

/**
 * The state with a logged change taken back, each field it changed put back
 * as it was; unless any of them has changed since, which it won't overwrite.
 */
const fieldsReverted = <State extends object>(
  kind: Kind<State>,
  state: State,
  changes: Record<string, FieldChange>
): Reverted<State> => {
  const fields = Object.keys(changes).filter((key): key is keyof State & string => key in kind.fields)
  const changedSince = fields.filter((key) => !holds(kind.fields[key], state[key], changes[key]?.to))
  if (changedSince.length > 0) return { type: RevertType.CHANGED_SINCE, fields: changedSince }
  const after = { ...state } as Record<string, unknown>
  for (const key of fields) after[key] = unloggedValue(kind.fields[key], changes[key]?.from)
  const reverted = after as State
  return {
    type: RevertType.REVERTED,
    outcome: {
      state: reverted,
      changes: { ...changesBetween(kind.fields, state, reverted), ...factsReverted(kind, changes) }
    }
  }
}

/**
 * Takes back a logged change, whoever made it: something added is deleted
 * (out of the bin too, where the kind has one), something deleted restored,
 * and anything else put back as it was, unless what it changed has changed
 * since. The undo is a change too, so taking it back redoes what it undid.
 */
export const reverted = <State extends object>(
  kind: Kind<State>,
  held: Held<State>,
  { type, changes }: LoggedChange,
  context: OpContext
): Reverted<State> => {
  const { history } = kind
  if (!history) throw new Error(`a ${kind.noun} keeps no history to undo by`)
  const done = (outcome: Outcome<State>, activity: ActivityType): Reverted<State> => ({
    type: RevertType.REVERTED,
    outcome: { ...outcome, activity }
  })
  if (type === history.created)
    return done(kind.deletion?.bin ? uncreated(held, context) : deleted(held, context), history.deleted)
  // Redoing what an undo uncreated, undone again, uncreates it again.
  if (type === history.restored)
    return done(changes["uncreated"] ? uncreated(held, context) : deleted(held, context), history.deleted)
  if (type === history.deleted) return done(restored(held), history.restored)
  const result = fieldsReverted(kind, held.state, changes)
  return result.type === RevertType.REVERTED ? done(result.outcome, history.undoneAs[type] ?? history.undone) : result
}
