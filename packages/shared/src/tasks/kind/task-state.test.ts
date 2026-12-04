import { agentId, domainId, userId } from "@taxa/shared/ids"
import { describe, expect, it } from "vite-plus/test"
import { ClearableField } from "@taxa/shared/tasks/task-requests"
import { Energy, Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { ActivityType } from "../../activity/activity.ts"
import { changesFromNothing } from "../../kinds/changes.ts"
import type { Held, OpContext } from "../../kinds/operation.ts"
import { reverted, RevertType, type Reverted } from "../../kinds/revert.ts"
import { TASK_FIELDS, type TaskState } from "./task-fields.ts"
import { TASK_KIND } from "./task-kind.ts"
import { changeStatus, editTask } from "./task-state.ts"

const HOME = domainId("0190a1b2-0000-7000-8000-00000000000a")
const WORK = domainId("0190a1b2-0000-7000-8000-00000000000b")
const MATT = userId("0190a1b2-0000-7000-8000-000000000001")

const makeState = (overrides: Partial<TaskState> = {}): TaskState => ({
  domainId: HOME,
  inboxUserId: MATT,
  title: "Fix the tap",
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
  cancelledReason: undefined,
  ...overrides
})

const NOW = Date.UTC(2026, 0, 7, 10, 0)
const CONTEXT: OpContext = {
  newId: () => "0190a1b2-0000-7000-8000-0000000000ff",
  actor: {
    userId: MATT,
    agentId: agentId("0190a1b2-0000-7000-8000-000000000002"),
    agentContext: "mdr/taxa"
  },
  today: "2026-01-07",
  now: NOW
}

describe("editTask", () => {
  it("sets and clears fields, logging only what changed", () => {
    const before = makeState({ due: "2026-01-09", energy: Energy.LOW })
    const { state, changes } = editTask(before, {
      set: { title: "Fix the kitchen tap", priority: Priority.NORMAL, scheduled: "2026-01-08" },
      clear: [ClearableField.DUE]
    })
    expect(state).toEqual({ ...before, title: "Fix the kitchen tap", scheduled: "2026-01-08", due: undefined })
    expect(changes).toEqual({
      title: { from: "Fix the tap", to: "Fix the kitchen tap" },
      scheduled: { to: "2026-01-08" },
      due: { from: "2026-01-09" }
    })
  })

  it("changes nothing when nothing differs", () => {
    expect(editTask(makeState(), { set: { title: "Fix the tap" }, clear: [ClearableField.DUE] }).changes).toEqual({})
  })
})

describe("changeStatus", () => {
  it("records who is working on a task in progress", () => {
    const { state } = changeStatus(makeState(), { status: TaskStatus.IN_PROGRESS }, CONTEXT)
    expect(state.inProgressBy).toEqual(CONTEXT.actor)
  })

  it("waits on something, following up in a week unless told when", () => {
    const waiting = changeStatus(makeState(), { status: TaskStatus.WAITING, waitingOn: "the plumber" }, CONTEXT)
    expect(waiting.state).toMatchObject({ waitingOn: "the plumber", followUp: "2026-01-14" })
    const sooner = changeStatus(makeState(), { status: TaskStatus.WAITING, followUp: "2026-01-09" }, CONTEXT)
    expect(sooner.state).toMatchObject({ waitingOn: undefined, followUp: "2026-01-09" })
  })

  it("records when a task was done, and forgets the status it left", () => {
    const inProgress = changeStatus(makeState(), { status: TaskStatus.IN_PROGRESS }, CONTEXT).state
    const { state, changes } = changeStatus(inProgress, { status: TaskStatus.DONE }, CONTEXT)
    expect(state).toMatchObject({ status: TaskStatus.DONE, completedAt: NOW, inProgressBy: undefined })
    expect(changes["completedAt"]).toEqual({ to: "2026-01-07T10:00:00.000Z" })
    expect(changes["status"]).toEqual({ from: TaskStatus.IN_PROGRESS, to: TaskStatus.DONE })
  })

  it("keeps the original time when a done task is marked done again", () => {
    const done = changeStatus(makeState(), { status: TaskStatus.DONE }, CONTEXT).state
    expect(changeStatus(done, { status: TaskStatus.DONE }, { ...CONTEXT, now: NOW + 1000 }).changes).toEqual({})
  })

  it("cancels with a reason, and reopening clears it", () => {
    const cancelled = changeStatus(makeState(), { status: TaskStatus.CANCELLED, reason: "sold the house" }, CONTEXT)
    expect(cancelled.state).toMatchObject({ cancelledAt: NOW, cancelledReason: "sold the house" })
    const reopened = changeStatus(cancelled.state, { status: TaskStatus.OPEN }, CONTEXT)
    // Filed by cancelling, and left filed.
    expect(reopened.state).toEqual({ ...makeState(), inboxUserId: undefined })
  })
})

describe("changesFromNothing", () => {
  it("logs every field a new task has", () => {
    expect(changesFromNothing(TASK_FIELDS, makeState({ due: "2026-01-09" }))).toEqual({
      domainId: { to: HOME },
      inboxUserId: { to: MATT },
      title: { to: "Fix the tap" },
      notes: { to: "" },
      status: { to: TaskStatus.OPEN },
      priority: { to: Priority.NORMAL },
      due: { to: "2026-01-09" }
    })
  })
})

const held = (state: TaskState, more: Partial<Held<TaskState>> = {}): Held<TaskState> => ({
  state,
  version: 2,
  deletedAt: undefined,
  uncreated: false,
  name: "H-1",
  ...more
})

/** A task with an edit or a status change taken back. */
const revertedState = (
  state: TaskState,
  changes: Parameters<typeof reverted>[2]["changes"],
  type = ActivityType.TASK_UPDATED
): Reverted<TaskState> => reverted(TASK_KIND, held(state), { type, changes }, CONTEXT)

describe("reverted", () => {
  it("puts back what a change did, times and cleared fields too", () => {
    const inProgress = changeStatus(makeState({ priority: Priority.HIGH }), { status: TaskStatus.IN_PROGRESS }, CONTEXT)
    const done = changeStatus(inProgress.state, { status: TaskStatus.DONE }, CONTEXT)
    const reverted = revertedState(done.state, done.changes)
    expect(reverted).toEqual({
      type: RevertType.REVERTED,
      outcome: { state: inProgress.state, changes: expect.anything(), activity: ActivityType.TASK_UPDATED }
    })
    const cancelled = changeStatus(makeState(), { status: TaskStatus.CANCELLED, reason: "moved" }, CONTEXT)
    const reopened = changeStatus(cancelled.state, { status: TaskStatus.OPEN }, CONTEXT)
    expect(revertedState(reopened.state, reopened.changes)).toMatchObject({ outcome: { state: cancelled.state } })
  })

  it("takes back moving a task to another domain", () => {
    const moved = editTask(makeState(), { set: { domainId: WORK }, clear: [] })
    expect(revertedState(moved.state, moved.changes)).toMatchObject({ outcome: { state: makeState() } })
  })

  it("won't overwrite what's changed since, saying which", () => {
    const edited = editTask(makeState(), { set: { title: "Fix the kitchen tap", priority: Priority.HIGH }, clear: [] })
    const since = editTask(edited.state, { set: { priority: Priority.LOW }, clear: [] }).state
    expect(revertedState(since, edited.changes)).toEqual({ type: RevertType.CHANGED_SINCE, fields: ["priority"] })
  })

  it("uncreates what a change made, restores what it deleted, and deletes again what it restored", () => {
    const task = held(makeState())
    const uncreated = reverted(TASK_KIND, task, { type: ActivityType.TASK_CREATED, changes: {} }, CONTEXT)
    expect(uncreated).toMatchObject({
      outcome: {
        changes: { deletedAt: { to: "2026-01-07T10:00:00.000Z" }, uncreated: { to: true } },
        activity: ActivityType.TASK_DELETED
      }
    })
    const gone = held(makeState(), { deletedAt: NOW, uncreated: true })
    expect(reverted(TASK_KIND, gone, { type: ActivityType.TASK_DELETED, changes: {} }, CONTEXT)).toMatchObject({
      outcome: {
        changes: { deletedAt: { from: "2026-01-07T10:00:00.000Z" }, uncreated: { from: true } },
        activity: ActivityType.TASK_RESTORED
      }
    })
    const redone = { type: ActivityType.TASK_RESTORED, changes: { uncreated: { from: true } } }
    expect(reverted(TASK_KIND, task, redone, CONTEXT)).toMatchObject({
      outcome: { changes: { uncreated: { to: true } } }
    })
    const restored = { type: ActivityType.TASK_RESTORED, changes: {} }
    expect(reverted(TASK_KIND, task, restored, CONTEXT)).toMatchObject({
      outcome: { changes: { deletedAt: { to: "2026-01-07T10:00:00.000Z" } } }
    })
  })

  it("turns round what a change logged beside its fields, under the undo's own name", () => {
    const occurrence = { id: "0190a1b2-0000-7000-8000-0000000000aa", date: "2026-01-05" }
    const done = { type: ActivityType.TASK_OCCURRENCE_RECORDED, changes: { occurrence: { to: occurrence } } }
    expect(reverted(TASK_KIND, held(makeState()), done, CONTEXT)).toMatchObject({
      outcome: { changes: { occurrence: { from: occurrence } }, activity: ActivityType.TASK_OCCURRENCE_UNDONE }
    })
  })
})
