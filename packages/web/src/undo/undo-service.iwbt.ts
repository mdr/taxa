import { KindName } from "@taxa/shared/kinds/kind"
import { Priority, TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { QueryClient } from "@tanstack/react-query"
import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "../../../server/src/test-support/in-process-server.ts"
import type { TestUser } from "../../../server/src/test-support/test-user.ts"
import { useInProcessServer } from "../../../server/src/test-support/use-in-process-server.ts"
import { StoreService } from "../store/store-service.ts"
import { SlowApi } from "../test-support/slow-api.ts"
import { ChangeOrder } from "../tasks/changes/change-order.ts"
import { storeTaskCache } from "../tasks/changes/task-cache.ts"
import { TaskChangesService, TaskChangeType } from "../tasks/changes/task-changes-service.ts"
import { CommentsService, storeComments } from "../tasks/comments/comments-service.ts"
import { ANALYTICS_CODES } from "../telemetry/codes.ts"
import { FakeModeStore } from "../test-support/fake-mode-store.ts"
import { FakeScheduler } from "../test-support/fake-scheduler.ts"
import { testTelemetry, type TestTelemetry } from "../test-support/test-telemetry.ts"
import { NoticeType, UNDO_NOTICE_MS, UndoService } from "./undo-service.ts"
import { MemoryReplicaStorage } from "../test-support/memory-replica-storage.ts"

interface Setup {
  matt: TestUser
  api: SlowApi
  store: StoreService
  undo: UndoService
  changes: TaskChangesService
  scheduler: FakeScheduler
  telemetry: TestTelemetry
  /** Adds a task, as an agent might, and has the page catch up with it. */
  addTask: (title: string) => Promise<Task>
}

/** Matt's tab: its changes, and their history. */
const makeUndoService = async (server: InProcessServer): Promise<Setup> => {
  const matt = await server.user("Matt")
  await matt.addDomain("Home", "H")
  const scheduler = new FakeScheduler()
  const telemetry = testTelemetry()
  const api = new SlowApi(matt.client)
  const storage = new MemoryReplicaStorage()
  const store = new StoreService(api, telemetry.logger, () => Promise.resolve(storage), undefined, "test", {
    set: () => undefined,
    clear: () => undefined
  })
  const [me, domains] = await Promise.all([matt.client.me(), matt.client.domains()])
  store.know({ actor: { user: { id: me.user.id, name: me.user.name } }, timeZone: me.user.timeZone }, domains)
  await store.pull()
  const order = new ChangeOrder()
  const undo = new UndoService(store, telemetry.analytics, scheduler, order)
  const cache = storeTaskCache(store, new QueryClient())
  const changes = new TaskChangesService(store, cache, telemetry.analytics, telemetry.logger, undo, order)
  const addTask = async (title: string): Promise<Task> => {
    const task = await matt.addTask(title, { domain: "H" })
    await store.pull()
    return task
  }
  return { matt, api, store, undo, changes, scheduler, telemetry, addTask }
}

const high = { type: TaskChangeType.UPDATE, request: { set: { priority: Priority.HIGH } } } as const
const done = { type: TaskChangeType.STATUS, request: { status: TaskStatus.DONE } } as const

describe("UndoService", () => {
  const it = useInProcessServer()

  it("undoes and redoes comments with the tab's other changes: adding, editing and deleting", async ({ server }) => {
    const { matt, store, undo, changes, telemetry, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    const bodies = async (): Promise<string[]> => {
      await store.pull()
      return (await matt.client.comments(tap.id)).map(({ body }) => body)
    }
    const comments = new CommentsService(storeComments(store), undo, tap, telemetry.analytics, new FakeModeStore())
    await changes.change(tap, high)
    comments.write("Rang the plumbr")
    await comments.post()

    // The comment's the last change, so it's what's taken back, not the priority.
    await undo.undo()
    expect(await bodies()).toEqual([])
    expect(undo.state.notice).toEqual({ type: NoticeType.UNDONE, text: "Undid: Commented on H-1" })
    expect((await matt.client.task(tap.id)).priority).toBe(Priority.HIGH)
    await undo.redo()
    expect(await bodies()).toEqual(["Rang the plumbr"])

    const [posted] = await matt.client.comments(tap.id)
    comments.startEditing(posted!)
    comments.writeEdit("Rang the plumber")
    await comments.saveEdit(posted!)
    await undo.undo()
    expect(await bodies()).toEqual(["Rang the plumbr"])
    await undo.redo()
    expect(await bodies()).toEqual(["Rang the plumber"])

    const [edited] = await matt.client.comments(tap.id)
    await comments.remove(edited!)
    expect(await bodies()).toEqual([])
    await undo.undo()
    expect(await bodies()).toEqual(["Rang the plumber"])
    expect(telemetry.tracked().map(([code]) => code)).toContain(ANALYTICS_CODES.comment.undone)
  })

  it("undoes a comment before the server's heard of it: it's sent, then taken back", async ({ server }) => {
    const { matt, api, store, undo, telemetry, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    const comments = new CommentsService(storeComments(store), undo, tap, telemetry.analytics, new FakeModeStore())
    api.holdAnswers()
    comments.write("Rang the plumber")
    await comments.post()
    await undo.undo()
    api.letAnswersGo()
    await store.pull()
    expect(await matt.client.comments(tap.id)).toEqual([])
  })

  it("undoes the tab's changes, last first, across tasks, and redoes them", async ({ server }) => {
    const { matt, store, undo, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    const bins = await addTask("Put the bins out")
    const made = await changes.change(tap, high)
    const ticked = await changes.change(bins, done)
    expect([undo.isLatest(ticked!), undo.isLatest(made!)]).toEqual([true, false])
    const task = async (id: string): Promise<Task> => {
      await store.pull()
      return matt.client.task(id)
    }

    await undo.undo()
    expect((await task(bins.id)).status).toBe(TaskStatus.OPEN)
    expect(undo.state.notice).toEqual({ type: NoticeType.UNDONE, text: "Undid: Marked H-2 done" })
    await undo.undo()
    expect((await task(tap.id)).priority).toBe(Priority.NORMAL)
    await undo.redo()
    expect((await task(tap.id)).priority).toBe(Priority.HIGH)
    expect(undo.state.notice).toEqual({ type: NoticeType.REDONE, text: "Redid: Changed H-1" })
    await undo.redo()
    expect((await task(bins.id)).status).toBe(TaskStatus.DONE)
    expect(undo.state.redoable).toEqual([])

    // Pressed quickly, each waits for the one before.
    await Promise.all([undo.undo(), undo.undo(), undo.redo()])
    expect((await task(bins.id)).status).toBe(TaskStatus.OPEN)
    expect((await task(tap.id)).priority).toBe(Priority.HIGH)
  })

  it("deletes a task added by mistake, and a new change forgets what was undone", async ({ server }) => {
    const { matt, store, undo, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    const typo = await undo.add(() =>
      store.change(KindName.TASK, "CREATE", "0190a1b2-0000-7000-8000-0000000000aa", { title: "Fix the tpa" })
    )
    expect(typo.ref).toBe("H-…")
    await undo.undo()
    await store.pull()
    expect((await matt.client.tasks({})).map(({ title }) => title)).toEqual(["Fix the tap"])
    expect(undo.state.notice?.text).toBe("Undid: Added H-…")
    await changes.change(tap, { type: TaskChangeType.UPDATE, request: { set: { title: "Fix the kitchen tap" } } })
    expect(undo.state.redoable).toEqual([])
  })

  it("takes back a change the server hasn't heard of without sending it, and makes it again to redo", async ({
    server
  }) => {
    const { matt, api, store, undo, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    api.unreachable = true
    // Tried first, and held up, so what's after it isn't tried.
    await store.change(KindName.TASK, "UPDATE", tap.id, { set: { priority: Priority.LOW } })
    await undo.add(() =>
      store.change(KindName.TASK, "CREATE", "0190a1b2-0000-7000-8000-0000000000bb", { title: "Put the bins out" })
    )
    await store.pull()
    await undo.undo()
    expect(store.state.queue.map(({ type }) => type)).toEqual(["UPDATE"])
    expect(undo.state.notice?.text).toBe("Undid: Added H-…")
    await undo.redo()
    expect(store.state.queue.map(({ type }) => type)).toEqual(["UPDATE", "CREATE"])

    api.unreachable = false
    await store.pull()
    // Sent once, so it takes the next number.
    expect((await matt.client.tasks({})).map(({ ref, title }) => `${ref} ${title}`).sort()).toEqual([
      "H-1 Fix the tap",
      "H-2 Put the bins out"
    ])
  })

  it("undoes, redoes and undoes again a change tried and not answered, offline, with undos of its own", async ({
    server
  }) => {
    const { api, store, undo, matt, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    api.unreachable = true
    await undo.add(() => store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } }))
    await store.pull()
    const title = (): string | undefined => store.state.records?.[KindName.TASK].get(tap.id)?.title
    const queued = (): string[] => store.state.queue.map(({ type }) => type)
    // The server may have had it before the network failed: it's undone after it, not taken back.
    await undo.undo()
    expect([title(), queued()]).toEqual(["Fix the tap", ["UPDATE", "UNDO"]])
    await undo.redo()
    expect([title(), queued()]).toEqual(["Fix the kitchen tap", ["UPDATE"]])
    await store.pull()
    await undo.undo()
    expect([title(), queued()]).toEqual(["Fix the tap", ["UPDATE", "UNDO"]])
    expect(undo.state.notice?.type).not.toBe(NoticeType.REFUSED)

    api.unreachable = false
    await store.pull()
    expect((await matt.client.tasks({})).map(({ title }) => title)).toEqual(["Fix the tap"])
  })

  it("undoes a change on offer wherever it is in the history", async ({ server }) => {
    const { undo, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    const bins = await addTask("Put the bins out")
    const ticked = await changes.change(tap, done)
    await changes.change(bins, { type: TaskChangeType.UPDATE, request: { set: { priority: Priority.LOW } } })
    expect((await undo.undoChange(ticked!))?.status).toBe(TaskStatus.OPEN)
    expect(undo.state.undoable.map(({ label }) => label)).toEqual(["Changed H-2"])
  })

  it("says why it couldn't undo, keeping the change undone no further, and tracks what it did", async ({ server }) => {
    const { matt, store, undo, changes, scheduler, telemetry, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    await changes.change(tap, high)
    await store.pull()
    await matt.client.updateTask(tap.id, { set: { priority: Priority.LOW } })
    await store.pull()
    await undo.undo()
    expect(undo.state.notice?.type).toBe(NoticeType.REFUSED)
    expect(undo.state.notice?.text).toBe("Can't undo that: you changed H-1's priority since. Undo that first.")
    scheduler.advance(UNDO_NOTICE_MS)
    expect(undo.state.notice).toBeUndefined()

    const bins = await addTask("Put the bins out")
    await changes.change(bins, done)
    await undo.undo()
    await undo.redo()
    expect(
      telemetry
        .tracked()
        .filter(([code]) => code === ANALYTICS_CODES.task.undone || code === ANALYTICS_CODES.task.redone)
    ).toEqual([
      [ANALYTICS_CODES.task.undone, { taskId: bins.id, taskRef: "H-2" }],
      [ANALYTICS_CODES.task.redone, { taskId: bins.id, taskRef: "H-2" }]
    ])
  })

  it("says why it couldn't undo with no server, as far as it knows", async ({ server }) => {
    const { matt, api, store, undo, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    await changes.change(tap, high)
    await store.pull()
    await matt.client.updateTask(tap.id, { set: { priority: Priority.LOW } })
    await store.pull()
    api.unreachable = true
    await undo.undo()
    expect(undo.state.notice?.text).toBe("Can't undo that: H-1's priority has changed since.")
  })

  it("says why the server wouldn't undo, when what changed since wasn't yet known here", async ({ server }) => {
    const { matt, store, changes, undo, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    await changes.change(tap, high)
    await store.pull()
    await matt.client.updateTask(tap.id, { set: { priority: Priority.LOW } })
    await undo.undo()
    await store.pull()
    expect(store.state.notice).toBe("Can't undo that: you changed H-1's priority since. Undo that first.")
    expect((await matt.client.task(tap.id)).priority).toBe(Priority.LOW)
  })

  it("undoes the last change made, though the server hasn't answered it yet", async ({ server }) => {
    const { matt, api, store, undo, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    await changes.change(tap, high)
    api.holdAnswers()
    await changes.change(tap, done)
    await undo.undo()
    api.letAnswersGo()
    await store.pull()
    expect(undo.state.notice?.text).toBe("Undid: Marked H-1 done")
    const now = await matt.client.task(tap.id)
    expect([now.status, now.priority]).toEqual([TaskStatus.OPEN, Priority.HIGH])
  })

  it("makes a change asked for after an undo on what the undo left", async ({ server }) => {
    const { matt, api, store, undo, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    await changes.change(tap, high)
    api.holdAnswers()
    await undo.undo()
    const renamed = await changes.change(tap, {
      type: TaskChangeType.UPDATE,
      request: { set: { title: "Fix the kitchen tap" } }
    })
    expect(renamed).toMatchObject({ title: "Fix the kitchen tap", priority: Priority.NORMAL })
    api.letAnswersGo()
    await store.pull()
    expect(await matt.client.task(tap.id)).toMatchObject({ title: "Fix the kitchen tap", priority: Priority.NORMAL })
  })

  it("undoes with no server, sending the undo once there is one", async ({ server }) => {
    const { matt, api, store, undo, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    await changes.change(tap, high)
    api.unreachable = true
    await undo.undo()
    expect(undo.state.notice).toEqual({ type: NoticeType.UNDONE, text: "Undid: Changed H-1" })
    expect(store.state.records?.[KindName.TASK].get(tap.id)?.priority).toBe(Priority.NORMAL)
    api.unreachable = false
    await store.pull()
    expect((await matt.client.task(tap.id)).priority).toBe(Priority.NORMAL)
  })

  it("sends a change again when its answer's lost, and it's done once", async ({ server }) => {
    const { matt, api, store, changes, addTask } = await makeUndoService(server)
    const tap = await addTask("Fix the tap")
    api.loseNextAnswer = true
    await changes.change(tap, { type: TaskChangeType.UPDATE, request: { appendNotes: "Washer's in the drawer" } })
    await store.pull()
    await store.pull()
    expect(store.state.queue).toEqual([])
    expect((await matt.client.task(tap.id)).notes).toBe("Washer's in the drawer")
  })

  it("undoes and redoes changes made together as one, and says if any can't be", async ({ server }) => {
    const { matt, store, undo, changes, addTask } = await makeUndoService(server)
    const tasks = [await addTask("Fix the tap"), await addTask("Paint the fence")]
    const priorities = async (): Promise<Priority[]> => {
      await store.pull()
      return Promise.all(tasks.map(async ({ id }) => (await matt.client.task(id)).priority))
    }
    await undo.together("2 tasks: high priority", () => Promise.all(tasks.map((task) => changes.change(task, high))))
    expect(await priorities()).toEqual([Priority.HIGH, Priority.HIGH])

    await undo.undo()
    expect(await priorities()).toEqual([Priority.NORMAL, Priority.NORMAL])
    expect(undo.state.notice).toEqual({ type: NoticeType.UNDONE, text: "Undid: 2 tasks: high priority" })
    await undo.redo()
    expect(await priorities()).toEqual([Priority.HIGH, Priority.HIGH])

    // Changed elsewhere since, one can't be undone; the other is.
    await matt.client.updateTask(tasks[1]!.id, { set: { priority: Priority.LOW } })
    await store.pull()
    await undo.undo()
    expect(await priorities()).toEqual([Priority.NORMAL, Priority.LOW])
    expect(undo.state.notice?.type).toBe(NoticeType.REFUSED)
    expect(undo.state.notice?.text).toMatch(/^Undid: 2 tasks: high priority, but not 1 of them: /)
  })
})
