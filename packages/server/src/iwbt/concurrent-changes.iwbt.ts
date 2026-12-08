import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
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

  const it = test.extend<{ started: { server: InProcessServer; hold: () => Promise<HeldChanges> } }>({
    started: async ({ task: _task }, use) => {
      const { database, hold } = await cluster.database()
      const server = await InProcessServer.start({ database })
      try {
        await use({ server, hold })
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
