import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
import { ChecklistChangeType } from "@taxa/shared/tasks/checklist"
import type { TaskId } from "@taxa/shared/ids"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { InProcessServer } from "../test-support/in-process-server.ts"
import { PostgresCluster, type HeldChanges } from "../test-support/postgres-cluster.ts"
import { expectProblem } from "../test-support/problems.ts"

const MINUTE = 60_000

describe("changes made at the same moment", () => {
  let cluster: PostgresCluster
  beforeAll(async () => {
    cluster = await PostgresCluster.start()
  }, MINUTE)
  afterAll(() => cluster.stop())

  const it = test.extend<{
    started: {
      server: InProcessServer
      hold: () => Promise<HeldChanges>
      pauseDeleting: (id: TaskId) => Promise<HeldChanges>
    }
  }>({
    started: async ({ task: _task }, use) => {
      const { database, hold, pauseDeleting } = await cluster.database()
      const server = await InProcessServer.start({ database })
      try {
        await use({ server, hold, pauseDeleting })
      } finally {
        await server.close()
      }
    }
  })

  it("can't make a loop of follow-ons between them", async ({ started: { server, hold } }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const disks = await matt.addTask("Buy disks", { domain: "H" })
    const copy = await matt.addTask("Copy the photos", { domain: "H", followsOn: disks.ref })
    const sort = await matt.addTask("Sort the photos", { domain: "H" })
    const print = await matt.addTask("Print the photos", { domain: "H", followsOn: sort.ref })

    const held = await hold()
    const first = matt.client.updateTask(sort.id, { set: { followsOn: copy.ref } })
    await expect.poll(() => held.waiting()).toBe(1)
    const second = expectProblem(
      matt.client.updateTask(disks.id, { set: { followsOn: print.ref } }),
      ProblemType.INVALID_REQUEST
    )
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    expect((await first).followsOnId).toBe(copy.id)
    await second
    expect((await matt.client.task(disks.id)).followsOnId).toBeUndefined()
  })

  it("won't take back a task made from a checklist item as someone changes it", async ({
    started: { server, hold }
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const claude = await matt.agent("Claude Code")
    const giving = await matt.addTask("Move charitable giving", { domain: "H", checklist: ["Oxfam"] })
    const made = await matt.client.changeChecklist(giving.ref, {
      type: ChecklistChangeType.MAKE_TASK,
      item: giving.checklist[0]!.id
    })

    const held = await hold()
    const changed = claude.client.updateTask("H-2", { set: { title: "Move Oxfam to my name" } })
    await expect.poll(() => held.waiting()).toBe(1)
    const undone = expectProblem(matt.client.undoTask(giving.ref, made.version), ProblemType.VERSION_CONFLICT)
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    await Promise.all([changed, undone])
    const oxfam = await matt.client.task("H-2")
    expect([oxfam.title, oxfam.deletedAt]).toEqual(["Move Oxfam to my name", undefined])
  })

  it("add two comments to a task, each numbered, and none to a task deleted for good", async ({
    started: { server, hold }
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const claude = await matt.agent("Claude Code")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })

    let held = await hold()
    const mine = matt.client.addComment(tap.id, { body: "Rang the plumber" })
    await expect.poll(() => held.waiting()).toBe(1)
    const its = claude.client.addComment(tap.id, { body: "Washer size 22mm" })
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()
    expect((await Promise.all([mine, its])).map(({ ref }) => ref)).toEqual(["H-1/1", "H-1/2"])

    await matt.client.deleteTask(tap.id)
    held = await hold()
    const purged = matt.client.purgeTask(tap.id)
    await expect.poll(() => held.waiting()).toBe(1)
    const late = expectProblem(claude.client.addComment(tap.id, { body: "Fitted it" }), ProblemType.NOT_FOUND)
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()
    await Promise.all([purged, late])
    expect(await server.storedComments(tap.id)).toHaveLength(2)
  })

  it("leave a task restored as the bin's emptied out of it", async ({ started: { server, hold } }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    await matt.client.deleteTask(tap.id)

    const held = await hold()
    const restored = matt.client.restoreTask(tap.id)
    await expect.poll(() => held.waiting()).toBe(1)
    const emptied = matt.client.emptyBin()
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    expect((await restored).deletedAt).toBeUndefined()
    expect(await emptied).toBe(0)
    const kept = await matt.client.task(tap.id)
    expect([kept.title, kept.deletedAt]).toEqual(["Fix the tap", undefined])
  })

  it("both happen when a task's deleted as a session finishes it, each locking what the other wants", async ({
    started: { server, pauseDeleting }
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [{ taskId: tap.id, minutes: 15 }],
      start: tap.id
    })

    // The deletion holds the task, and waits before going on to stop it in the session.
    const paused = await pauseDeleting(tap.id)
    const deleted = matt.client.deleteTask(tap.id)
    await expect.poll(() => paused.waiting()).toBe(1)
    const ended = matt.client.updateSession(session.id, { end: true })
    await expect.poll(() => paused.waiting()).toBe(2)
    await paused.release()

    await Promise.all([deleted, ended])
    expect((await matt.client.task(tap.id)).deletedAt).toBeDefined()
  })

  it("won't start a task in a session as it's deleted", async ({ started: { server, hold } }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [{ taskId: tap.id, minutes: 15 }]
    })

    const held = await hold()
    const deleted = matt.client.deleteTask(tap.id)
    await expect.poll(() => held.waiting()).toBe(1)
    const started = expectProblem(matt.client.updateSession(session.id, { start: tap.id }), ProblemType.NOT_FOUND)
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    await Promise.all([deleted, started])
    expect((await matt.client.session(session.id)).current).toBeUndefined()
  })

  it("rename tags one after the other, as if made in turn", async ({ started: { server, hold } }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H", tags: ["red"] })
    const shed = await matt.addTask("Clear the shed", { domain: "H", tags: ["blue"] })

    const held = await hold()
    const first = matt.client.renameTag({ from: "red", to: "blue" })
    await expect.poll(() => held.waiting()).toBe(1)
    const second = matt.client.renameTag({ from: "blue", to: "red" })
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    await Promise.all([first, second])
    const tags = await Promise.all([tap, shed].map(async ({ id }) => (await matt.client.task(id)).tags))
    expect(tags).toEqual([["red"], ["red"]])
  })

  it("won't delete a domain as a task's filed in it", async ({ started: { server, hold } }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    await matt.addDomain("Work", "W")

    const held = await hold()
    const filed = matt.addTask("Plan the quarter", { domain: "W" })
    await expect.poll(() => held.waiting()).toBe(1)
    const deleted = expectProblem(matt.client.deleteDomain("W"), ProblemType.INVALID_REQUEST)
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    await Promise.all([filed, deleted])
    expect((await matt.client.domains()).map(({ prefix }) => prefix)).toEqual(["H", "W"])
  })

  it("make a domain once when the same request's sent twice at once", async ({ started: { server, hold } }) => {
    const matt = await server.user("Matt")

    const held = await hold()
    const first = matt.client.createDomain({ name: "Home", prefix: "H" }, "home-once")
    await expect.poll(() => held.waiting()).toBe(1)
    const again = matt.client.createDomain({ name: "Home", prefix: "H" }, "home-once")
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    const [made, retried] = await Promise.all([first, again])
    expect(retried).toEqual(made)
  })

  it("leave a task done that's finished as a session stops working on it", async ({ started: { server, hold } }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const claude = await matt.agent("Claude Code")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [{ taskId: tap.id, minutes: 15 }],
      start: tap.id
    })

    const held = await hold()
    const finished = claude.client.changeStatus(tap.id, { status: TaskStatus.DONE })
    await expect.poll(() => held.waiting()).toBe(1)
    const stopped = matt.client.updateSession(session.id, { end: true })
    await expect.poll(() => held.waiting()).toBe(2)
    await held.release()

    await Promise.all([finished, stopped])
    expect((await matt.client.task(tap.id)).status).toBe(TaskStatus.DONE)
  })
})
