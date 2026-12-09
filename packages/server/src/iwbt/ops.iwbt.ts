import { describe, expect } from "vite-plus/test"
import { TaxaClient } from "@taxa/shared/api/taxa-client"
import { uuidv7 } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { expectProblem } from "../test-support/problems.ts"
import type { TestCaller } from "../test-support/test-user.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

describe("the operations route, which the web app sends what it queued to", () => {
  const it = useInProcessServer()

  it("applies an operation of any kind, once however often it's sent", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const id = uuidv7(Date.now())
    const create = {
      id: uuidv7(Date.now()),
      kind: KindName.TASK,
      type: "CREATE",
      record: id,
      request: { title: "Fix the tap", domain: "H" }
    }

    const made = await matt.client.op(create)
    expect((made.record as Task).title).toBe("Fix the tap")
    const again = await matt.client.op(create)
    expect((again.record as Task).id).toBe(id)
    expect((await matt.client.tasks({ domain: "H" })).map(({ title }) => title)).toEqual(["Fix the tap"])

    const comment = await matt.client.op({
      id: uuidv7(Date.now()),
      kind: KindName.COMMENT,
      type: "CREATE",
      record: uuidv7(Date.now()),
      request: { task: id, body: "Washer's in the drawer" }
    })
    expect(comment.changed).toBe(true)
  })

  it("refuses a change queued by someone else, signed in before, keeping it from being made as whoever's signed in", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    const jo = await server.user("Jo")
    await matt.addDomain("Home", "H")
    const joId = (await jo.client.me()).user.id
    const mattId = (await matt.client.me()).user.id
    const create = (person: string): Parameters<typeof matt.client.op>[0] => ({
      id: uuidv7(Date.now()),
      kind: KindName.TASK,
      type: "CREATE",
      record: uuidv7(Date.now()),
      request: { title: "Fix the tap", domain: "H" },
      person
    })

    await expect(matt.client.op(create(joId))).rejects.toMatchObject({
      problem: { type: ProblemType.UNAUTHENTICATED }
    })
    expect(await matt.client.tasks({ domain: "H" })).toEqual([])
    expect((await matt.client.op(create(mattId))).changed).toBe(true)
  })

  it("refuses any request from a page that's someone else's, except asking who's signed in", async ({ server }) => {
    const matt = await server.user("Matt")
    const jo = await server.user("Jo")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const { user } = await jo.client.me()
    // Jo's page, left open after Matt signed in in another tab.
    const josPage = new TaxaClient({ baseUrl: server.httpUrl, apiKey: matt.secret, person: () => user.id })

    await expectProblem(
      josPage.op({
        id: uuidv7(server.clock.now()),
        kind: KindName.TASK,
        type: "STATUS",
        record: tap.id,
        request: { status: TaskStatus.DONE }
      }),
      ProblemType.UNAUTHENTICATED
    )
    await expectProblem(josPage.domains(), ProblemType.UNAUTHENTICATED)
    expect((await josPage.me()).user.name).toBe("Matt")
    expect((await matt.client.task(tap.id)).status).toBe(TaskStatus.OPEN)
  })

  it("records when the person made it, not when it arrived, never later than now", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const madeAt = "2026-01-02T09:30:00.000Z"

    const done = await matt.client.op({
      id: uuidv7(Date.now()),
      kind: KindName.TASK,
      type: "STATUS",
      record: tap.id,
      request: { status: TaskStatus.DONE },
      madeAt
    })
    expect((done.record as Task).completedAt).toBe(madeAt)

    const shed = await matt.addTask("Clear the shed", { domain: "H" })
    const future = await matt.client.op({
      id: uuidv7(Date.now()),
      kind: KindName.TASK,
      type: "STATUS",
      record: shed.id,
      request: { status: TaskStatus.DONE },
      madeAt: "2099-01-01T00:00:00.000Z"
    })
    expect((future.record as Task).completedAt).toBe(new Date(server.clock.now()).toISOString())

    // Made offline, it was created then; it changed when it arrived.
    const bins = await matt.client.op({
      id: uuidv7(Date.now()),
      kind: KindName.TASK,
      type: "CREATE",
      record: uuidv7(Date.now()),
      request: { title: "Put the bins out", domain: "H" },
      madeAt
    })
    expect((bins.record as Task).createdAt).toBe(madeAt)
    expect((bins.record as Task).updatedAt).toBe(new Date(server.clock.now()).toISOString())
  })

  it("takes a time made long ago as 60 days ago, and an agent's not at all", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const now = server.clock.now()
    const done = async (who: TestCaller, title: string): Promise<string | undefined> => {
      const task = await matt.addTask(title, { domain: "H" })
      const answer = await who.client.op({
        id: uuidv7(Date.now()),
        kind: KindName.TASK,
        type: "STATUS",
        record: task.id,
        request: { status: TaskStatus.DONE },
        madeAt: "2020-01-01T00:00:00.000Z"
      })
      return (answer.record as Task).completedAt
    }
    expect(await done(matt, "Fix the tap")).toBe(new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString())
    expect(await done(await matt.agent("Claude"), "Clear the shed")).toBe(new Date(now).toISOString())
  })

  it("undoes an operation named by its id, for one queued before its version was known", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const rename = uuidv7(Date.now())
    await matt.client.op({
      id: rename,
      kind: KindName.TASK,
      type: "UPDATE",
      record: tap.id,
      request: { set: { title: "Fix the kitchen tap" } }
    })

    const undone = await matt.client.op({
      id: uuidv7(Date.now()),
      kind: KindName.TASK,
      type: "UNDO",
      record: tap.id,
      request: { op: rename }
    })
    expect((undone.record as Task).title).toBe("Fix the tap")
  })

  it("says what it replaced that someone else set since the sender last looked", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const agent = await matt.agent("Claude")
    await agent.changeTask(tap.id, { title: "Fix the kitchen tap" })

    const answer = await matt.client.op({
      id: uuidv7(Date.now()),
      kind: KindName.TASK,
      type: "UPDATE",
      record: tap.id,
      request: { set: { title: "Fix the bathroom tap" } },
      seen: tap.version
    })
    expect((answer.record as Task).title).toBe("Fix the bathroom tap")
    expect(answer.replaced.map(({ field }) => field)).toEqual(["title"])
  })

  it("merges notes set whole with what someone else changed since, by block, saying only of overlaps", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H", notes: "Washer size 15mm\n\nRing the plumber" })
    const agent = await matt.agent("Claude")
    await agent.changeTask(tap.id, { notes: "Washer size 15mm\n\nRing the plumber on Monday" })
    const setNotes = (notes: string, seen: number): ReturnType<typeof matt.client.op> =>
      matt.client.op({
        id: uuidv7(Date.now()),
        kind: KindName.TASK,
        type: "UPDATE",
        record: tap.id,
        request: { set: { notes } },
        seen
      })

    const merged = await setNotes("Washer size 22mm\n\nRing the plumber", tap.version)
    expect((merged.record as Task).notes).toBe("Washer size 22mm\n\nRing the plumber on Monday")
    expect(merged.replaced).toEqual([])

    const before = (merged.record as Task).version
    await agent.changeTask(tap.id, { notes: "Washer size 18mm\n\nRing the plumber on Monday" })
    const overlapped = await setNotes("Washer size 25mm\n\nRing the plumber on Monday", before)
    expect((overlapped.record as Task).notes).toBe("Washer size 25mm\n\nRing the plumber on Monday")
    expect(overlapped.replaced.map(({ field }) => field)).toEqual(["notes"])
  })

  it("doesn't merge text with the sender's own changes since, made on what it had seen", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H", notes: "Washer size 15mm" })
    const setNotes = (notes: string): ReturnType<typeof matt.client.op> =>
      matt.client.op({
        id: uuidv7(Date.now()),
        kind: KindName.TASK,
        type: "UPDATE",
        record: tap.id,
        request: { set: { notes } },
        seen: tap.version
      })
    await setNotes("Washer size 22mm")
    expect(((await setNotes("Washer size 15mm")).record as Task).notes).toBe("Washer size 15mm")
  })

  it("merges text from what the sender started with, keeping changes since from their other devices", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H", notes: "Washer size 15mm\n\nRing the plumber" })
    // From Matt's phone, while the laptop was offline.
    await matt.changeTask(tap.id, { notes: "Washer size 15mm\n\nRing the plumber on Monday" })
    const setNotes = (notes: string, base: string): ReturnType<typeof matt.client.op> =>
      matt.client.op({
        id: uuidv7(Date.now()),
        kind: KindName.TASK,
        type: "UPDATE",
        record: tap.id,
        request: { set: { notes } },
        seen: tap.version,
        base: { notes: base }
      })

    // The laptop's two queued edits, the second made on the first.
    const first = await setNotes("Washer size 22mm\n\nRing the plumber", "Washer size 15mm\n\nRing the plumber")
    expect((first.record as Task).notes).toBe("Washer size 22mm\n\nRing the plumber on Monday")
    const second = await setNotes(
      "Washer size 22mm\n\nRing the plumber\n\nBudget £300",
      "Washer size 22mm\n\nRing the plumber"
    )
    expect((second.record as Task).notes).toBe("Washer size 22mm\n\nRing the plumber on Monday\n\nBudget £300")
    expect(second.replaced).toEqual([])
  })

  it("undoes an operation only on the record it changed", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const [tap, shed] = [
      await matt.addTask("Fix the tap", { domain: "H" }),
      await matt.addTask("Clear the shed", { domain: "H" })
    ]
    const rename = uuidv7(Date.now())
    const op = (
      record: string,
      type: string,
      request: unknown,
      id = uuidv7(Date.now())
    ): ReturnType<typeof matt.client.op> => matt.client.op({ id, kind: KindName.TASK, type, record, request })
    await op(tap.id, "UPDATE", { set: { title: "Fix the kitchen tap" } }, rename)
    await op(shed.id, "UPDATE", { set: { title: "Clear the garden shed" } })

    await expect(op(shed.id, "UNDO", { op: rename })).rejects.toMatchObject({
      problem: { type: ProblemType.NOT_FOUND }
    })
    expect((await matt.client.task(shed.id)).title).toBe("Clear the garden shed")
    expect(((await op(tap.id, "UNDO", { op: rename })).record as Task).title).toBe("Fix the tap")
  })

  it("adds to notes as asked, without merging what's added again, and merges a stale set by what it set", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H", notes: "A" })
    const agent = await matt.agent("Claude")
    await agent.changeTask(tap.id, { notes: "A\n\nX" })
    const op = (request: unknown, extra: object = {}): ReturnType<typeof matt.client.op> =>
      matt.client.op({ id: uuidv7(Date.now()), kind: KindName.TASK, type: "UPDATE", record: tap.id, request, ...extra })

    const appended = await op({ appendNotes: "Y" }, { seen: tap.version, base: { notes: "A" } })
    expect((appended.record as Task).notes).toBe("A\n\nX\n\nY")

    // Someone took Y out; a set made before that, adding Z, doesn't bring it back.
    const before = (appended.record as Task).version
    await agent.changeTask(tap.id, { notes: "A\n\nX" })
    const set = await op({ set: { notes: "A\n\nX\n\nY\n\nZ" } }, { seen: before })
    expect((set.record as Task).notes).toBe("A\n\nX\n\nZ")
  })

  it("refuses what its kind's rules refuse", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    await expect(
      matt.client.op({
        id: uuidv7(Date.now()),
        kind: KindName.TASK,
        type: "FLY",
        record: tap.id,
        request: {}
      })
    ).rejects.toMatchObject({ problem: { type: ProblemType.INVALID_REQUEST } })
  })
})
