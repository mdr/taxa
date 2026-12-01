import { inPlanOrder } from "@taxa/shared/days/day-plan"
import { getDayPlan } from "../days/day-plan-service.ts"
import { DEFAULT_WHENS, When, whenOf } from "@taxa/shared/tasks/when"
import { eq } from "drizzle-orm"
import type { z } from "zod"
import { ActivityType, type Activity, type FieldChange } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { dateIn } from "@taxa/shared/dates/plain-date"
import { taskId as newTaskId, uuidv7, type DomainId, type TaskId, type UserId } from "@taxa/shared/ids"
import { compareDeadlines, compareTasks } from "@taxa/shared/tasks/task-order"
import { hasTag, withoutTags, withTags } from "@taxa/shared/tasks/tags"
import { appendedNotes } from "@taxa/shared/tasks/notes-append"
import { matchesSearch, searchResults } from "@taxa/shared/tasks/task-search"
import { parseTaskLookup, type TaskLookup } from "@taxa/shared/tasks/task-ref"
import type {
  ChangeStatusRequestSchema,
  CreateTaskRequestSchema,
  ListTasksQuery,
  UpdateTaskRequestSchema
} from "@taxa/shared/tasks/task-requests"
import { ACTIVE_STATUSES, Priority, TaskStatus, type Task } from "@taxa/shared/tasks/task"
import type { Instant, Version } from "@taxa/shared/units"
import { activityOf, recordActivity } from "../activity/activity-store.ts"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import { missedCaughtUp, occurrenceRecorded, refuseCancelling, repeating } from "./repeating.ts"
import type { ActorIds } from "../activity/actor-names.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { tasks } from "../database/schema.ts"
import { newItems } from "./checklist-changes.ts"
import { domainForNewTask, findDomain } from "../domains/domain-store.ts"
import { ProblemError } from "../http/problem-error.ts"
import { callerFields } from "../telemetry/change-fields.ts"
import { LOG_CODES, type ServerLogCode, type ServerLogger } from "../telemetry/log.ts"
import { Deletion, deletionValues, horizonSetAtFor, stateOf, valuesOf, type TaskRow } from "./task-rows.ts"
import {
  changesAcross,
  changeStatus,
  changesFromNothing,
  editTask,
  outcomeOf,
  type Outcome,
  type TaskState
} from "./task-state.ts"
import { followsOnIdFor } from "./follow-ons.ts"
import { logStopped, stopDeletedTask } from "../sessions/deleted-tasks.ts"
import { findTask, findTasks, findTasksWithIds, taskIdExists } from "./task-store.ts"
import { taskFrom, tasksOf } from "./tasks-shown.ts"
import { commentBodiesOf } from "../comments/comment-store.ts"

export const lookupOf = (text: string): TaskLookup => {
  const ref = parseTaskLookup(text)
  if (!ref)
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `${JSON.stringify(text)} isn't a task: try H-142, 142 or an id.`
    )
  return ref
}

const idsOf = (caller: Caller): ActorIds => ({
  userId: caller.user.id,
  agentId: caller.agent?.id,
  agentContext: caller.agentContext
})

const parseStatuses = (text: string | undefined): TaskStatus[] => {
  if (text === undefined) return [...ACTIVE_STATUSES]
  const statuses = text.split(",").map((status) => status.trim().toUpperCase())
  const unknown = statuses.filter((status) => !Object.values<string>(TaskStatus).includes(status))
  if (unknown.length) {
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `Unknown status ${unknown.join(", ")}: use ${Object.values(TaskStatus).join(", ")}.`
    )
  }
  return statuses as TaskStatus[]
}

const parseWhens = (text: string | undefined): ReadonlySet<When> => {
  if (text === undefined) return new Set(DEFAULT_WHENS)
  const whens = text.split(",").map((when) => when.trim().toUpperCase())
  const unknown = whens.filter((when) => !Object.values<string>(When).includes(when))
  if (unknown.length) {
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `Unknown when ${unknown.join(", ")}: use ${Object.values(When).join(", ")}.`
    )
  }
  return new Set(whens as When[])
}

/** The bin: deleted tasks, in a domain if asked, the last deleted first. */
const deletedTasks = async (db: Db, caller: Caller, domainId: DomainId | undefined): Promise<Task[]> => {
  const found = await findTasks(db, caller.user.id, {
    domainId,
    statuses: Object.values(TaskStatus),
    inbox: undefined,
    deleted: true
  })
  return (await tasksOf(db, found)).sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""))
}

export const listTasks = async (db: Db, caller: Caller, query: ListTasksQuery, now: Instant): Promise<Task[]> => {
  const domainId = query.domain === undefined ? undefined : (await findDomain(db, caller.user.id, query.domain)).id
  if (query.deleted === "true") return deletedTasks(db, caller, domainId)
  const inbox = query.inbox === undefined ? undefined : query.inbox === "true"
  const followsOnId =
    query.followsOn === undefined ? undefined : (await findTask(db, caller.user.id, lookupOf(query.followsOn))).row.id
  const found = await findTasks(db, caller.user.id, {
    domainId,
    statuses: parseStatuses(query.status),
    inbox,
    followsOnId
  })
  const today = dateIn(caller.user.timeZone, now)
  // Deadlines are listed whenever they're for, someday too, unless asked otherwise.
  const due = query.due === "true"
  const whens = parseWhens(query.when ?? (due ? Object.values(When).join(",") : undefined))
  const order = due ? compareDeadlines : compareTasks
  const started = found.filter(
    ({ row }) =>
      (!due || Boolean(row.due)) &&
      (query.includeNotStarted === "true" || !row.start || row.start <= today) &&
      (query.tag === undefined || hasTag(row.tags, query.tag)) &&
      whens.has(whenOf({ scheduled: row.scheduled ?? undefined, horizon: row.horizon ?? undefined }, today))
  )
  const { search } = query
  if (search === undefined) {
    const listed = (await tasksOf(db, started)).sort(order)
    return !due && whens.size === 1 && whens.has(When.TODAY)
      ? inPlanOrder(listed, (await getDayPlan(db, caller, today)).taskIds)
      : listed
  }
  const comments = await commentBodiesOf(
    db,
    started.map(({ row }) => row.id)
  )
  const matching = started.filter(({ row }) => matchesSearch({ ...row, comments: comments.get(row.id) }, search))
  return searchResults((await tasksOf(db, matching)).sort(order), search, (task) => comments.get(task.id) ?? [])
}

/** The live tasks among these that the caller can see, by id. */
export const tasksWithIds = async (db: Db, caller: Caller, ids: readonly TaskId[]): Promise<Map<TaskId, Task>> =>
  new Map((await tasksOf(db, await findTasksWithIds(db, caller.user.id, ids))).map((task) => [task.id, task]))

export const getTask = async (db: Db, caller: Caller, ref: string): Promise<Task> =>
  taskFrom(db, await findTask(db, caller.user.id, lookupOf(ref)))

/** A change's log line: who, which task, where it is now, and which fields changed, never their values. */
const logChange = (
  log: ServerLogger,
  code: ServerLogCode,
  caller: Caller,
  task: Task,
  changes: Record<string, FieldChange>
): void =>
  log.info(code, `${task.ref} changed`, {
    ...callerFields(caller),
    taskId: task.id,
    taskRef: task.ref,
    domainId: task.domainId,
    version: task.version,
    fields: Object.keys(changes).join(",")
  })

export const createTask = async (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  request: z.infer<typeof CreateTaskRequestSchema>,
  now: Instant
): Promise<Task> => {
  const { task, changes } = await db.transaction((tx) => insertTask(tx, caller, request, now))
  logCreated(log, caller, task, changes)
  return task
}

export const logCreated = (log: ServerLogger, caller: Caller, task: Task, changes: Record<string, FieldChange>): void =>
  logChange(log, LOG_CODES.task.created, caller, task, changes)

/** Adds a task, in a transaction already begun, logging it in its activity: what it is, and what it started with. */
export const insertTask = async (
  tx: Db,
  caller: Caller,
  { id, domain, inbox, title, followsOn, tags, repeat, checklist, ...fields }: z.infer<typeof CreateTaskRequestSchema>,
  now: Instant
): Promise<{ task: Task; changes: Record<string, FieldChange> }> => {
  const taskId = id ?? newTaskId(uuidv7(now))
  if (await taskIdExists(tx, taskId))
    throw new ProblemError(ProblemType.INVALID_REQUEST, `A task with id ${taskId} already exists.`)
  const domainId = (await domainForNewTask(tx, caller.user.id, domain)).id
  // Jotted down by a person without saying when it's for, it waits in the Inbox to be sorted out. An agent's
  // goes there only when asked: it's filled in as it's added, not a thought to come back to.
  const jotted = caller.agent === undefined && fields.scheduled === undefined && fields.horizon === undefined
  const inboxUserId = (inbox ?? jotted) ? caller.user.id : undefined
  const followsOnId = followsOn === undefined ? undefined : await followsOnIdFor(tx, caller, followsOn, taskId)
  const blank = blankState(domainId, inboxUserId, title)
  const edited = editTask(blank, {
    set: { ...fields, tags: withTags([], tags ?? []), ...(followsOnId && { followsOnId }) },
    clear: []
  }).state
  const state = {
    ...repeating(blank, edited, repeat, dateIn(caller.user.timeZone, now)),
    checklist: newItems(checklist ?? [], now)
  }
  const at = new Date(now)
  await tx.insert(tasks).values({
    id: taskId,
    ...valuesOf(state),
    horizonSetAt: horizonSetAtFor(state, now),
    createdAt: at,
    updatedAt: at,
    version: 1
  })
  const created = changesFromNothing(state)
  await recordActivity(tx, caller, now, {
    type: ActivityType.TASK_CREATED,
    entityId: taskId,
    domainId,
    version: 1,
    changes: created
  })
  return {
    task: await taskFrom(tx, await findTask(tx, caller.user.id, { type: "ID", id: taskId })),
    changes: created
  }
}

const blankState = (domainId: DomainId, inboxUserId: UserId | undefined, title: string): TaskState => ({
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

const NO_CHANGES: Record<string, FieldChange> = {}

export interface Change {
  type: ActivityType
  code: ServerLogCode
  /**
   * What the change does to the task's state, and whether it deletes or
   * restores it; an undo also says what the change is, and which it undoes.
   */
  apply: (state: TaskState, row: TaskRow, tx: Db) => Promise<Applied>
  /** A repeating task that skips missed days is caught up first, in the same change: so do edits, not undo. */
  catchesUp?: boolean
}

export type Applied = Outcome & { deletion?: Deletion; type?: ActivityType; undoesVersion?: Version }

/**
 * Changes one task in a transaction: locks it, refuses if `ifMatch` isn't
 * its version, and when anything changed, saves it with its version one up
 * and logs what changed.
 */
export const changeTask = async (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  ref: string,
  ifMatch: number | undefined,
  now: Instant,
  { type: changeType, code, apply, catchesUp = false }: Change
): Promise<Task> => {
  const { task, changes, stopped } = await db.transaction(async (tx) => {
    const found = await findTask(tx, caller.user.id, lookupOf(ref), true)
    const { row } = found
    if (ifMatch !== undefined && ifMatch !== row.version) {
      // Named as people know it, whether it was asked for by ref or by id.
      const current = await taskFrom(tx, found)
      throw new ProblemError(
        ProblemType.VERSION_CONFLICT,
        `${current.ref} has changed since version ${ifMatch}: it's at version ${row.version} now.`,
        current
      )
    }
    const original = stateOf(row)
    const caught = catchesUp ? await missedCaughtUp(tx, caller, now, original, row) : undefined
    const applied = await apply(caught?.state ?? original, row, tx)
    const { state, deletion, type = changeType, undoesVersion } = applied
    const changes = caught ? changesAcross(original, caught, applied) : applied.changes
    if (Object.keys(changes).length === 0) return { task: await taskFrom(tx, found), changes, stopped: [] }
    await tx
      .update(tasks)
      .set({
        ...valuesOf(state),
        ...(deletion && deletionValues(deletion, now)),
        // When it last went into soon or someday, or came out: bookkeeping, not a change to log.
        ...(changes["horizon"] && { horizonSetAt: horizonSetAtFor(state, now) }),
        updatedAt: new Date(now),
        version: row.version + 1
      })
      .where(eq(tasks.id, row.id))
    await recordActivity(tx, caller, now, {
      type,
      entityId: row.id,
      domainId: state.domainId,
      version: row.version + 1,
      ...(undoesVersion !== undefined && { undoesVersion }),
      changes
    })
    return {
      task: await taskFrom(tx, await findTask(tx, caller.user.id, { type: "ID", id: row.id })),
      changes,
      stopped: deletion && deletion !== Deletion.RESTORE ? await stopDeletedTask(tx, row.id, now) : []
    }
  })
  // Only changes that changed something: an edit that matches the task as it is has no effect to log.
  if (Object.keys(changes).length > 0) logChange(log, code, caller, task, changes)
  for (const record of stopped) logStopped(log, caller, record, task.id)
  return task
}

export const updateTask = (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  ref: string,
  {
    set: { domain, inbox, followsOn, repeat, ...set },
    clear,
    addTags,
    removeTags,
    appendNotes
  }: z.infer<typeof UpdateTaskRequestSchema>,
  ifMatch: number | undefined,
  now: Instant
): Promise<Task> =>
  changeTask(db, log, caller, ref, ifMatch, now, {
    type: ActivityType.TASK_UPDATED,
    code: LOG_CODES.task.updated,
    catchesUp: true,
    apply: async (state, row, tx) => {
      if (appendNotes !== undefined && set.notes !== undefined)
        throw new ProblemError(ProblemType.INVALID_REQUEST, "Set the notes or add to them, not both.")
      const domainId = domain === undefined ? undefined : (await findDomain(tx, caller.user.id, domain)).id
      const followsOnId = followsOn === undefined ? undefined : await followsOnIdFor(tx, caller, followsOn, row.id)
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
      const filed = inbox === undefined ? edited : { ...edited, inboxUserId: inbox ? caller.user.id : undefined }
      return outcomeOf(state, repeating(state, filed, repeat, dateIn(caller.user.timeZone, now)))
    }
  })

export const changeTaskStatus = (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  ref: string,
  request: z.infer<typeof ChangeStatusRequestSchema>,
  ifMatch: number | undefined,
  now: Instant
): Promise<Task> =>
  changeTask(db, log, caller, ref, ifMatch, now, {
    type: ActivityType.TASK_STATUS_CHANGED,
    code: LOG_CODES.task.statusChanged,
    catchesUp: true,
    apply: async (state, row, tx) => {
      // Done, a repeating task is done this time, and moves on.
      if (state.repeat && request.status === TaskStatus.DONE)
        return {
          ...(await occurrenceRecorded(tx, caller, now, state, row, ref, {
            outcome: OccurrenceOutcome.DONE,
            date: undefined
          })),
          type: ActivityType.TASK_OCCURRENCE_RECORDED
        }
      if (request.status === TaskStatus.CANCELLED) refuseCancelling(state, ref)
      return changeStatus(state, request, { actor: idsOf(caller), today: dateIn(caller.user.timeZone, now), now })
    }
  })

export const deleteTask = (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  ref: string,
  ifMatch: number | undefined,
  now: Instant
): Promise<Task> =>
  changeTask(db, log, caller, ref, ifMatch, now, {
    type: ActivityType.TASK_DELETED,
    code: LOG_CODES.task.deleted,
    apply: async (state, row) => deletion(state, row, now)
  })

/** Deleting a task: soft, so it can be restored. */
export const deletion = (state: TaskState, row: TaskRow, now: Instant): Applied => ({
  state,
  changes: row.deletedAt ? NO_CHANGES : { deletedAt: { to: new Date(now).toISOString() } },
  deletion: Deletion.DELETE
})

/** Undoing what made a task: deleted, and not even in the bin; the log says so, so redoing it and undoing that again does too. */
export const uncreation = (state: TaskState, row: TaskRow, now: Instant): Applied => ({
  state,
  changes: row.deletedAt ? NO_CHANGES : { deletedAt: { to: new Date(now).toISOString() }, uncreated: { to: true } },
  deletion: Deletion.UNCREATE
})

/** Restoring a deleted task. */
export const restoration = (state: TaskState, row: TaskRow): Applied => ({
  state,
  changes: row.deletedAt
    ? { deletedAt: { from: row.deletedAt.toISOString() }, ...(row.uncreated && { uncreated: { from: true } }) }
    : NO_CHANGES,
  deletion: Deletion.RESTORE
})

export const restoreTask = (db: Db, log: ServerLogger, caller: Caller, ref: string, now: Instant): Promise<Task> =>
  changeTask(db, log, caller, ref, undefined, now, {
    type: ActivityType.TASK_RESTORED,
    code: LOG_CODES.task.restored,
    apply: async (state, row) => restoration(state, row)
  })

export const taskActivity = async (db: Db, caller: Caller, ref: string): Promise<Activity[]> =>
  activityOf(db, (await findTask(db, caller.user.id, lookupOf(ref))).row.id)
