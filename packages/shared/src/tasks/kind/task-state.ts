import type { FieldChange } from "../../activity/activity.ts"
import { addDays, daysBetween, type IsoDate } from "../../dates/plain-date.ts"
import type { DomainId, UserId } from "../../ids.ts"
import { changesBetween } from "../../kinds/changes.ts"
import type { OpContext, Outcome } from "../../kinds/operation.ts"
import { definedFields } from "../../objects.ts"
import type { StoredChecklistItem } from "../checklist.ts"
import type { ChangeStatusRequest, ClearableField } from "../task-requests.ts"
import { DEFAULT_FOLLOW_UP_DAYS, Priority, TaskStatus } from "../task.ts"
import { TASK_FIELDS, type TaskState } from "./task-fields.ts"

export interface Edit {
  set: Partial<
    Omit<
      TaskState,
      | "status"
      | "inProgressBy"
      | "waitingOn"
      | "followUp"
      | "completedAt"
      | "cancelledAt"
      | "cancelledReason"
      | "checklist"
    >
  >
  clear: readonly ClearableField[]
}

export type TaskOutcome = Outcome<TaskState>

/** A new task before anything's said of it but where it is and what it's called. */
export const blankTask = (domainId: DomainId, inboxUserId: UserId | undefined, title: string): TaskState => ({
  domainId,
  inboxUserId,
  title,
  notes: "",
  status: TaskStatus.OPEN,
  priority: Priority.NORMAL,
  due: undefined,
  scheduled: undefined,
  scheduledTime: undefined,
  start: undefined,
  estimateMinutes: undefined,
  energy: undefined,
  horizon: undefined,
  tags: [],
  checklist: [],
  repeat: undefined,
  followsOnId: undefined,
  inProgressBy: undefined,
  waitingOn: undefined,
  followUp: undefined,
  completedAt: undefined,
  cancelledAt: undefined,
  cancelledReason: undefined
})

/** A change from one state to another, with what it changed. */
export const outcomeOf = (before: TaskState, after: TaskState): TaskOutcome => ({
  state: after,
  changes: changesBetween(TASK_FIELDS, before, after)
})

/** Sets and clears fields. */
export const editTask = (before: TaskState, { set, clear }: Edit): TaskOutcome => {
  const after: TaskState = { ...before }
  Object.assign(after, definedFields(set))
  for (const field of clear) after[field] = undefined
  return outcomeOf(before, after)
}

const leavingStatus = (state: TaskState): TaskState => ({
  ...state,
  inProgressBy: undefined,
  waitingOn: undefined,
  followUp: undefined,
  completedAt: undefined,
  cancelledAt: undefined,
  cancelledReason: undefined
})

/** Moves a task to a status, recording what that status needs and forgetting what the old one held. */
export const changeStatus = (
  before: TaskState,
  { status, waitingOn, followUp, reason, forPerson }: ChangeStatusRequest,
  { actor, today, now }: Pick<OpContext, "actor" | "today" | "now">
): TaskOutcome => {
  const cleared = { ...leavingStatus(before), status }
  const after: TaskState = (() => {
    switch (status) {
      case TaskStatus.OPEN:
        return cleared
      case TaskStatus.IN_PROGRESS:
        return {
          ...cleared,
          inProgressBy: forPerson ? { userId: actor.userId, agentId: undefined, agentContext: undefined } : actor
        }
      case TaskStatus.WAITING:
        return {
          ...cleared,
          waitingOn: waitingOn || undefined,
          followUp: followUp ?? addDays(today, DEFAULT_FOLLOW_UP_DAYS)
        }
      // Finished, there's nothing left to sort out: it's filed, out of the Inbox, into its domain.
      case TaskStatus.DONE:
        return {
          ...cleared,
          inboxUserId: undefined,
          completedAt: before.status === TaskStatus.DONE ? before.completedAt : now
        }
      case TaskStatus.CANCELLED:
        return {
          ...cleared,
          inboxUserId: undefined,
          cancelledAt: before.status === TaskStatus.CANCELLED ? before.cancelledAt : now,
          cancelledReason: reason || undefined
        }
    }
  })()
  return outcomeOf(before, after)
}

/** A checklist with its ticks taken off, for doing again; items made tasks follow their tasks. */
const unticked = (checklist: readonly StoredChecklistItem[]): readonly StoredChecklistItem[] =>
  checklist.some(({ done }) => done) ? checklist.map((item) => ({ ...item, done: false })) : checklist

/**
 * A repeating task once an occurrence is done or skipped: open, at its next
 * date, its due and start dates moved by as much, and its checklist to do
 * again.
 */
export const movedOn = (before: TaskState, next: IsoDate): TaskOutcome => {
  const shift = before.scheduled === undefined ? 0 : daysBetween(before.scheduled, next)
  const shifted = (date: IsoDate | undefined): IsoDate | undefined => date && addDays(date, shift)
  return outcomeOf(before, {
    ...leavingStatus(before),
    status: TaskStatus.OPEN,
    scheduled: next,
    due: shifted(before.due),
    start: shifted(before.start),
    checklist: unticked(before.checklist)
  })
}

/**
 * What one change did, in two steps from `before`: each field from where it
 * started to where it ended up, and what else either step logged (the
 * occurrences recorded) alongside.
 */
export const changesAcross = (
  before: TaskState,
  first: TaskOutcome,
  second: TaskOutcome
): Record<string, FieldChange> => ({
  ...Object.fromEntries(Object.entries({ ...first.changes, ...second.changes }).filter(([key]) => !(key in before))),
  ...changesBetween(TASK_FIELDS, before, second.state)
})
