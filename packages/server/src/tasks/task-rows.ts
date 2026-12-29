import type { DomainPrefix } from "@taxa/shared/domains/domain"
import type { Actor } from "@taxa/shared/identity/actor"
import { definedFields } from "@taxa/shared/objects"
import { formatTaskRef, type TaskRef } from "@taxa/shared/tasks/task-ref"
import type { ChecklistItem } from "@taxa/shared/tasks/checklist"
import type { TaskId } from "@taxa/shared/ids"
import type { OccurrenceDay, Task } from "@taxa/shared/tasks/task"
import type { Instant } from "@taxa/shared/units"
import type { ActorIds } from "@taxa/shared/identity/actor-ids"
import type { tasks } from "../database/schema.ts"
import type { TaskState } from "@taxa/shared/tasks/kind/task-fields"
import { Deletion, type Held } from "@taxa/shared/kinds/operation"
import type { FoundTask } from "./task-store.ts"

export type TaskRow = typeof tasks.$inferSelect
export type TaskValues = Omit<typeof tasks.$inferInsert, "id" | "number" | "createdAt">

const instantOf = (date: Date | null): number | undefined => date?.getTime()
const dateOf = (instant: number | undefined): Date | null => (instant === undefined ? null : new Date(instant))
const isoOf = (date: Date | null): string | undefined => date?.toISOString()

/** When a task was put in its horizon, as stored: now, if it has one; none, if not. */
export const horizonSetAtFor = (state: TaskState, now: number): Date | null => (state.horizon ? new Date(now) : null)

/** A task's deletion, as stored. */
export const deletionValues = (deletion: Deletion, at: number): { deletedAt: Date | null; uncreated: boolean } => ({
  deletedAt: deletion === Deletion.RESTORE ? null : new Date(at),
  uncreated: deletion === Deletion.UNCREATE
})

export const inProgressIdsOf = (row: TaskRow): ActorIds | undefined =>
  row.inProgressUserId
    ? {
        userId: row.inProgressUserId,
        agentId: row.inProgressAgentId ?? undefined,
        agentContext: row.inProgressAgentContext ?? undefined
      }
    : undefined

const stateOf = (row: TaskRow): TaskState => ({
  domainId: row.domainId,
  inboxUserId: row.inboxUserId ?? undefined,
  title: row.title,
  notes: row.notes,
  status: row.status,
  priority: row.priority,
  due: row.due ?? undefined,
  scheduled: row.scheduled ?? undefined,
  scheduledTime: row.scheduledTime ?? undefined,
  start: row.start ?? undefined,
  estimateMinutes: row.estimateMinutes ?? undefined,
  energy: row.energy ?? undefined,
  horizon: row.horizon ?? undefined,
  tags: row.tags,
  checklist: row.checklist,
  repeat: row.repeat ?? undefined,
  followsOnId: row.followsOnId ?? undefined,
  inProgressBy: inProgressIdsOf(row),
  waitingOn: row.waitingOn ?? undefined,
  followUp: row.followUp ?? undefined,
  completedAt: instantOf(row.completedAt),
  cancelledAt: instantOf(row.cancelledAt),
  cancelledReason: row.cancelledReason ?? undefined
})

export const valuesOf = (state: TaskState): Omit<TaskValues, "updatedAt" | "version" | "deletedAt"> => ({
  domainId: state.domainId,
  inboxUserId: state.inboxUserId ?? null,
  title: state.title,
  notes: state.notes,
  status: state.status,
  priority: state.priority,
  due: state.due ?? null,
  scheduled: state.scheduled ?? null,
  scheduledTime: state.scheduledTime ?? null,
  start: state.start ?? null,
  estimateMinutes: state.estimateMinutes ?? null,
  energy: state.energy ?? null,
  horizon: state.horizon ?? null,
  tags: [...state.tags],
  checklist: [...state.checklist],
  repeat: state.repeat ?? null,
  followsOnId: state.followsOnId ?? null,
  inProgressUserId: state.inProgressBy?.userId ?? null,
  inProgressAgentId: state.inProgressBy?.agentId ?? null,
  inProgressAgentContext: state.inProgressBy?.agentContext ?? null,
  waitingOn: state.waitingOn ?? null,
  followUp: state.followUp ?? null,
  completedAt: dateOf(state.completedAt),
  cancelledAt: dateOf(state.cancelledAt),
  cancelledReason: state.cancelledReason ?? null
})

/** A task an item was made into, as its checklist shows it. */
export interface ItemTask {
  ref: TaskRef
  done: boolean
}

/** A checklist as the API shows it: an item made a task ticked when that task is done. */
const checklistOf = (row: TaskRow, itemTask: (id: TaskId) => ItemTask | undefined): ChecklistItem[] =>
  row.checklist.map(({ id, text, done, taskId }) => {
    const task = taskId && itemTask(taskId)
    return task ? { id, text, done: task.done, task: { id: taskId, ref: task.ref } } : { id, text, done }
  })

/** A task as operations find it. */
export const heldOf = ({ row, prefix }: FoundTask): Held<TaskState> => ({
  state: stateOf(row),
  version: row.version,
  deletedAt: instantOf(row.deletedAt),
  uncreated: row.uncreated,
  name: formatTaskRef(prefix, row.number)
})

/** A task as the API shows it. */
export const taskOf = (
  row: TaskRow,
  prefix: DomainPrefix,
  actorOf: (ids: ActorIds) => Actor,
  itemTask: (id: TaskId) => ItemTask | undefined,
  lastOccurrence?: OccurrenceDay,
  recentOccurrences: OccurrenceDay[] = []
): Task => {
  const inProgressBy = inProgressIdsOf(row)
  const task: Task = {
    id: row.id,
    ref: formatTaskRef(prefix, row.number),
    number: row.number,
    domainId: row.domainId,
    title: row.title,
    notes: row.notes,
    status: row.status,
    priority: row.priority,
    inbox: row.inboxUserId !== null,
    due: row.due ?? undefined,
    scheduled: row.scheduled ?? undefined,
    scheduledTime: row.scheduledTime ?? undefined,
    start: row.start ?? undefined,
    estimateMinutes: row.estimateMinutes ?? undefined,
    energy: row.energy ?? undefined,
    horizon: row.horizon ?? undefined,
    horizonSetAt: isoOf(row.horizonSetAt),
    tags: row.tags,
    repeat: row.repeat ?? undefined,
    lastOccurrence: row.repeat ? lastOccurrence : undefined,
    recentOccurrences: row.repeat?.times === undefined ? undefined : recentOccurrences,
    followsOnId: row.followsOnId ?? undefined,
    checklist: checklistOf(row, itemTask),
    inProgressBy: inProgressBy && actorOf(inProgressBy),
    waitingOn: row.waitingOn ?? undefined,
    followUp: row.followUp ?? undefined,
    completedAt: isoOf(row.completedAt),
    cancelledAt: isoOf(row.cancelledAt),
    cancelledReason: row.cancelledReason ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: isoOf(row.deletedAt),
    version: row.version
  }
  // Absent fields are left out of the JSON, not sent as undefined.
  return definedFields(task) as Task
}

/** A task row as selected with its domain's prefix. */
export const foundOf = ({ row, prefix }: { row: TaskRow; prefix: DomainPrefix }): FoundTask => ({ row, prefix })

/** A task deleted for good: what was written in it, gone. */
export const purgedValues = (now: Instant): Partial<TaskValues> => ({
  title: "",
  notes: "",
  tags: [],
  checklist: [],
  repeat: null,
  waitingOn: null,
  cancelledReason: null,
  inProgressAgentContext: null,
  purgedAt: new Date(now)
})

/** Its log, with nothing left of what each change wrote. */
export const PURGED_ACTIVITY = { changes: {}, agentContext: null }
