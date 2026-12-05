import { checklistItemId, type TaskId } from "@taxa/shared/ids"
import { isOp, KindName } from "@taxa/shared/kinds/kind"
import { spacedPositions } from "@taxa/shared/kinds/positions"
import { definedFields } from "@taxa/shared/objects"
import { ChecklistChangeType, type ChecklistItem, type ChecklistRequest } from "@taxa/shared/tasks/checklist"
import type { TaskState } from "@taxa/shared/tasks/kind/task-fields"
import { TASK_KIND } from "@taxa/shared/tasks/kind/task-kind"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import type { Task } from "@taxa/shared/tasks/task"
import type { CreateTaskRequest, UpdateTaskRequest } from "@taxa/shared/tasks/task-requests"
import { formatTaskRef, type TaskRef } from "@taxa/shared/tasks/task-ref"
import type { ClientKind, LocalContext } from "./client-kind.ts"
import { actorFor, actorIdsOf, domainForNew, domainNamed, instantOf, isoOf, taskNamedIn } from "./local-names.ts"

/** What a task made here is called until the server numbers it: its domain's prefix and an ellipsis. */
const pendingTaskRef = (prefix: string): TaskRef => `${prefix}-…` as TaskRef

/** A task's ref in its domain now: its number under the domain's prefix, or pending till it has one. */
const refIn = (context: LocalContext, domainId: string, number: number): TaskRef => {
  const domain = context.domains.find(({ id }) => id === domainId)
  if (!domain) return pendingTaskRef("?")
  return number > 0 ? formatTaskRef(domain.prefix, number) : pendingTaskRef(domain.prefix)
}

const itemTaskRef = (context: LocalContext, id: TaskId): TaskRef => {
  const task = context.records[KindName.TASK].get(id)
  return task ? task.ref : pendingTaskRef("?")
}

/** Ids for new things: those given, else new ones. */
const idsFor = (count: number, given: readonly string[] | undefined, newId: () => string): string[] =>
  given ? [...given] : Array.from({ length: count }, newId)

const saidChecklist = (request: ChecklistRequest, newId: () => string): ChecklistRequest => {
  if (request.type === ChecklistChangeType.ADD)
    return { ...request, ids: idsFor(request.texts.length, request.ids, newId).map(checklistItemId) }
  if (request.type === ChecklistChangeType.MAKE_TASK) return { ...request, taskId: request.taskId ?? newId() }
  return request
}

/** Tasks on the device: see `ClientKind`. */
export const TASK_CLIENT_KIND: ClientKind<TaskState, Task> = {
  kind: TASK_KIND,
  idOf: ({ id }) => id,
  held: (task, { me }) => {
    const positions = spacedPositions(task.checklist.length)
    return {
      state: {
        domainId: task.domainId,
        // An Inbox is seen only by its owner.
        inboxUserId: task.inbox ? me.actor.user.id : undefined,
        title: task.title,
        notes: task.notes,
        status: task.status,
        priority: task.priority,
        due: task.due,
        scheduled: task.scheduled,
        scheduledTime: task.scheduledTime,
        start: task.start,
        estimateMinutes: task.estimateMinutes,
        energy: task.energy,
        horizon: task.horizon,
        tags: task.tags,
        checklist: task.checklist.map(({ id, text, done, task: made }, index) => ({
          id,
          text,
          done,
          ...(made && { taskId: made.id }),
          position: positions[index]!
        })),
        repeat: task.repeat,
        followsOnId: task.followsOnId,
        inProgressBy: actorIdsOf(task.inProgressBy),
        waitingOn: task.waitingOn,
        followUp: task.followUp,
        completedAt: instantOf(task.completedAt),
        cancelledAt: instantOf(task.cancelledAt),
        cancelledReason: task.cancelledReason
      },
      version: task.version,
      deletedAt: instantOf(task.deletedAt),
      uncreated: false,
      name: task.ref
    }
  },
  shown: (id, before, { state, deletedAt, version, at }, context) => {
    const number = before?.number ?? 0
    const horizonSetAt =
      state.horizon === undefined ? undefined : state.horizon === before?.horizon ? before.horizonSetAt : isoOf(at)
    const checklist: ChecklistItem[] = state.checklist.map(({ id: itemId, text, done, taskId }) => ({
      id: itemId,
      text,
      done,
      ...(taskId && { task: { id: taskId, ref: itemTaskRef(context, taskId) } })
    }))
    const task: Task = {
      id: id as TaskId,
      ref: refIn(context, state.domainId, number),
      number,
      domainId: state.domainId,
      title: state.title,
      notes: state.notes,
      status: state.status,
      priority: state.priority,
      inbox: state.inboxUserId !== undefined,
      due: state.due,
      scheduled: state.scheduled,
      scheduledTime: state.scheduledTime,
      start: state.start,
      estimateMinutes: state.estimateMinutes,
      energy: state.energy,
      horizon: state.horizon,
      horizonSetAt,
      tags: [...state.tags],
      repeat: state.repeat,
      followsOnId: state.followsOnId,
      checklist,
      inProgressBy: actorFor(state.inProgressBy, before?.inProgressBy, context),
      waitingOn: state.waitingOn,
      followUp: state.followUp,
      completedAt: isoOf(state.completedAt),
      cancelledAt: isoOf(state.cancelledAt),
      cancelledReason: state.cancelledReason,
      createdAt: before?.createdAt ?? isoOf(at)!,
      updatedAt: isoOf(at)!,
      deletedAt: isoOf(deletedAt),
      version
    }
    return definedFields(task) as Task
  },
  said: (type, request, id, context, newId) => {
    if (isOp(type, TaskOp.CREATE)) {
      const { domain, followsOn, checklist, ...rest } = request as CreateTaskRequest
      return definedFields({
        ...rest,
        id,
        domain: domainForNew(context, domain),
        followsOn: followsOn === undefined ? undefined : taskNamedIn(context, followsOn),
        checklist,
        checklistIds: checklist && idsFor(checklist.length, rest.checklistIds, newId)
      })
    }
    if (isOp(type, TaskOp.UPDATE)) {
      const { set, ...rest } = request as UpdateTaskRequest
      if (!set) return request
      return {
        ...rest,
        set: definedFields({
          ...set,
          domain: set.domain === undefined ? undefined : domainNamed(context, set.domain).id,
          followsOn: set.followsOn === undefined ? undefined : taskNamedIn(context, set.followsOn)
        })
      }
    }
    if (isOp(type, TaskOp.CHECKLIST)) return saidChecklist(request as ChecklistRequest, newId)
    return request
  },
  resolve: (type, request) => {
    if (isOp(type, TaskOp.CREATE)) {
      const { id: _id, domain, followsOn, ...rest } = request as { id?: string; domain: string; followsOn?: string }
      return { ...rest, domainId: domain, followsOnId: followsOn }
    }
    if (isOp(type, TaskOp.UPDATE)) {
      const { set, ...rest } = request as { set: { domain?: string; followsOn?: string } }
      const { domain, followsOn, ...fields } = set
      return { ...rest, set: { ...fields, domainId: domain, followsOnId: followsOn } }
    }
    return request
  }
}
