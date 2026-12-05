import { describe, expect } from "vite-plus/test"
import { FeedRecordType, type FeedRecord } from "@taxa/shared/api/changes"
import { KindName } from "@taxa/shared/kinds/kind"
import { ProblemType } from "@taxa/shared/api/problem"
import type { TestUser } from "../test-support/test-user.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

/** What someone's feed tells them from a point, in short: `PUT TASK Fix the tap`, `GONE COMMENT`, `SCOPE in`. */
const told = async (who: TestUser, since: number): Promise<string[]> =>
  (await who.client.changes(since)).records.map(summary)

const summary = (record: FeedRecord): string => {
  if (record.type === FeedRecordType.SCOPE) return `SCOPE ${record.member ? "in" : "out"}`
  if (record.type === FeedRecordType.GONE) return `GONE ${record.kind}`
  const { title, body } = record.value as { title?: string; body?: string }
  return `PUT ${record.kind} ${title ?? body ?? ""}`.trim()
}

const cursorOf = async (who: TestUser): Promise<number> => (await who.client.changes(0)).cursor

describe("the change feed", () => {
  const it = useInProcessServer()

  it("tells each record changed since a point once, as it is now", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    expect(await told(matt, 0)).toEqual(["SCOPE in"])
    const from = await cursorOf(matt)

    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    await matt.changeTask(tap.id, { title: "Fix the kitchen tap" })
    await matt.client.addComment(tap.id, { body: "Washer's in the drawer" })
    expect(await told(matt, from)).toEqual(["PUT TASK Fix the kitchen tap", "PUT COMMENT Washer's in the drawer"])

    const page = await matt.client.changes(from)
    expect(page.more).toBe(false)
    expect(await told(matt, page.cursor)).toEqual([])
  })

  it("tells those who can no longer see a record that it's gone, with what's under it", async ({ server }) => {
    const matt = await server.user("Matt")
    const jo = await server.user("Jo")
    const home = await matt.addDomain("Home", "H")
    await matt.addDomain("Work", "W")
    await server.shareDomain(home.id, jo)
    const tap = await matt.addTask("Fix the tap", { domain: "H", inbox: false })
    await jo.client.addComment(tap.id, { body: "I'll get a washer" })

    const beforeMove = await cursorOf(jo)
    await matt.changeTask(tap.id, { domain: "W" })
    expect(await told(jo, beforeMove)).toEqual(["GONE TASK", "GONE COMMENT"])
    expect(await told(matt, beforeMove)).toEqual(["PUT TASK Fix the tap", "PUT COMMENT I'll get a washer"])

    const shed = await matt.addTask("Clear the shed", { domain: "H", inbox: false })
    const beforeInbox = await cursorOf(jo)
    await matt.changeTask(shed.id, { inbox: true })
    expect(await told(jo, beforeInbox)).toEqual(["GONE TASK"])
  })

  it("tells everyone who had a task purged that it's gone", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    await matt.client.addComment(tap.id, { body: "Washer's in the drawer" })
    await matt.client.deleteTask(tap.id)
    const from = await cursorOf(matt)

    await matt.client.purgeTask(tap.id)
    expect(await told(matt, from)).toEqual(["GONE TASK", "GONE COMMENT"])
  })

  it("tells someone when they join a domain, and when it goes", async ({ server }) => {
    const matt = await server.user("Matt")
    const jo = await server.user("Jo")
    const choir = await matt.addDomain("Choir", "C")
    const from = await cursorOf(jo)

    await server.shareDomain(choir.id, jo)
    expect(await told(jo, from)).toEqual(["SCOPE in"])
    await matt.client.deleteDomain("C")
    expect(await told(jo, from)).toEqual(["SCOPE out"])
  })

  it("can't go on from a point it hasn't reached, or from another server's feed", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const { cursor, feedId } = await matt.client.changes(0)

    await expect(matt.client.changes(cursor + 1)).rejects.toMatchObject({
      problem: { type: ProblemType.CURSOR_TOO_OLD }
    })
    await expect(matt.client.changes(cursor, "another-feed")).rejects.toMatchObject({
      problem: { type: ProblemType.CURSOR_TOO_OLD }
    })
    expect((await matt.client.changes(cursor, feedId)).records).toEqual([])
  })

  it("starts from a snapshot of all its caller can see, kind by kind", async ({ server }) => {
    const matt = await server.user("Matt")
    const jo = await server.user("Jo")
    const home = await matt.addDomain("Home", "H")
    await server.shareDomain(home.id, jo)
    const tap = await matt.addTask("Fix the tap", { domain: "H", inbox: false })
    await matt.addTask("Call the plumber", { domain: "H", inbox: true })
    await matt.client.addComment(tap.id, { body: "Washer's in the drawer" })
    await matt.client.setDayPlan("2026-01-05", { taskIds: [tap.id] })

    const snapshot = async (who: TestUser, domain?: string): Promise<string[]> => {
      const seen: string[] = []
      let page = await who.client.snapshot(domain === undefined ? {} : { domain })
      seen.push(...page.records.map(summary))
      while (page.next) {
        page = await who.client.snapshot({ ...page.next, ...(domain !== undefined && { domain }) })
        seen.push(...page.records.map(summary))
      }
      return seen
    }
    expect(await snapshot(matt)).toEqual([
      "PUT TASK Fix the tap",
      "PUT TASK Call the plumber",
      "PUT COMMENT Washer's in the drawer",
      `PUT ${KindName.DAY_PLAN}`
    ])
    expect(await snapshot(jo)).toEqual(["PUT TASK Fix the tap", "PUT COMMENT Washer's in the drawer"])
    expect(await snapshot(matt, home.id)).toEqual([
      "PUT TASK Fix the tap",
      "PUT TASK Call the plumber",
      "PUT COMMENT Washer's in the drawer"
    ])
    expect((await matt.client.snapshot()).cursor).toBe(await cursorOf(matt))
  })

  it("is told of on the stream, which first says where the log's head is", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const hears = await matt.followChanges()
    expect(hears.hello).toMatchObject({ head: await cursorOf(matt) })
    hears.close()
  })
})
