import type { Comment } from "@taxa/shared/comments/comment"
import type { CommentId, TaskId } from "@taxa/shared/ids"
import type { Task } from "@taxa/shared/tasks/task"
import type { Ms, Version } from "@taxa/shared/units"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { CoreOp, KindName } from "@taxa/shared/kinds/kind"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import type { QueuedOp } from "../store/outbox/queued-op.ts"
import type { KindValues } from "../store/store-records.ts"
import type { Made, StoreChanges, StoreService } from "../store/store-service.ts"

/** What undo needs of the store: to change, hear answers, and take back or queue again what's unsent. */
type UndoStore = StoreChanges & Pick<StoreService, "cancel" | "again" | "state">
import { problemMessage } from "../api/problem-message.ts"
import { AbstractService } from "../services/abstract-service.ts"
import type { Scheduler } from "../services/scheduler.ts"
import { createServiceContext, useService, useServiceState } from "../services/service-hooks.ts"
import type { ChangeOrder } from "../tasks/changes/change-order.ts"
import type { ChangeHistory, TaskChange } from "../tasks/changes/task-changes-service.ts"
import { addedLabel, changedLabel, changeLabel } from "./change-label.ts"
import type { Analytics } from "../telemetry/analytics.ts"
import { ANALYTICS_CODES } from "../telemetry/codes.ts"

/** How long the notice of an undo stays. */
export const UNDO_NOTICE_MS: Ms = 6000

/** How many changes back undo can go. */
const HISTORY = 100

enum StepType {
  TASK = "TASK",
  COMMENT = "COMMENT",
  GROUP = "GROUP"
}

/** The operation that made a change: undone by its id, and shown undone, before the server's answered, by what it changed. */
interface StepOp {
  id: string | undefined
  undoes: LoggedChange | undefined
  /** Taken back before it was sent, so never made: queued again to redo it. */
  taken?: QueuedOp
}

const opOf = ({ id, changes, activity }: Made<KindName>): StepOp => ({
  id,
  undoes: activity === undefined ? undefined : { type: activity, changes }
})

/** A change to a task that can be undone, or redone: the version it brought the task to, and the operation that made it. */
interface TaskStep {
  type: StepType.TASK
  taskId: TaskId
  version: Version
  op: StepOp
  label: string
}

/** A change to a comment that can be undone, or redone: the version it brought the comment to. */
interface CommentStep {
  type: StepType.COMMENT
  commentId: CommentId
  taskId: TaskId
  version: Version
  op: StepOp
  label: string
  /** Whether the change deleted it, so it can be offered back. */
  deletes: boolean
}

/** Changes made together, to several tasks at once: undone and redone together. */
interface GroupStep {
  type: StepType.GROUP
  steps: readonly TaskStep[]
  label: string
}

type Step = TaskStep | CommentStep | GroupStep

/** A change to a comment, made in turn with the tab's other changes and noted to undo. */
export interface CommentChange {
  /** The comment changed; none for one being added. */
  id: CommentId | undefined
  make: () => Promise<Made<KindName.COMMENT>>
  /** What it does, in a few words, for the notice once it's undone: `Commented on H-3`. */
  label: string
  /** Whether it deletes the comment. */
  deletes?: boolean
}

export enum NoticeType {
  UNDONE = "UNDONE",
  REDONE = "REDONE",
  REFUSED = "REFUSED"
}

export interface UndoNotice {
  type: NoticeType
  text: string
}

export interface UndoState {
  /** Changes made here, oldest first: undo takes back the last. */
  undoable: readonly Step[]
  /** Changes undone, oldest first: redo puts back the last. */
  redoable: readonly Step[]
  notice: UndoNotice | undefined
}

/** A change to a task undone or redone: the version it had brought the task to, and the task now. */
export interface Undone {
  taskId: TaskId
  version: Version
  task: Task
}

export interface UndoActions extends ChangeHistory {
  /** Adds a task, in turn with the tab's other changes, noting it to undo. */
  add: (adding: () => Promise<Made<KindName.TASK>>) => Promise<Task>
  /** Makes a change to a comment, in turn with the tab's other changes, noting it to undo; refused, it rejects. */
  changeComment: (change: CommentChange) => Promise<Comment>
  /** Undoes the last change asked for here, once it's been answered; what that was if it was to a task, unless there was none or it was refused. */
  undo: () => Promise<Undone | undefined>
  redo: () => Promise<Undone | undefined>
  /** Undoes the change that brought a task to a version, by default the one it's at, whether made here or not; the task then, or undefined if refused. */
  undoChange: (task: Task, version?: Version) => Promise<Task | undefined>
  dismiss: () => void
  /** Whether the change that brought a task to its version is the last made here, which undo would take back. */
  isLatest: (task: Task) => boolean
  /** Makes changes to several tasks, noted as one, so one undo takes them all back: `label` says what, as `Moved 3 tasks`. */
  together: <T>(label: string, make: () => Promise<T>) => Promise<T>
}

/** A ref still waiting for its number: `H-…`. */
const PENDING_REF = /\b[A-Z0-9]+-…/

/** The ref in a record the server's answered with, if it has one. */
const versionOf = (record: unknown): Version | undefined => {
  const version = (record as { version?: unknown } | undefined)?.version
  return typeof version === "number" ? version : undefined
}

const refOf = (record: unknown): string | undefined => {
  const ref = (record as { ref?: unknown } | undefined)?.ref
  return typeof ref === "string" ? ref : undefined
}

const taskStep = (task: Task, label: string, op: StepOp): TaskStep => ({
  type: StepType.TASK,
  taskId: task.id,
  version: task.version,
  op,
  label
})

const isLatestIn = ({ undoable }: UndoState, task: Task): boolean => {
  const last = undoable.at(-1)
  return last?.type === StepType.TASK && last.taskId === task.id && last.version === task.version
}

/** Whether the last change made here deleted a comment on this task, which undo would bring back. */
const deletedCommentLastIn = ({ undoable }: UndoState, taskId: TaskId): boolean => {
  const last = undoable.at(-1)
  return last?.type === StepType.COMMENT && last.deletes && last.taskId === taskId
}

/** What undoing or redoing a step came to: the task, for a change to one. */
interface Taken {
  task: Task | undefined
}

/**
 * Undo and redo for every change made in this tab (docs/offline.md, section
 * 8). An undo is an operation too, queued like any other: the server takes
 * back the change the step's operation made, and till it's answered the
 * page shows it taken back by the kind's own rules. So undoing an undo
 * redoes, and the history survives changes made elsewhere in between,
 * unless they changed what's being undone.
 */
export class UndoService extends AbstractService<UndoState> implements UndoActions {
  readonly #store: UndoStore
  readonly #analytics: Analytics
  readonly #scheduler: Scheduler
  readonly #order: ChangeOrder
  #cancelNotice: (() => void) | undefined
  /** The changes made so far by changes being made together. */
  #gathering: TaskStep[] | undefined

  constructor(store: UndoStore, analytics: Analytics, scheduler: Scheduler, order: ChangeOrder) {
    super({ undoable: [], redoable: [], notice: undefined })
    this.#store = store
    this.#order = order
    this.#analytics = analytics
    this.#scheduler = scheduler
  }

  readonly recordChange = (task: Task, change: TaskChange, made: Made<KindName.TASK>): void =>
    this.#record(taskStep(task, changeLabel(change, task), opOf(made)))

  readonly add = (adding: () => Promise<Made<KindName.TASK>>): Promise<Task> =>
    this.#order.add(async () => {
      const made = await adding()
      this.#record(taskStep(made.value, addedLabel(made.value), opOf(made)))
      return made.value
    })

  readonly changeComment = ({ id, make, label, deletes = false }: CommentChange): Promise<Comment> => {
    const made = async (): Promise<Comment> => {
      const change = await make()
      const comment = change.value
      this.#record({
        type: StepType.COMMENT,
        commentId: comment.id,
        taskId: comment.taskId,
        version: comment.version,
        op: opOf(change),
        label,
        deletes
      })
      return comment
    }
    return id === undefined ? this.#order.add(made) : this.#order.change(id, made)
  }

  readonly together = async <T>(label: string, make: () => Promise<T>): Promise<T> => {
    const gathered: TaskStep[] = []
    this.#gathering = gathered
    try {
      return await make()
    } finally {
      this.#gathering = undefined
      const [only] = gathered
      if (gathered.length > 1) this.#record({ type: StepType.GROUP, steps: gathered, label })
      else if (only) this.#record(only)
    }
  }

  /**
   * Once the server's taken a step's operation, what it says it changed
   * replaces what the page worked out: times are the server's, and an undo of
   * a change that replaced someone's puts back what was really there.
   */
  #corrected(step: Step): void {
    const ops = step.type === StepType.GROUP ? step.steps.map(({ op }) => op) : [step.op]
    for (const { id, undoes } of ops) {
      if (id === undefined || undoes === undefined) continue
      this.#store.answer(id).then(
        ({ changes, record }) => this.#correct(id, { type: undoes.type, changes }, refOf(record), versionOf(record)),
        () => undefined
      )
    }
  }

  /** A step's change as the server made it: what it changed, the task's number, and the version it really came to. */
  #correct(id: string, undoes: LoggedChange, ref: string | undefined, version: Version | undefined): void {
    // A task added here is named by its number once the server's given it one.
    const named = (label: string): string => (ref === undefined ? label : label.replace(PENDING_REF, ref))
    const fix = <S extends TaskStep | CommentStep>(each: S): S =>
      each.op.id === id
        ? { ...each, version: version ?? each.version, op: { id, undoes }, label: named(each.label) }
        : each
    const fixed = (steps: readonly Step[]): Step[] =>
      steps.map((each) => (each.type === StepType.GROUP ? { ...each, steps: each.steps.map(fix) } : fix(each)))
    this.setState({ undoable: fixed(this.state.undoable), redoable: fixed(this.state.redoable) })
  }

  #record(step: Step): void {
    this.#corrected(step)
    if (this.#gathering && step.type === StepType.TASK) {
      this.#gathering.push(step)
      return
    }
    // What an undo did is old news once something else changes.
    this.dismiss()
    this.setState({ undoable: [...this.state.undoable, step].slice(-HISTORY), redoable: [] })
  }

  readonly undo = (): Promise<Undone | undefined> =>
    this.#order.undo(async () => {
      const step = this.state.undoable.at(-1)
      return step && this.#undone(step, await this.#take(step, true))
    })

  readonly redo = (): Promise<Undone | undefined> =>
    this.#order.undo(async () => {
      const step = this.state.redoable.at(-1)
      return step && this.#undone(step, await this.#take(step, false))
    })

  readonly undoChange = (task: Task, version: Version = task.version): Promise<Task | undefined> =>
    this.#order.undo(async () => {
      const step = this.state.undoable.find(
        (other) => other.type === StepType.TASK && other.taskId === task.id && other.version === version
      )
      const unknown = { ...taskStep(task, changedLabel(task), { id: undefined, undoes: undefined }), version }
      return (await this.#take(step ?? unknown, true))?.task
    })

  /** As #takeTask, for each change in a group, latest first; the group of those taken, and why any weren't. */
  async #takeGroup(step: GroupStep, undoing: boolean): Promise<{ group: GroupStep | undefined; refused: string[] }> {
    const taken: TaskStep[] = []
    const refused: string[] = []
    for (const each of [...step.steps].reverse()) {
      try {
        const { version, op } = await this.#takeTask(each, undoing)
        taken.unshift({ ...each, version, op })
        this.#corrected({ ...each, version, op })
        this.#watch({ ...each, version, op })
      } catch (error) {
        refused.push(problemMessage(error))
      }
    }
    return { group: taken.length > 0 ? { ...step, steps: taken } : undefined, refused }
  }

  /** Undoes or redoes a group: those that can be, with a notice saying what couldn't. */
  async #takeAll(step: GroupStep, undoing: boolean): Promise<Taken> {
    const { undoable, redoable } = this.state
    const without = (steps: readonly Step[]): Step[] => steps.filter((other) => other !== step)
    this.setState({ undoable: without(undoable), redoable: without(redoable) })
    const { group, refused } = await this.#takeGroup(step, undoing)
    if (group)
      this.setState(
        undoing ? { redoable: [...this.state.redoable, group] } : { undoable: [...this.state.undoable, group] }
      )
    const done = `${undoing ? "Undid" : "Redid"}: ${step.label}`
    const [problem] = refused
    if (problem === undefined) this.#notify({ type: undoing ? NoticeType.UNDONE : NoticeType.REDONE, text: done })
    else
      this.#notify({
        type: NoticeType.REFUSED,
        text: group ? `${done}, but not ${refused.length} of them: ${problem}` : problem
      })
    return { task: undefined }
  }

  #undone(step: Step, taken: Taken | undefined): Undone | undefined {
    return step.type === StepType.TASK && taken?.task
      ? { taskId: step.taskId, version: step.version, task: taken.task }
      : undefined
  }

  readonly dismiss = (): void => {
    this.#cancelNotice?.()
    this.#cancelNotice = undefined
    if (this.state.notice) this.setState({ notice: undefined })
  }

  readonly isLatest = (task: Task): boolean => isLatestIn(this.state, task)

  readonly dispose = (): void => this.#cancelNotice?.()

  /**
   * Undoes a step's change: taken back from the queue if the server hasn't
   * heard of it; queued again if that's how it was undone; else an undo
   * queued, by its operation if it's known, or by the version it made. What
   * it then is, if it still is, and the operation to undo this in turn.
   */
  async #undoOf<K extends KindName.TASK | KindName.COMMENT>(
    kind: K,
    record: string,
    step: TaskStep | CommentStep
  ): Promise<{ value: KindValues[K] | undefined; op: StepOp }> {
    const { op } = step
    if (op.taken) {
      const made = await this.#store.again<K>(op.taken)
      return { value: made.value, op: opOf(made) }
    }
    const taken = op.id === undefined ? undefined : await this.#store.cancel(op.id)
    if (taken)
      return {
        value: this.#store.state.records?.[kind].get(record),
        op: { id: undefined, undoes: undefined, taken }
      }
    const request = op.id === undefined ? { version: step.version } : { op: op.id }
    const made = await this.#store.change(kind, CoreOp.UNDO, record, request, { undoes: op.undoes })
    return { value: made.value, op: opOf(made) }
  }

  /** Undoes the change a step made to a task: the version that brings it to, the undo's own operation, and the task. */
  async #takeTask(step: TaskStep, undoing: boolean): Promise<{ version: Version; op: StepOp; taken: Taken }> {
    const { value: task, op } = await this.#undoOf(KindName.TASK, step.taskId, step)
    this.#analytics.track(
      undoing ? ANALYTICS_CODES.task.undone : ANALYTICS_CODES.task.redone,
      `${undoing ? "undid" : "redid"} a change to ${task?.ref ?? "a task"}`,
      { taskId: step.taskId, taskRef: task?.ref ?? "" }
    )
    return { version: task?.version ?? step.version, op, taken: { task } }
  }

  /** As #takeTask, for a comment. */
  async #takeComment(step: CommentStep, undoing: boolean): Promise<{ version: Version; op: StepOp; taken: Taken }> {
    const { value: comment, op } = await this.#undoOf(KindName.COMMENT, step.commentId, step)
    this.#analytics.track(
      undoing ? ANALYTICS_CODES.comment.undone : ANALYTICS_CODES.comment.redone,
      `${undoing ? "undid" : "redid"} a change to a comment`,
      { taskId: step.taskId, commentId: step.commentId }
    )
    return { version: comment?.version ?? step.version, op, taken: { task: undefined } }
  }

  /**
   * Undoes a step, or redoes one: either way, the server undoes the change
   * that brought its task or comment to its version. Never rejects. If the
   * server's never reached, the step stays where it was, to try again.
   */
  async #take(step: Step, undoing: boolean): Promise<Taken | undefined> {
    if (step.type === StepType.GROUP) return this.#takeAll(step, undoing)
    const without = (steps: readonly Step[]): Step[] => steps.filter((other) => other !== step)
    const { undoable, redoable } = this.state
    this.setState({ undoable: without(undoable), redoable: without(redoable) })
    try {
      const { version, op, taken } =
        step.type === StepType.TASK ? await this.#takeTask(step, undoing) : await this.#takeComment(step, undoing)
      const next = { ...step, version, op }
      this.#corrected(next)
      this.#watch(next)
      this.setState(
        undoing ? { redoable: [...this.state.redoable, next] } : { undoable: [...this.state.undoable, next] }
      )
      this.#notify(
        undoing
          ? { type: NoticeType.UNDONE, text: `Undid: ${step.label}` }
          : { type: NoticeType.REDONE, text: `Redid: ${step.label}` }
      )
      return taken
    } catch (error) {
      if (!(error instanceof TaxaApiError))
        this.setState({
          undoable: undoable.includes(step) ? [...undoable] : this.state.undoable,
          redoable: redoable.includes(step) ? [...redoable] : this.state.redoable
        })
      this.#notify({ type: NoticeType.REFUSED, text: problemMessage(error) })
      return undefined
    }
  }

  /**
   * If the server later refuses an undo or redo the page made at once, as
   * when the change was changed elsewhere since, it's taken off the history
   * and the notice says why.
   */
  #watch(step: TaskStep | CommentStep): void {
    const { id } = step.op
    if (id === undefined) return
    this.#store.answer(id).catch((error: unknown) => {
      if (!(error instanceof TaxaApiError)) return
      const without = (steps: readonly Step[]): Step[] =>
        steps.flatMap((other): Step[] => {
          if (other.type !== StepType.GROUP) return other.op.id === id ? [] : [other]
          const kept = other.steps.filter((each) => each.op.id !== id)
          return kept.length === 0 ? [] : [{ ...other, steps: kept }]
        })
      this.setState({ undoable: without(this.state.undoable), redoable: without(this.state.redoable) })
      // The server says what it couldn't do, and why.
      this.#notify({ type: NoticeType.REFUSED, text: problemMessage(error) })
    })
  }

  #notify(notice: UndoNotice): void {
    this.#cancelNotice?.()
    this.setState({ notice })
    this.#cancelNotice = this.#scheduler.after(UNDO_NOTICE_MS, () => {
      this.#cancelNotice = undefined
      this.setState({ notice: undefined })
    })
  }
}

export const UndoContext = createServiceContext<UndoService>()

export const useUndo = (): UndoActions => useService(UndoContext)

export const useIsLatestChange = (task: Task): boolean =>
  useServiceState(useService(UndoContext), (state) => isLatestIn(state, task))

/** Whether the last change made here deleted a comment on this task: it's offered back. */
export const useDeletedCommentLast = (taskId: TaskId): boolean =>
  useServiceState(useService(UndoContext), (state) => deletedCommentLastIn(state, taskId))

export const useUndoNotice = (): UndoNotice | undefined =>
  useServiceState(useService(UndoContext), ({ notice }) => notice)
