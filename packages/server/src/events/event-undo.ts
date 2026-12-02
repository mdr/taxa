import { ActivityType, type FieldChange } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Event } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import type { Instant, Version } from "@taxa/shared/units"
import { changeTo } from "../activity/activity-store.ts"
import { changedSinceText, isRedo, laterChangeBy } from "../activity/later-change.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { ProblemError } from "../http/problem-error.ts"
import { LOG_CODES, type ServerLogger } from "../telemetry/log.ts"
import { sameValue, stateOf, type EventRow, type EventState } from "./event-rows.ts"
import { changeEvent, deletion, difference, restoration, type Applied } from "./event-service.ts"

/** What an undo would put back has been changed since: these fields. */
class ChangedSince extends Error {
  readonly fields: readonly string[]

  constructor(fields: readonly string[]) {
    super("changed since")
    this.fields = fields
  }
}

const isStateField = (field: string, state: EventState): field is keyof EventState => field in state

/** An event's fields put back as they were before a change, unless any has been changed since. */
const reverted = (row: EventRow, changes: Record<string, FieldChange>): Applied => {
  const current = stateOf(row)
  const fields = Object.keys(changes).filter((field) => isStateField(field, current))
  const since = fields.filter((field) => !sameValue(current[field], changes[field]!.to))
  if (row.deletedAt || since.length > 0) throw new ChangedSince(since)
  const before = { ...current, ...Object.fromEntries(fields.map((field) => [field, changes[field]!.from])) }
  return { ...difference(current, before), type: ActivityType.EVENT_CHANGED }
}

const undone = (type: ActivityType, changes: Record<string, FieldChange>, row: EventRow, now: Instant): Applied => {
  switch (type) {
    case ActivityType.EVENT_ADDED:
    case ActivityType.EVENT_RESTORED:
      return deletion(row, now)
    case ActivityType.EVENT_DELETED:
      return restoration(row)
    case ActivityType.EVENT_CHANGED:
      return reverted(row, changes)
    case ActivityType.DOMAIN_CREATED:
    case ActivityType.DOMAIN_DELETED:
    case ActivityType.TASK_CREATED:
    case ActivityType.TASK_UPDATED:
    case ActivityType.TASK_STATUS_CHANGED:
    case ActivityType.TASK_OCCURRENCE_RECORDED:
    case ActivityType.TASK_OCCURRENCE_UNDONE:
    case ActivityType.TASK_DELETED:
    case ActivityType.TASK_RESTORED:
    case ActivityType.COMMENT_ADDED:
    case ActivityType.COMMENT_EDITED:
    case ActivityType.COMMENT_DELETED:
    case ActivityType.COMMENT_RESTORED:
      throw new ProblemError(ProblemType.INVALID_REQUEST, "That change isn't to an event.")
  }
}

/**
 * Takes back the change that brought an event to `version`, whoever made
 * it: one added is deleted, a deleted one restored, and a change put back,
 * unless what it changed has changed since. An undo is a change too, so
 * undoing it again redoes what it undid.
 */
export const undoEvent = (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  id: EventId,
  version: Version,
  now: Instant
): Promise<Event> =>
  changeEvent(db, log, caller, id, undefined, now, {
    type: ActivityType.EVENT_CHANGED,
    code: LOG_CODES.event.undone,
    apply: async (row, tx) => {
      const change = await changeTo(tx, id, version)
      if (!change)
        throw new ProblemError(ProblemType.NOT_FOUND, `That event has no change to version ${version} to undo.`)
      try {
        return { ...undone(change.type, change.changes, row, now), undoesVersion: version }
      } catch (error) {
        if (!(error instanceof ChangedSince)) throw error
        const redoing = await isRedo(tx, id, change.undoesVersion)
        const by = await laterChangeBy(tx, id, version, error.fields)
        throw new ProblemError(
          ProblemType.VERSION_CONFLICT,
          changedSinceText({ redoing, what: "that event", by }, caller)
        )
      }
    }
  })
