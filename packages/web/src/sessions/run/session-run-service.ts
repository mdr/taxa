import type { TaskId } from "@taxa/shared/ids"
import { SessionOutcome, type Session, type UpdateSessionRequest } from "@taxa/shared/sessions/session"
import { nextAfter } from "@taxa/shared/sessions/session-timeline"
import type { Minutes } from "@taxa/shared/units"
import { problemMessage } from "../../api/problem-message.ts"
import { AbstractService } from "../../services/abstract-service.ts"
import type { Analytics } from "../../telemetry/analytics.ts"
import { ANALYTICS_CODES, type AnalyticsCode } from "../../telemetry/codes.ts"
import type { PlanEntry } from "../plan/plan-edits.ts"
import type { UndoActions } from "../../undo/undo-service.ts"
import type { SessionApi } from "../session-api.ts"

/** What's still to do in a session, in order: every task not finished, the one under way among them. */
export const toDoOf = (session: Session): PlanEntry[] =>
  session.items.filter(({ outcome }) => !outcome).map(({ task, minutes }) => ({ taskId: task.id, minutes }))

/** The time +15 min adds. */
export const MORE_MINUTES: Minutes = 15

/** The task just moved on from, which Undo takes back to. */
interface Finished {
  taskId: TaskId
  title: string
  outcome: SessionOutcome
}

export interface SessionRunState {
  busy: boolean
  problem: string | undefined
  /** Until the next change: the task just finished, to undo that. */
  undoable: Finished | undefined
  /** Until the next change: the task whose finishing was just undone, to redo that. */
  redoable: Finished | undefined
}

export interface SessionRunListener {
  /** The session as the server has it now. */
  changed: (session: Session) => void
  /** It changed elsewhere meanwhile: fetch it afresh. */
  stale: () => void
}

/** What you do to a session under way: each sent to the server as one change, against the version shown. */
export class SessionRunService extends AbstractService<SessionRunState> {
  readonly #api: SessionApi
  readonly #analytics: Analytics
  readonly #listener: SessionRunListener
  /** The change being sent, which undo and redo wait for. */
  #sending: Promise<unknown> = Promise.resolve()
  /** The session as the server last answered, perhaps newer than the page has shown yet. */
  #latest: Session | undefined

  constructor(api: SessionApi, analytics: Analytics, listener: SessionRunListener) {
    super({ busy: false, problem: undefined, undoable: undefined, redoable: undefined })
    this.#api = api
    this.#analytics = analytics
    this.#listener = listener
  }

  #send(
    session: Session,
    request: UpdateSessionRequest,
    code: AnalyticsCode,
    msg: string,
    fields: Record<string, string | number> = {}
  ): Promise<boolean> {
    if (this.state.busy) return Promise.resolve(false)
    const sending = this.#sent(session, request, code, msg, fields)
    this.#sending = sending
    return sending
  }

  async #sent(
    session: Session,
    request: UpdateSessionRequest,
    code: AnalyticsCode,
    msg: string,
    fields: Record<string, string | number>
  ): Promise<boolean> {
    this.setState({ busy: true, problem: undefined, undoable: undefined, redoable: undefined })
    try {
      const changed = await this.#api.updateSession(session.id, request, session.version)
      this.#latest = changed
      this.#analytics.track(code, msg, { sessionId: session.id, ...fields })
      this.setState({ busy: false })
      this.#listener.changed(changed)
      return true
    } catch (error) {
      this.setState({ busy: false, problem: problemMessage(error) })
      this.#listener.stale()
      return false
    }
  }

  /** Moves on from the task under way, done or not, to the next one still to do; until the next change, it can be undone. */
  readonly finish = async (session: Session, outcome: SessionOutcome): Promise<void> => {
    const current = session.items.find(({ task }) => task.id === session.current?.taskId)
    if (!current) return
    const sent = await this.#send(
      session,
      { finish: outcome, finishing: current.task.id, start: nextAfter(session, current.task.id) },
      ANALYTICS_CODES.session.taskFinished,
      outcome === SessionOutcome.DONE ? "finished a session's task" : "stopped a session's task",
      { outcome }
    )
    if (sent) this.setState({ undoable: { taskId: current.task.id, title: current.task.title, outcome } })
  }

  /** Takes back the last Done or Stop here: that task is under way again, and the one moved on to waits next. */
  readonly undo = async (session: Session): Promise<void> => {
    const { undoable } = this.state
    if (!undoable) return
    const sent = await this.#send(
      session,
      { start: undoable.taskId },
      ANALYTICS_CODES.session.finishUndone,
      "undid finishing a session's task",
      {
        outcome: undoable.outcome
      }
    )
    if (sent) this.setState({ redoable: undoable })
  }

  /** Finishes again the task whose finishing was just undone, if it's still under way. */
  readonly redo = async (session: Session): Promise<void> => {
    const { redoable } = this.state
    if (redoable && session.current?.taskId === redoable.taskId) await this.finish(session, redoable.outcome)
  }

  /**
   * ⌘Z: once what's being sent is answered, takes back moving on if that's
   * on offer, or else the tab's last change. Never the tab's while moving on
   * is still being sent, as that's the last change.
   */
  readonly undoLast = async (session: Session, history: Pick<UndoActions, "undo">): Promise<void> => {
    await this.#sending
    if (this.state.undoable) await this.undo(this.#newest(session))
    else await history.undo()
  }

  /** ⇧⌘Z: as undoLast, for redo. */
  readonly redoLast = async (session: Session, history: Pick<UndoActions, "redo">): Promise<void> => {
    await this.#sending
    if (this.state.redoable) await this.redo(this.#newest(session))
    else await history.redo()
  }

  #newest(session: Session): Session {
    const latest = this.#latest
    return latest?.id === session.id && latest.version > session.version ? latest : session
  }

  readonly startTask = async (session: Session, taskId: TaskId): Promise<void> => {
    await this.#send(session, { start: taskId }, ANALYTICS_CODES.session.taskStarted, "started a session's task")
  }

  /** More time for the task under way, moving the rest later. */
  readonly addTime = async (session: Session): Promise<void> => {
    await this.#send(
      session,
      {
        set: {
          items: session.items.map(({ task, minutes }) => ({
            taskId: task.id,
            minutes: task.id === session.current?.taskId ? minutes + MORE_MINUTES : minutes
          }))
        }
      },
      ANALYTICS_CODES.session.timeAdded,
      "gave a session's task more time",
      { minutes: MORE_MINUTES }
    )
  }

  /** A new plan; starting a task with it, if one's put ahead of the task under way. */
  readonly replan = async (session: Session, plan: readonly PlanEntry[], start?: TaskId): Promise<void> => {
    await this.#send(
      session,
      { set: { items: plan.map(({ taskId, minutes }) => ({ taskId, minutes })) }, ...(start ? { start } : {}) },
      ANALYTICS_CODES.session.replanned,
      "replanned a session",
      { tasks: plan.length }
    )
  }

  /**
   * A new order for what's still to do, finished tasks kept ahead of it. The
   * top of it is the task under way: put another there, and that's started
   * now, the other waiting next.
   */
  readonly replanToDo = async (session: Session, toDo: readonly PlanEntry[]): Promise<void> => {
    const finished = session.items
      .filter(({ outcome }) => outcome)
      .map(({ task, minutes }) => ({ taskId: task.id, minutes }))
    const first = toDo[0]?.taskId
    const current = session.current?.taskId
    await this.replan(session, [...finished, ...toDo], current !== undefined && first !== current ? first : undefined)
  }

  readonly end = async (session: Session): Promise<void> => {
    await this.#send(session, { end: true }, ANALYTICS_CODES.session.ended, "ended a session", {
      done: session.items.filter(({ outcome }) => outcome === SessionOutcome.DONE).length,
      tasks: session.items.length
    })
  }

  /** Keeps the note written after a session, if it's changed. */
  readonly saveNote = async (session: Session, note: string): Promise<void> => {
    if (note === session.note) return
    await this.#send(session, { set: { note } }, ANALYTICS_CODES.session.noteSaved, "noted a session")
  }
}
