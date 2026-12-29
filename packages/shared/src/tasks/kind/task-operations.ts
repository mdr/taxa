import type { z } from "zod"
import { ActivityType } from "../../activity/activity.ts"
import type { IsoDate } from "../../dates/plain-date.ts"
import { ProblemType } from "../../api/problem.ts"
import type { DomainId, TaskId } from "../../ids.ts"
import { changesFromNothing } from "../../kinds/changes.ts"
import { Refusal, type ChangingOperation, type CreatingOperation } from "../../kinds/operation.ts"
import { ChecklistRequestSchema } from "../checklist.ts"
import { appendedNotes } from "../notes-append.ts"
import { OccurrenceOutcome } from "../repeat.ts"
import { RenameTagRequestSchema, withoutTags, withTagRenamed, withTags } from "../tags.ts"
import {
  ClearableField,
  ChangeStatusRequestSchema,
  CreateTaskRequestSchema,
  RecordOccurrenceRequestSchema,
  SetOccurrenceForDateSchema,
  UpdateTaskRequestSchema
} from "../task-requests.ts"
import { TaskStatus, type OccurrenceDay } from "../task.ts"
import { changedChecklist, newItems, type ResolvedChecklistChange } from "./task-checklist.ts"
import { TASK_FIELDS } from "./task-fields.ts"
import {
  catchingUp,
  occurrenceRecorded,
  occurrenceSet,
  refuseCancelling,
  repeating,
  type Recorded
} from "./task-repeating.ts"
import { blankTask, changeStatus, editTask, outcomeOf } from "./task-state.ts"
import type { TaskState } from "./task-fields.ts"

export enum TaskOp {
  CREATE = "CREATE",
  UPDATE = "UPDATE",
  STATUS = "STATUS",
  OCCURRENCE = "OCCURRENCE",
  /** An occurrence for a date: one gone by, recorded or corrected, or the one it's at. */
  SET_OCCURRENCE = "SET_OCCURRENCE",
  CHECKLIST = "CHECKLIST",
  /** One task's part of renaming a tag everywhere. */
  RENAME_TAG = "RENAME_TAG"
}

type CreateTask = z.infer<typeof CreateTaskRequestSchema>
type UpdateTask = z.infer<typeof UpdateTaskRequestSchema>

/** A new task with its domain and what it follows on from found: by id, not as typed. */
type ResolvedCreate = Omit<CreateTask, "id" | "domain" | "followsOn"> & {
  domainId: DomainId
  followsOnId: TaskId | undefined
}

type ResolvedUpdate = Omit<UpdateTask, "set"> & {
  set: Omit<UpdateTask["set"], "domain" | "followsOn"> & {
    domainId: DomainId | undefined
    followsOnId: TaskId | undefined
  }
}

const create: CreatingOperation<TaskState, CreateTask, ResolvedCreate> = {
  request: CreateTaskRequestSchema,
  creates: true,
  activity: ActivityType.TASK_CREATED,
  effects: false,
  offline: true,
  apply: ({ domainId, inbox, title, followsOnId, tags, repeat, checklist, ...fields }, { actor, today, newId }) => {
    // Jotted down by a person without saying when it's for, it waits in the Inbox to be sorted out. An agent's
    // goes there only when asked: it's filled in as it's added, not a thought to come back to.
    const jotted = actor.agentId === undefined && fields.scheduled === undefined && fields.horizon === undefined
    const blank = blankTask(domainId, (inbox ?? jotted) ? actor.userId : undefined, title)
    const edited = editTask(blank, {
      set: { ...fields, tags: withTags([], tags ?? []), ...(followsOnId && { followsOnId }) },
      clear: []
    }).state
    const state = { ...repeating(blank, edited, repeat, today), checklist: newItems(checklist ?? [], newId) }
    return { state, changes: changesFromNothing(TASK_FIELDS, state) }
  }
}

/** With what's been recorded lately, which the server looks up: a task repeating some times a week counts its week's. */
interface Recent {
  recent: OccurrenceDay[]
}

const update: ChangingOperation<TaskState, UpdateTask, ResolvedUpdate & Recent> = {
  request: UpdateTaskRequestSchema,
  creates: false,
  activity: ActivityType.TASK_UPDATED,
  effects: true,
  offline: true,
  apply: (held, request, context) => {
    const {
      set: { domainId, inbox, followsOnId, repeat, ...set },
      clear,
      addTags,
      removeTags,
      appendNotes
    } = request
    if (appendNotes !== undefined && set.notes !== undefined)
      throw new Refusal(ProblemType.INVALID_REQUEST, "Set the notes or add to them, not both.")
    return catchingUp(held.state, context, (state) => {
      const edited = editTask(state, {
        set: {
          ...set,
          ...(domainId && { domainId }),
          ...(followsOnId && { followsOnId }),
          tags: withTags(withoutTags(state.tags, removeTags), addTags),
          ...(appendNotes !== undefined && { notes: appendedNotes(state.notes, appendNotes) })
        },
        clear
      }).state
      // Filed, it's out of the Inbox; put back, it's in the Inbox of whoever put it back.
      const filed = inbox === undefined ? edited : { ...edited, inboxUserId: inbox ? context.actor.userId : undefined }
      const answered = answersBackFromHiding(state, request, context.today) ? { ...filed, start: undefined } : filed
      return outcomeOf(state, repeating(state, answered, repeat, context.today, request.recent))
    })
  }
}

const WHEN_FIELDS: readonly ClearableField[] = [ClearableField.SCHEDULED, ClearableField.HORIZON]

/**
 * Whether a change says when a task's for, of one back from hiding (its
 * hidden-until date come, and not repeating, whose date moves with it): that
 * answers whether to take it up, so it stops asking, unless the change also
 * hides it again.
 */
const answersBackFromHiding = (state: TaskState, { set, clear }: ResolvedUpdate, today: IsoDate): boolean =>
  state.start !== undefined &&
  state.start <= today &&
  state.repeat === undefined &&
  set.start === undefined &&
  (set.scheduled !== undefined || set.horizon !== undefined || clear.some((field) => WHEN_FIELDS.includes(field)))

type ChangeStatus = z.infer<typeof ChangeStatusRequestSchema>

const status: ChangingOperation<TaskState, ChangeStatus, ChangeStatus & Recent> = {
  request: ChangeStatusRequestSchema,
  creates: false,
  activity: ActivityType.TASK_STATUS_CHANGED,
  effects: true,
  offline: true,
  apply: (held, request, context) =>
    catchingUp(held.state, context, (state) => {
      // Done, a repeating task is done this time, and moves on.
      if (state.repeat && request.status === TaskStatus.DONE)
        return {
          ...occurrenceRecorded(
            state,
            held.state,
            held.name,
            { outcome: OccurrenceOutcome.DONE },
            request.recent,
            context
          ),
          activity: ActivityType.TASK_OCCURRENCE_RECORDED
        }
      if (request.status === TaskStatus.CANCELLED) refuseCancelling(state, held.name)
      return changeStatus(state, request, context)
    })
}

type RecordOccurrence = z.infer<typeof RecordOccurrenceRequestSchema>

const occurrence: ChangingOperation<TaskState, RecordOccurrence, RecordOccurrence & Recent> = {
  request: RecordOccurrenceRequestSchema,
  creates: false,
  activity: ActivityType.TASK_OCCURRENCE_RECORDED,
  effects: true,
  offline: true,
  apply: (held, request, context) =>
    catchingUp(held.state, context, (state) =>
      occurrenceRecorded(state, held.state, held.name, request, request.recent, context)
    )
}

type SetOccurrence = z.infer<typeof SetOccurrenceForDateSchema>

/** With what's recorded for its date already, which the server looks up. */
type ResolvedSetOccurrence = SetOccurrence & Recent & { recorded: Recorded | undefined }

const setOccurrence: ChangingOperation<TaskState, SetOccurrence, ResolvedSetOccurrence> = {
  request: SetOccurrenceForDateSchema,
  creates: false,
  activity: ActivityType.TASK_OCCURRENCE_RECORDED,
  effects: true,
  // What's recorded for a date is the server's to look up.
  offline: false,
  apply: (held, request, context) => occurrenceSet(held.state, held.name, request, request.recent, context)
}

type ChecklistChange = z.infer<typeof ChecklistRequestSchema>

const checklist: ChangingOperation<TaskState, ChecklistChange, ResolvedChecklistChange> = {
  request: ChecklistRequestSchema,
  creates: false,
  activity: ActivityType.TASK_UPDATED,
  effects: true,
  offline: true,
  apply: ({ state, name }, request, { newId }) =>
    outcomeOf(state, { ...state, checklist: changedChecklist(state.checklist, request, name, newId) })
}

type RenameTag = z.infer<typeof RenameTagRequestSchema>

const renameTag: ChangingOperation<TaskState, RenameTag, RenameTag> = {
  request: RenameTagRequestSchema,
  creates: false,
  activity: ActivityType.TASK_UPDATED,
  effects: false,
  offline: false,
  apply: ({ state }, { from, to }) =>
    editTask(state, { set: { tags: withTagRenamed(state.tags, from, to) }, clear: [] })
}

/** What can be done to a task, besides what the core does to anything: delete, restore, undo. */
export const TASK_OPERATIONS = {
  [TaskOp.CREATE]: create,
  [TaskOp.UPDATE]: update,
  [TaskOp.STATUS]: status,
  [TaskOp.OCCURRENCE]: occurrence,
  [TaskOp.SET_OCCURRENCE]: setOccurrence,
  [TaskOp.CHECKLIST]: checklist,
  [TaskOp.RENAME_TAG]: renameTag
}
