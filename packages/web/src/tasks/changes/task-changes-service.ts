import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { CoreOp, KindName } from "@taxa/shared/kinds/kind"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import type { TaskId } from "@taxa/shared/ids"
import type { ChangeStatusRequest, RecordOccurrenceRequest, UpdateTaskRequest } from "@taxa/shared/tasks/task-requests"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import type { ChecklistRequest } from "@taxa/shared/tasks/checklist"
import type { ChangeOrder } from "./change-order.ts"
import type { TaskCache } from "./task-cache.ts"
import { problemMessage } from "../../api/problem-message.ts"
import type { Made, StoreChanges } from "../../store/store-service.ts"
import { AbstractService } from "../../services/abstract-service.ts"
import { createServiceContext, useService, useServiceState } from "../../services/service-hooks.ts"
import type { Logger, LogFields } from "@taxa/shared/telemetry/log"
import type { Analytics } from "../../telemetry/analytics.ts"
import { ANALYTICS_CODES, LOG_CODES, type WebLogCode } from "../../telemetry/codes.ts"

export enum TaskChangeType {
  UPDATE = "UPDATE",
  STATUS = "STATUS",
  DELETE = "DELETE",
  RESTORE = "RESTORE",
  /** A repeating task done or skipped this time, for the date it's at. */
  OCCURRENCE = "OCCURRENCE",
  /** An item on its checklist added, ticked, reworded, removed or made a task. */
  CHECKLIST = "CHECKLIST"
}

export type TaskChange =
  | {
      type: TaskChangeType.UPDATE
      request: UpdateTaskRequest
      /** Text fields as the writer had them when they began: what the change is merged from. */
      base?: Record<string, string>
    }
  | { type: TaskChangeType.STATUS; request: ChangeStatusRequest }
  | { type: TaskChangeType.DELETE }
  | { type: TaskChangeType.RESTORE }
  | { type: TaskChangeType.OCCURRENCE; request: RecordOccurrenceRequest }
  | { type: TaskChangeType.CHECKLIST; request: ChecklistRequest }

/** What a change touched, for analytics: the fields it set or cleared, or the status it moved to. */
const changeFields = (change: TaskChange): LogFields => {
  switch (change.type) {
    case TaskChangeType.UPDATE:
      return {
        fields: [
          ...Object.keys(change.request.set ?? {}),
          ...(change.request.clear ?? []),
          ...(change.request.addTags?.length || change.request.removeTags?.length ? ["tags"] : [])
        ].join(",")
      }
    case TaskChangeType.STATUS:
      return { status: change.request.status }
    case TaskChangeType.OCCURRENCE:
      return { outcome: change.request.outcome }
    case TaskChangeType.CHECKLIST:
      return { checklist: change.request.type }
    case TaskChangeType.DELETE:
    case TaskChangeType.RESTORE:
      return {}
  }
}

/** Where each change made is noted, so it can be undone: the operation that made it, and what it changed. */
export interface ChangeHistory {
  recordChange: (task: Task, change: TaskChange, made: Made<KindName.TASK>) => void
}

export interface TaskChangesState {
  /** Why a task's last change didn't happen, by task, until its next change or the next page. */
  problems: Readonly<Partial<Record<TaskId, string>>>
}

export interface TaskChangesActions {
  /** Makes the change, after any still going to the same task; the task as it then is, or undefined if refused. */
  change: (task: Task, change: TaskChange) => Promise<Task | undefined>
  clearProblems: () => void
}

/**
 * Every change the app makes to tasks, through the store: shown at once,
 * queued on the device, and sent when the server can be reached. Changes to
 * one task are made one at a time, each on what the one before left; one
 * refused, here or by the server, leaves a problem to show.
 */
export class TaskChangesService extends AbstractService<TaskChangesState> implements TaskChangesActions {
  readonly #store: StoreChanges
  readonly #cache: TaskCache
  readonly #analytics: Analytics
  readonly #logger: Logger<WebLogCode>
  readonly #history: ChangeHistory
  readonly #order: ChangeOrder

  constructor(
    store: StoreChanges,
    cache: TaskCache,
    analytics: Analytics,
    logger: Logger<WebLogCode>,
    history: ChangeHistory,
    order: ChangeOrder
  ) {
    super({ problems: {} })
    this.#history = history
    this.#order = order
    this.#store = store
    this.#cache = cache
    this.#analytics = analytics
    this.#logger = logger
  }

  readonly change = (task: Task, change: TaskChange): Promise<Task | undefined> => {
    this.#setProblem(task.id, undefined)
    return this.#order.change(task.id, () => this.#make(task, change))
  }

  readonly clearProblems = (): void => this.setState({ problems: {} })

  #setProblem(id: TaskId, problem: string | undefined): void {
    this.updateState((state) => ({ ...state, problems: { ...state.problems, [id]: problem } }))
  }

  /** Never rejects, so a refused change doesn't stop the ones queued behind it. */
  async #make(task: Task, change: TaskChange): Promise<Task | undefined> {
    this.#setProblem(task.id, undefined)
    const base = this.#cache.latest(task.id) ?? task
    try {
      const made = await this.#send(base, change, task.scheduled)
      const latest = made.value
      this.#analytics.track(ANALYTICS_CODES.task.changed, `changed ${latest.ref}`, {
        taskId: latest.id,
        taskRef: latest.ref,
        change: change.type,
        ...changeFields(change)
      })
      if (Object.keys(made.changes).length > 0) this.#history.recordChange(latest, change, made)
      this.#answered(task, change, made.id)
      return latest
    } catch (error) {
      this.#refused(task, change, error)
      return undefined
    }
  }

  /** Once the server's taken it, what's still asked of the server is asked again; refused, it says why. */
  #answered(task: Task, change: TaskChange, id: string): void {
    this.#store.answer(id).then(
      () => this.#cache.refreshed(),
      (error: unknown) => {
        if (error instanceof TaxaApiError) this.#refused(task, change, error)
      }
    )
  }

  #refused(task: Task, change: TaskChange, error: unknown): void {
    this.#logger.warn(LOG_CODES.task.changeRefused, "a change to a task was refused", {
      taskId: task.id,
      change: change.type,
      problem: error instanceof TaxaApiError ? error.problem.type : error instanceof Error ? error.name : typeof error
    })
    this.#setProblem(task.id, problemMessage(error))
  }

  /** `seenAt` is the date the task was at where the change was asked for, which the copy may have moved on from since. */
  #send(task: Task, change: TaskChange, seenAt: Task["scheduled"]): Promise<Made<KindName.TASK>> {
    const make = (type: string, request: unknown = {}): Promise<Made<KindName.TASK>> =>
      this.#store.change(KindName.TASK, type, task.id, request)
    switch (change.type) {
      case TaskChangeType.UPDATE:
        return this.#store.change(KindName.TASK, TaskOp.UPDATE, task.id, change.request, { base: change.base })
      case TaskChangeType.STATUS:
        // Done, a repeating task's done for the date this tab saw, so a tick sent late can't do the next one too.
        if (task.repeat && change.request.status === TaskStatus.DONE)
          return make(TaskOp.OCCURRENCE, {
            outcome: OccurrenceOutcome.DONE,
            date: seenAt,
            ...(change.request.comment !== undefined && { comment: change.request.comment })
          })
        return make(TaskOp.STATUS, change.request)
      case TaskChangeType.DELETE:
        return make(CoreOp.DELETE)
      case TaskChangeType.RESTORE:
        return make(CoreOp.RESTORE)
      case TaskChangeType.OCCURRENCE:
        // For the date it's at as this tab saw it, so it's never done twice.
        return make(TaskOp.OCCURRENCE, { ...change.request, date: change.request.date ?? seenAt })
      case TaskChangeType.CHECKLIST:
        return make(TaskOp.CHECKLIST, change.request)
    }
  }
}

export const TaskChangesContext = createServiceContext<TaskChangesService>()

export const useTaskChanges = (): TaskChangesActions => useService(TaskChangesContext)

/** Why the task's last change didn't happen, if it didn't. */
export const useTaskProblem = (id: TaskId | undefined): string | undefined =>
  useServiceState(useService(TaskChangesContext), (state) => (id === undefined ? undefined : state.problems[id]))
