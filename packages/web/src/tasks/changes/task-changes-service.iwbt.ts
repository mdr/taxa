import { Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import type { Task } from "@taxa/shared/tasks/task"
import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "../../../../server/src/test-support/in-process-server.ts"
import { useInProcessServer } from "../../../../server/src/test-support/use-in-process-server.ts"
import type { TestUser } from "../../../../server/src/test-support/test-user.ts"
import { QueryClient } from "@tanstack/react-query"
import { KindName } from "@taxa/shared/kinds/kind"
import type { Version } from "@taxa/shared/units"
import type { StoreService } from "../../store/store-service.ts"
import { realStore } from "../../test-support/real-store.ts"
import { ChangeOrder } from "./change-order.ts"
import { storeTaskCache, type TaskCache } from "./task-cache.ts"
import { TaskChangesService, TaskChangeType, type TaskChange } from "./task-changes-service.ts"
import { ProblemType } from "@taxa/shared/api/problem"
import { ClearableField } from "@taxa/shared/tasks/task-requests"
import { LogLevel } from "@taxa/shared/telemetry/log"
import { ANALYTICS_CODES, LOG_CODES } from "../../telemetry/codes.ts"
import { testTelemetry, type TestTelemetry } from "../../test-support/test-telemetry.ts"

const prioritise = (priority: Priority): TaskChange => ({ type: TaskChangeType.UPDATE, request: { set: { priority } } })
const rename = (title: string): TaskChange => ({ type: TaskChangeType.UPDATE, request: { set: { title } } })

interface Setup {
  matt: TestUser
  task: Task
  store: StoreService
  cache: TaskCache
  service: TaskChangesService
  telemetry: TestTelemetry
  /** The changes noted for undoing, by the version each brought its task to. */
  recorded: [Version, TaskChangeType][]
}

/** Matt with a task, and a service making his changes through a store of his own. */
const makeTaskChangesService = async (server: InProcessServer): Promise<Setup> => {
  const matt = await server.user("Matt")
  await matt.addDomain("Home", "H")
  const task = await matt.addTask("Fix the tap", { domain: "H" })
  const telemetry = testTelemetry()
  const store = await realStore(matt.client, telemetry.logger)
  const cache = storeTaskCache(store, new QueryClient())
  const recorded: [Version, TaskChangeType][] = []
  const history = {
    recordChange: (changed: Task, change: TaskChange) => void recorded.push([changed.version, change.type])
  }
  return {
    matt,
    task,
    store,
    cache,
    telemetry,
    recorded,
    service: new TaskChangesService(store, cache, telemetry.analytics, telemetry.logger, history, new ChangeOrder())
  }
}

/** What's been logged about tasks. */
const taskRecords = ({ records }: TestTelemetry): unknown[] =>
  records.filter(({ code }) => code.startsWith("task.")).map(({ level, code, fields }) => [level, code, fields])

describe("TaskChangesService", () => {
  const it = useInProcessServer()

  it("makes a change, shows the task as it then is at once, and sends it", async ({ server }) => {
    const { matt, task, store, cache, service } = await makeTaskChangesService(server)
    const changed = await service.change(task, prioritise(Priority.HIGH))
    expect(changed).toMatchObject({ priority: Priority.HIGH, version: task.version + 1 })
    expect(cache.latest(task.id)).toEqual(changed)
    expect(service.state.problems).toEqual({ [task.id]: undefined })

    await store.pull()
    expect(store.state.queue).toEqual([])
    expect(await matt.client.task(task.id)).toMatchObject({ priority: Priority.HIGH, version: task.version + 1 })
  })

  it("notes each change made for undoing, but not one that changed nothing or was refused", async ({ server }) => {
    const { task, service, recorded } = await makeTaskChangesService(server)
    await service.change(task, prioritise(Priority.HIGH))
    await service.change(task, prioritise(Priority.HIGH))
    await service.change(task, rename("x".repeat(501)))
    await service.change(task, { type: TaskChangeType.DELETE })
    expect(recorded).toEqual([
      [task.version + 1, TaskChangeType.UPDATE],
      [task.version + 2, TaskChangeType.DELETE]
    ])
  })

  it("tracks each change made, with the fields it touched, and logs those refused", async ({ server }) => {
    const { task, service, telemetry } = await makeTaskChangesService(server)
    await service.change(task, {
      type: TaskChangeType.UPDATE,
      request: { set: { priority: Priority.HIGH }, clear: [ClearableField.DUE] }
    })
    await service.change(task, { type: TaskChangeType.STATUS, request: { status: TaskStatus.DONE } })
    await service.change(task, rename("x".repeat(501)))
    expect(taskRecords(telemetry)).toEqual([
      [
        LogLevel.INFO,
        ANALYTICS_CODES.task.changed,
        { taskId: task.id, taskRef: "H-1", change: TaskChangeType.UPDATE, fields: "priority,due" }
      ],
      [
        LogLevel.INFO,
        ANALYTICS_CODES.task.changed,
        { taskId: task.id, taskRef: "H-1", change: TaskChangeType.STATUS, status: TaskStatus.DONE }
      ],
      [
        LogLevel.WARN,
        LOG_CODES.task.changeRefused,
        { taskId: task.id, change: TaskChangeType.UPDATE, problem: ProblemType.INVALID_REQUEST }
      ]
    ])
  })

  it("makes quick changes to a task one after another, each on the version the last one left", async ({ server }) => {
    const { matt, task, store, service } = await makeTaskChangesService(server)
    const [first, second] = await Promise.all([
      service.change(task, prioritise(Priority.HIGH)),
      service.change(task, rename("Fix the kitchen tap"))
    ])
    expect([first?.version, second?.version]).toEqual([task.version + 1, task.version + 2])
    await store.pull()
    expect(await matt.client.task(task.id)).toMatchObject({ priority: Priority.HIGH, title: "Fix the kitchen tap" })
  })

  it("changes a task's status, deletes it and restores it", async ({ server }) => {
    const { matt, task, store, cache, service } = await makeTaskChangesService(server)
    expect(
      await service.change(task, { type: TaskChangeType.STATUS, request: { status: TaskStatus.DONE } })
    ).toMatchObject({ status: TaskStatus.DONE })
    expect((await service.change(task, { type: TaskChangeType.DELETE }))?.deletedAt).toBeDefined()
    expect((await service.change(task, { type: TaskChangeType.RESTORE }))?.deletedAt).toBeUndefined()
    await store.pull()
    expect(await matt.client.task(task.id)).toMatchObject({ status: TaskStatus.DONE, version: task.version + 3 })
    expect(cache.latest(task.id)?.version).toBe(task.version + 3)
  })

  it("changes only what it says, keeping what someone else changed since, unseen", async ({ server }) => {
    const { matt, task, store, service } = await makeTaskChangesService(server)
    const claude = await matt.agent("Claude Code")
    await claude.client.updateTask(task.id, { set: { priority: Priority.URGENT } })

    expect(await service.change(task, rename("Fix the kitchen tap"))).toMatchObject({ title: "Fix the kitchen tap" })
    await store.pull()
    expect(await matt.client.task(task.id)).toMatchObject({ title: "Fix the kitchen tap", priority: Priority.URGENT })
    expect(store.state.records?.[KindName.TASK].get(task.id)).toMatchObject({ priority: Priority.URGENT })
  })

  it("says why the server wouldn't take a change it couldn't foresee, keeping what was written", async ({ server }) => {
    const { matt, task, store, service } = await makeTaskChangesService(server)
    await matt.client.deleteTask(task.id)
    await matt.client.purgeTask(task.id)

    await service.change(task, rename("Fix the kitchen tap"))
    await store.pull()
    expect(service.state.problems[task.id]).toBeDefined()
    expect(store.state.queue.map(({ parked }) => parked?.type)).toEqual([ProblemType.NOT_FOUND])
  })

  it("ticks a repeating task for the day it was seen at, so a late tick can't do the next one too", async ({
    server
  }) => {
    const { matt, store, service } = await makeTaskChangesService(server)
    const anki = await matt.addTask("Revise Anki cards", {
      domain: "H",
      repeat: { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }
    })
    await store.pull()
    const seen = store.state.records?.[KindName.TASK].get(anki.id) ?? anki
    // Done elsewhere first, before this page hears of it.
    await matt.client.recordOccurrence(anki.id, { outcome: OccurrenceOutcome.DONE })

    await service.change(seen, { type: TaskChangeType.STATUS, request: { status: TaskStatus.DONE } })
    await store.pull()
    expect(await matt.client.occurrences(anki.id)).toHaveLength(1)
  })

  it("ticks a repeating task for the day it was clicked on, though the copy's moved it on since", async ({
    server
  }) => {
    const { matt, store, service } = await makeTaskChangesService(server)
    const anki = await matt.addTask("Revise Anki cards", {
      domain: "H",
      repeat: { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }
    })
    await store.pull()
    const seen = store.state.records?.[KindName.TASK].get(anki.id) ?? anki
    await matt.client.recordOccurrence(anki.id, { outcome: OccurrenceOutcome.DONE })
    // The page's copy hears of it before the click is made.
    await store.pull()

    await service.change(seen, { type: TaskChangeType.STATUS, request: { status: TaskStatus.DONE } })
    await store.pull()
    expect(await matt.client.occurrences(anki.id)).toHaveLength(1)
  })

  it("says why the server refused a change, and goes on with the next", async ({ server }) => {
    const { task, service } = await makeTaskChangesService(server)
    const [refused, made] = await Promise.all([
      service.change(task, rename("x".repeat(501))),
      service.change(task, prioritise(Priority.HIGH))
    ])
    expect(refused).toBeUndefined()
    expect(made?.priority).toBe(Priority.HIGH)
    expect(service.state.problems[task.id]).toBeUndefined()
  })

  it("keeps a problem until the task's next change, or until asked to forget it", async ({ server }) => {
    const { task, service } = await makeTaskChangesService(server)
    await service.change(task, rename("x".repeat(501)))
    expect(service.state.problems[task.id]).toContain("500")

    const next = service.change(task, prioritise(Priority.HIGH))
    expect(service.state.problems[task.id]).toBeUndefined()
    await next

    await service.change(task, rename("x".repeat(501)))
    service.clearProblems()
    expect(service.state.problems).toEqual({})
  })
})
