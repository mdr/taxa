import type { MoveInDayPlanRequest } from "@taxa/shared/days/day-plan"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { DayPlanOp } from "@taxa/shared/days/kind/day-plan-operations"
import { KindName } from "@taxa/shared/kinds/kind"
import type { StoreService } from "../store/store-service.ts"
import type { TaskId } from "@taxa/shared/ids"
import type { Task } from "@taxa/shared/tasks/task"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import { When, whenRequest } from "@taxa/shared/tasks/when"
import { problemMessage } from "../api/problem-message.ts"
import { AbstractService } from "../services/abstract-service.ts"
import { addEntry, DEFAULT_MINUTES, moveEntry, removeEntry } from "../sessions/plan/plan-edits.ts"
import type { PlannedEntry } from "../sessions/plan/session-plan-service.ts"
import { TaskChangeType, type TaskChange, type TaskChangesActions } from "../tasks/changes/task-changes-service.ts"
import type { Analytics } from "../telemetry/analytics.ts"
import { ANALYTICS_CODES } from "../telemetry/codes.ts"

/** What planning a day asks of the API. */
export interface DayPlanApi {
  /** Moves a task in the day's order; `shown` is the whole order as shown, with the move made. */
  move(date: IsoDate, request: MoveInDayPlanRequest, shown: readonly TaskId[]): Promise<unknown>
}

/**
 * Day plans through the store: each move shown at once, kept on the device,
 * and sent when it can be. A task shown for today but never put in order
 * isn't in the plan, so a move next to it can't say where: the order shown
 * is saved whole instead.
 */
export const storeDayPlans = (store: Pick<StoreService, "change" | "myId" | "state">): DayPlanApi => ({
  move: async (date, request, shown) => {
    const id = `${store.myId() ?? ""}/${date}`
    const planned = new Set<string>(store.state.records?.[KindName.DAY_PLAN].get(id)?.taskIds ?? [])
    const next = request.before ?? request.after
    return next === undefined || planned.has(next)
      ? (await store.change(KindName.DAY_PLAN, DayPlanOp.MOVE, id, request)).value
      : (await store.change(KindName.DAY_PLAN, DayPlanOp.SET, id, { taskIds: [...shown] })).value
  }
})

export interface DayPlanState {
  /** Today's tasks in order, once known. */
  entries: readonly PlannedEntry[] | undefined
  search: string
  problem: string | undefined
}

const entryOf = (task: Task): PlannedEntry => ({
  taskId: task.id,
  task,
  minutes: task.estimateMinutes ?? DEFAULT_MINUTES
})

/**
 * Today's tasks being chosen and put in order. Putting one in plans it for
 * today; taking one out leaves it for soon. Each change is saved as it's made.
 */
export class DayPlanService extends AbstractService<DayPlanState> {
  readonly #api: DayPlanApi
  readonly #changes: Pick<TaskChangesActions, "change">
  readonly #analytics: Analytics
  readonly #today: IsoDate
  readonly #saved: () => Promise<void>
  /** How many moves here are being made: until they are, a list of today's tasks may not show them. */
  #saving = 0
  #settled: Promise<void> = Promise.resolve()
  /** Today's tasks as listed while moves here were being made, to follow once they are. */
  #listed: readonly Task[] | undefined
  /** Tasks being put in or taken out here: until that's saved, a list of today's tasks may not show it yet. */
  readonly #moving = new Set<TaskId>()

  constructor(
    api: DayPlanApi,
    changes: Pick<TaskChangesActions, "change">,
    analytics: Analytics,
    today: IsoDate,
    /** The order's been saved: lists showing today's tasks should look again. */
    saved: () => Promise<void>
  ) {
    super({ entries: undefined, search: "", problem: undefined })
    this.#api = api
    this.#changes = changes
    this.#analytics = analytics
    this.#today = today
    this.#saved = saved
  }

  /**
   * Today's tasks as the server lists them, in the plan's order: the plan to
   * start from, then what's changed since, wherever it changed (an undo,
   * another tab, another device). A task being put in or taken out here stays
   * as it is here; while a move here is being made, the order here stands.
   */
  readonly showToday = (tasks: readonly Task[]): void => {
    const entries = this.state.entries ?? []
    const here = new Set(entries.map(({ taskId }) => taskId))
    const shown = tasks.filter(({ id }) => !this.#moving.has(id) || here.has(id))
    const listed = new Map(shown.map((task) => [task.id, task]))
    let next: PlannedEntry[]
    if (this.#saving > 0) {
      this.#listed = tasks
      next = entries.flatMap((entry) => {
        const task = listed.get(entry.taskId)
        return task ? [entryOf(task)] : this.#moving.has(entry.taskId) ? [entry] : []
      })
      for (const task of shown) if (!here.has(task.id)) next = addEntry(next, entryOf(task))
    } else {
      next = shown.map(entryOf)
      entries.forEach((entry, index) => {
        if (this.#moving.has(entry.taskId) && !listed.has(entry.taskId)) next = addEntry(next, entry, index)
      })
    }
    this.setState({ entries: next })
  }

  /** Makes a change to a task being put in or taken out, the plan following today's tasks again once it's done. */
  async #moved(task: Task, change: TaskChange): Promise<Task | undefined> {
    this.#moving.add(task.id)
    try {
      return await this.#changes.change(task, change)
    } finally {
      this.#moving.delete(task.id)
    }
  }

  readonly search = (search: string): void => this.setState({ search })

  /** Plans a task for today, at a place among the rest, or last. */
  readonly add = async (task: Task, at?: number): Promise<void> => {
    this.setState({ entries: addEntry(this.state.entries ?? [], entryOf(task), at), problem: undefined })
    this.#save(task.id, at !== undefined)
    this.#analytics.track(ANALYTICS_CODES.today.taskPlanned, `planned ${task.ref} for today`, {
      taskId: task.id,
      taskRef: task.ref
    })
    const changed = await this.#moved(task, {
      type: TaskChangeType.UPDATE,
      request: whenRequest(When.TODAY, this.#today)
    })
    if (changed === undefined) {
      this.setState({
        entries: removeEntry(this.state.entries ?? [], task.id),
        problem: `${task.title} couldn't be planned for today.`
      })
    }
  }

  /**
   * Not today after all: it's left for soon; a repeating task, skipped this
   * time. It keeps its place in the day's order, so it's back there if this
   * is undone.
   */
  readonly remove = async (taskId: TaskId): Promise<void> => {
    const entry = this.state.entries?.find((planned) => planned.taskId === taskId)
    if (!entry) return
    this.setState({ entries: removeEntry(this.state.entries ?? [], taskId), problem: undefined })
    this.#analytics.track(ANALYTICS_CODES.today.taskUnplanned, `took ${entry.task.ref} out of today`, {
      taskId,
      taskRef: entry.task.ref
    })
    await this.#moved(
      entry.task,
      entry.task.repeat
        ? { type: TaskChangeType.OCCURRENCE, request: { outcome: OccurrenceOutcome.SKIPPED } }
        : { type: TaskChangeType.UPDATE, request: whenRequest(When.SOON, this.#today) }
    )
  }

  readonly move = (taskId: TaskId, to: number): void => {
    const from = this.state.entries?.findIndex((entry) => entry.taskId === taskId) ?? -1
    this.setState({ entries: moveEntry(this.state.entries ?? [], taskId, to), problem: undefined })
    this.#save(taskId, to < from)
    this.#analytics.track(ANALYTICS_CODES.today.reordered, "reordered today", { taskId, to })
  }

  /** A task's estimate has changed, and been saved. */
  readonly estimated = (task: Task): void =>
    this.setState({
      entries: this.state.entries?.map((entry) => (entry.taskId === task.id ? entryOf(task) : entry))
    })

  /**
   * Saves where a task is now, by the task it was put beside: before the one
   * below it when it went up, after the one above when it went down. So a
   * move made elsewhere meanwhile, of another task, is kept too, and this
   * one stays where it was put among what was seen.
   */
  #save(taskId: TaskId, up: boolean): void {
    const entries = this.state.entries ?? []
    const at = entries.findIndex((entry) => entry.taskId === taskId)
    const before = up ? entries[at + 1]?.taskId : undefined
    const after = before === undefined ? entries[at - 1]?.taskId : undefined
    const shown = entries.map((entry) => entry.taskId)
    this.#saving++
    this.#settled = this.#settled.then(async () => {
      try {
        await this.#api.move(this.#today, { task: taskId, ...(before && { before }), ...(after && { after }) }, shown)
        await this.#saved()
      } catch (error) {
        this.setState({ problem: `Today's order couldn't be saved: ${problemMessage(error)}` })
      }
      const listed = this.#listed
      if (--this.#saving === 0 && listed) {
        this.#listed = undefined
        this.showToday(listed)
      }
    })
  }

  /** Once every save so far is done. */
  readonly saved = (): Promise<void> => this.#settled
}
