import { ActivityType } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Task } from "@taxa/shared/tasks/task"
import type { Instant, Version } from "@taxa/shared/units"
import { changeTo } from "../activity/activity-store.ts"
import { changedSinceText, isRedo, laterChangeBy } from "../activity/later-change.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { ProblemError } from "../http/problem-error.ts"
import { LOG_CODES, type ServerLogger } from "../telemetry/log.ts"
import { changeTask, deletion, restoration, uncreation, type Applied } from "./task-service.ts"
import { revertedState, RevertType } from "./task-state.ts"
import type { TaskRow } from "./task-rows.ts"
import type { TaskState } from "./task-state.ts"
import { occurrencesReverted } from "./repeating.ts"
import { madeTasksReverted, refOf } from "./made-tasks.ts"
import { eq } from "drizzle-orm"
import type { DomainId } from "@taxa/shared/ids"
import { domains } from "../database/schema.ts"

/**
 * Takes back the change that brought a task to `version`, whoever made it:
 * a task added is deleted, a deleted one restored, and an edit or a status
 * put back as it was, unless what it changed has changed since. An undo is
 * a change too, so undoing it again redoes what it undid.
 */
export const undoTask = (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  ref: string,
  version: Version,
  now: Instant
): Promise<Task> =>
  changeTask(db, log, caller, ref, undefined, now, {
    type: ActivityType.TASK_UPDATED,
    code: LOG_CODES.task.undone,
    apply: async (state, row, tx) => {
      // As people know it, whether it was asked for by ref or by id.
      const shownRef = await refOf(tx, row.id)
      const change = await changeTo(tx, row.id, version)
      if (!change)
        throw new ProblemError(ProblemType.NOT_FOUND, `${shownRef} has no change to version ${version} to undo.`)
      try {
        return {
          ...(await undone(tx, caller, change.type, change.changes, { state, row, now, ref: shownRef })),
          undoesVersion: version
        }
      } catch (error) {
        if (!(error instanceof ChangedSince)) throw error
        const redoing = await isRedo(tx, row.id, change.undoesVersion)
        const by = await laterChangeBy(tx, row.id, version, error.fields)
        throw new ProblemError(
          ProblemType.VERSION_CONFLICT,
          changedSinceText({ redoing, what: `${shownRef}'s ${fieldsText(error.fields)}`, by }, caller)
        )
      }
    }
  })

/** What a field is called, saying what's been changed since. */
const FIELD_NAMES: Partial<Record<keyof TaskState, string>> = {
  title: "title",
  notes: "notes",
  status: "status",
  priority: "priority",
  due: "due date",
  scheduled: "scheduled date",
  scheduledTime: "time",
  start: "hidden-until date",
  estimateMinutes: "estimate",
  energy: "energy",
  horizon: "when",
  tags: "tags",
  checklist: "checklist",
  repeat: "repeat",
  domainId: "domain",
  inboxUserId: "place in the Inbox",
  waitingOn: "waiting on",
  followUp: "follow-up date",
  followsOnId: "follow-on link",
  cancelledReason: "reason for cancelling",
  inProgressBy: "who's working on it",
  completedAt: "status",
  cancelledAt: "status"
}

const fieldsText = (fields: readonly (keyof TaskState)[]): string => {
  const names = [...new Set(fields.map((field) => FIELD_NAMES[field] ?? field))]
  return names.length <= 1 ? (names[0] ?? "details") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}

/** What a change put back has been changed since, in these fields. */
class ChangedSince extends Error {
  readonly fields: (keyof TaskState)[]

  constructor(fields: (keyof TaskState)[]) {
    super("changed since")
    this.fields = fields
  }
}

/** Puts back what a change did to the task's fields, unless they've changed since. */
const reverted = (state: TaskState, changes: Parameters<typeof revertedState>[1]): Applied => {
  const result = revertedState(state, changes)
  if (result.type === RevertType.CHANGED_SINCE) throw new ChangedSince(result.fields)
  return result.outcome
}

/** Fields put back, and the occurrences the change recorded taken back too, or those it took back brought back. */
const withOccurrences = async (
  tx: Db,
  now: Instant,
  row: TaskRow,
  outcome: Applied,
  changes: Parameters<typeof revertedState>[1]
): Promise<Applied> => ({
  ...outcome,
  changes: { ...outcome.changes, ...(await occurrencesReverted(tx, now, row, changes)) }
})

/** Refuses to move a task back into a domain that's been deleted since it left. */
const refuseDeletedDomain = async (
  tx: Db,
  changes: Parameters<typeof revertedState>[1],
  ref: string
): Promise<void> => {
  const from = changes["domainId"]?.from
  if (typeof from !== "string") return
  const [domain] = await tx
    .select({ name: domains.name, deletedAt: domains.deletedAt })
    .from(domains)
    .where(eq(domains.id, from as DomainId))
  if (domain?.deletedAt)
    throw new ProblemError(
      ProblemType.VERSION_CONFLICT,
      `That would put ${ref} back in ${domain.name}, which has been deleted since.`
    )
}

interface Undoing {
  state: TaskState
  row: TaskRow
  now: Instant
  ref: string
}

const undone = async (
  tx: Db,
  caller: Caller,
  type: ActivityType,
  changes: Parameters<typeof revertedState>[1],
  { state, row, now, ref }: Undoing
): Promise<Applied> => {
  switch (type) {
    case ActivityType.TASK_CREATED:
      return { ...uncreation(state, row, now), type: ActivityType.TASK_DELETED }
    case ActivityType.TASK_RESTORED:
      // Redoing what an undo uncreated, undone again, uncreates it again.
      return {
        ...(changes["uncreated"] ? uncreation(state, row, now) : deletion(state, row, now)),
        type: ActivityType.TASK_DELETED
      }
    case ActivityType.TASK_DELETED:
      return { ...restoration(state, row), type: ActivityType.TASK_RESTORED }
    case ActivityType.TASK_UPDATED:
    case ActivityType.TASK_STATUS_CHANGED: {
      await refuseDeletedDomain(tx, changes, ref)
      const outcome = reverted(state, changes)
      // Items made tasks go with them, or come back.
      await madeTasksReverted(tx, caller, now, changes)
      // Either may have caught up missed days too.
      return withOccurrences(tx, now, row, outcome, changes)
    }
    case ActivityType.TASK_OCCURRENCE_RECORDED:
      return {
        ...(await withOccurrences(tx, now, row, reverted(state, changes), changes)),
        type: ActivityType.TASK_OCCURRENCE_UNDONE
      }
    case ActivityType.TASK_OCCURRENCE_UNDONE:
      return {
        ...(await withOccurrences(tx, now, row, reverted(state, changes), changes)),
        type: ActivityType.TASK_OCCURRENCE_RECORDED
      }
    case ActivityType.DOMAIN_CREATED:
    case ActivityType.DOMAIN_DELETED:
    case ActivityType.COMMENT_ADDED:
    case ActivityType.COMMENT_EDITED:
    case ActivityType.COMMENT_DELETED:
    case ActivityType.EVENT_ADDED:
    case ActivityType.EVENT_CHANGED:
    case ActivityType.EVENT_DELETED:
    case ActivityType.EVENT_RESTORED:
    case ActivityType.COMMENT_RESTORED:
      throw new ProblemError(ProblemType.INVALID_REQUEST, "That change isn't to a task.")
  }
}
