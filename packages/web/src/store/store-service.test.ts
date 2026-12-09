import { FeedRecordType } from "@taxa/shared/api/changes"
import type { Comment } from "@taxa/shared/comments/comment"
import { formatCommentRef } from "@taxa/shared/comments/comment-ref"
import { commentId, domainId, userId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { makeTask } from "@taxa/shared/test-support/make-task"
import type { Task } from "@taxa/shared/tasks/task"
import { describe, expect, it } from "vite-plus/test"
import { FakeStoreApi, put } from "../test-support/fake-store-api.ts"
import { MemoryReplicaStorage } from "../test-support/memory-replica-storage.ts"
import { testTelemetry } from "../test-support/test-telemetry.ts"
import { StoreService } from "./store-service.ts"

const tap = makeTask({ number: 1, title: "Fix the tap" })
const radiators = makeTask({ number: 2, title: "Bleed the radiators" })
const WORK = domainId("0190a1b2-0000-7000-8000-00000000000a")
const report = makeTask({ number: 3, title: "Write the report", domainId: WORK })

const comment = (on: Task, body: string): Comment => ({
  id: commentId(`0190a1b2-0000-7000-8000-1000000000${on.number}0`),
  ref: formatCommentRef(on.ref, 1),
  taskId: on.id,
  author: { user: { id: userId("0190a000-0000-7000-8000-000000000001"), name: "Matt" } },
  body,
  createdAt: "2026-01-05T09:00:00.000Z",
  version: 1
})

const started = async (api: FakeStoreApi, storage = new MemoryReplicaStorage()): Promise<StoreService> => {
  const store = new StoreService(api, testTelemetry().logger, () => Promise.resolve(storage))
  await store.pull()
  return store
}

/** The titles of the tasks in the copy. */
const titles = (store: StoreService): string[] =>
  [...(store.state.records?.[KindName.TASK].values() ?? [])].map(({ title }) => title)

describe("the store", () => {
  it("copies everything, page by page, then reads the feed on from the first page's cursor", async () => {
    const api = new FakeStoreApi()
    api.change([put(KindName.TASK, tap)])
    api.pages = [[put(KindName.TASK, tap)], [put(KindName.TASK, radiators)]]

    const store = await started(api)

    expect(titles(store)).toEqual(["Fix the tap", "Bleed the radiators"])
    expect(api.calls).toEqual(["snapshot", "snapshot after 1", "changes 1"])
  })

  it("keeps up from the feed: a newer version replaces, an older doesn't, and gone drops a task with its comments", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap), put(KindName.COMMENT, comment(tap, "Washer's in the drawer"))]]
    const store = await started(api)

    api.change([put(KindName.TASK, { ...tap, title: "Fix the kitchen tap", version: 2 })])
    api.change([put(KindName.TASK, { ...tap, title: "An old answer", version: 1 })])
    await store.pull()
    expect(titles(store)).toEqual(["Fix the kitchen tap"])

    api.change([{ type: FeedRecordType.GONE, kind: KindName.TASK, id: tap.id }])
    await store.pull()
    expect(titles(store)).toEqual([])
    expect(store.state.records?.[KindName.COMMENT].size).toBe(0)
  })

  it("copies a domain its person joins, and drops what they saw through one they leave", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.domains.set(WORK, [put(KindName.TASK, report)])
    const store = await started(api)

    api.change([{ type: FeedRecordType.SCOPE, domainId: WORK, member: true }])
    await store.pull()
    expect(titles(store)).toEqual(["Fix the tap", "Write the report"])

    api.change([{ type: FeedRecordType.SCOPE, domainId: WORK, member: false }])
    await store.pull()
    expect(titles(store)).toEqual(["Fix the tap"])
  })

  it("copies everything again when the feed can't go on from where it was", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const store = await started(api)

    // A backup restored: another feed, holding something else.
    api.feedId = "feed-2"
    api.pages = [[put(KindName.TASK, radiators)]]
    await store.pull()

    expect(titles(store)).toEqual(["Bleed the radiators"])
  })

  it("pulls one at a time, and once more if asked while pulling", async () => {
    const api = new FakeStoreApi()
    const store = await started(api)
    api.calls.length = 0

    await Promise.all([store.pull(), store.pull(), store.pull()])

    expect(api.calls).toEqual(["changes 0", "changes 0"])
  })

  it("shows an answer at once, but never over a newer version", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, { ...tap, version: 3 })]]
    const store = await started(api)

    store.put(KindName.TASK, tap.id, { ...tap, title: "Older", version: 2 })
    store.put(KindName.TASK, radiators.id, radiators)

    expect(titles(store)).toEqual(["Fix the tap", "Bleed the radiators"])
  })

  describe("kept on the device", () => {
    it("keeps each page with the cursor it brings the copy to, and drops what's gone", async () => {
      const api = new FakeStoreApi()
      api.pages = [[put(KindName.TASK, tap), put(KindName.TASK, radiators)]]
      const storage = new MemoryReplicaStorage()
      const store = await started(api, storage)

      api.change([{ type: FeedRecordType.GONE, kind: KindName.TASK, id: radiators.id }])
      await store.pull()

      expect(storage.records.map(({ id }) => id)).toEqual([tap.id])
      expect(storage).toMatchObject({ feedId: "feed-1", cursor: 1 })
    })

    it("starts from what was kept, then reads on from where it got to", async () => {
      const api = new FakeStoreApi()
      api.change([put(KindName.TASK, tap)])
      api.change([put(KindName.TASK, radiators)])
      const kept = new MemoryReplicaStorage({
        records: [{ kind: KindName.TASK, id: tap.id, value: tap }],
        feedId: "feed-1",
        cursor: 1
      })

      const store = await started(api, kept)

      expect(api.calls).toEqual(["changes 1"])
      expect(titles(store)).toEqual(["Fix the tap", "Bleed the radiators"])
    })

    it("shows what was kept with no server to reach", async () => {
      const api = new FakeStoreApi()
      api.offline = true
      const kept = new MemoryReplicaStorage({
        records: [{ kind: KindName.TASK, id: tap.id, value: tap }],
        feedId: "feed-1",
        cursor: 1
      })

      expect(titles(await started(api, kept))).toEqual(["Fix the tap"])
    })

    it("keeps what's left and joined again on one page", async () => {
      const api = new FakeStoreApi()
      api.pages = [[put(KindName.TASK, tap), put(KindName.TASK, report)]]
      api.domains.set(WORK, [put(KindName.TASK, report)])
      const storage = new MemoryReplicaStorage()
      const store = await started(api, storage)

      api.change([
        { type: FeedRecordType.SCOPE, domainId: WORK, member: false },
        { type: FeedRecordType.SCOPE, domainId: WORK, member: true }
      ])
      await store.pull()

      expect(titles(store)).toEqual(["Fix the tap", "Write the report"])
      expect(storage.records.map(({ id }) => id).sort()).toEqual([tap.id, report.id].sort())
      expect(storage.cursor).toBe(api.head)
    })

    it("once a page can't be kept, keeps no later cursor, and copies everything again next time", async () => {
      const api = new FakeStoreApi()
      api.pages = [[put(KindName.TASK, tap)]]
      const storage = new MemoryReplicaStorage()
      const store = await started(api, storage)

      storage.broken = true
      api.change([put(KindName.TASK, radiators)])
      await store.pull()
      storage.broken = false
      api.change([put(KindName.TASK, report)])
      api.calls.length = 0
      await store.pull()

      expect(api.calls[0]).toBe("snapshot")
      expect(storage.cursor).toBe(api.head)
      expect(storage.records.map(({ id }) => id)).toContain(tap.id)
    })

    it("reads on past records it can't read, keeping them on the device for a build that can", async () => {
      const api = new FakeStoreApi()
      api.pages = [[put(KindName.TASK, tap)]]
      const storage = new MemoryReplicaStorage()
      const store = await started(api, storage)

      api.change([
        { type: FeedRecordType.PUT, kind: "HABIT", id: "h-1", value: { name: "Stretch" } },
        { type: FeedRecordType.PUT, kind: KindName.TASK, id: "t-x", value: { title: 7 } },
        put(KindName.TASK, radiators)
      ])
      await store.pull()

      expect(titles(store)).toEqual(["Fix the tap", "Bleed the radiators"])
      expect(storage.records.map(({ id }) => id).sort()).toEqual([tap.id, radiators.id, "h-1", "t-x"].sort())
    })

    it("stops showing a record once it's changed in a way it can't read", async () => {
      const api = new FakeStoreApi()
      api.pages = [[put(KindName.TASK, tap), put(KindName.TASK, radiators)]]
      const storage = new MemoryReplicaStorage()
      const store = await started(api, storage)

      api.change([{ type: FeedRecordType.PUT, kind: KindName.TASK, id: tap.id, value: { ...tap, title: 7 } }])
      await store.pull()

      expect(titles(store)).toEqual(["Bleed the radiators"])
      expect(storage.records.find(({ id }) => id === tap.id)?.value).toMatchObject({ title: 7 })
    })

    it("still works from the server when the device's database fails", async () => {
      const api = new FakeStoreApi()
      api.pages = [[put(KindName.TASK, tap)]]
      const broken = new MemoryReplicaStorage()
      broken.broken = true

      expect(titles(await started(api, broken))).toEqual(["Fix the tap"])
    })
  })
})
