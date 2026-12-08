import { FeedRecordType } from "@taxa/shared/api/changes"
import { KindName } from "@taxa/shared/kinds/kind"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { describe, expect, it, vi } from "vite-plus/test"
import { FakeStoreApi, put } from "../test-support/fake-store-api.ts"
import { MemoryReplicaStorage } from "../test-support/memory-replica-storage.ts"
import { testTelemetry } from "../test-support/test-telemetry.ts"
import type { ReplicaStorage } from "./replica-storage.ts"
import { StoreService } from "./store-service.ts"

const tap = makeTask({ number: 1, title: "Fix the tap" })
const radiators = makeTask({ number: 2, title: "Bleed the radiators" })

/** The shared storage, as one tab sees it: its saves held until let go, as a slow tab's are. */
const slowTab = (
  shared: ReplicaStorage
): { storage: ReplicaStorage; letGo: () => void; reached: () => Promise<void>; letOneGo: () => Promise<unknown> } => {
  const held: (() => Promise<unknown>)[] = []
  let gone = false
  let reach: (() => void) | undefined
  const hold = (go: () => Promise<unknown>): void => {
    if (gone) void go()
    else {
      held.push(go)
      reach?.()
    }
  }
  const storage: ReplicaStorage = {
    load: () => shared.load(),
    position: () => shared.position(),
    save: (page, from) =>
      new Promise<boolean>((resolve, reject) => hold(() => shared.save(page, from).then(resolve, reject))),
    replace: (saved, from) =>
      new Promise<boolean>((resolve, reject) => hold(() => shared.replace(saved, from).then(resolve, reject))),
    queued: () => shared.queued(),
    queue: (op) => shared.queue(op),
    requeue: (op) => shared.requeue(op),
    has: (id) => shared.has(id),
    claim: (id) => shared.claim(id),
    takeBack: (op) => shared.takeBack(op),
    answered: (id, record) => shared.answered(id, record)
  }
  return {
    storage,
    /** Resolves once a write is held: the tab has got as far as writing. */
    reached: () =>
      held.length > 0
        ? Promise.resolve()
        : new Promise((resolve) => {
            reach = resolve
          }),
    /** Lets the first held write land; resolves once it has. */
    letOneGo: () => held.shift()?.() ?? Promise.resolve(),
    letGo: () => {
      gone = true
      held.splice(0).forEach((go) => void go())
    }
  }
}

const tab = (api: FakeStoreApi, storage: ReplicaStorage): StoreService =>
  new StoreService(api, testTelemetry().logger, () => Promise.resolve(storage))

const titles = (store: StoreService): string[] =>
  [...(store.state.records?.[KindName.TASK].values() ?? [])].map(({ title }) => title).sort()

describe("two tabs sharing the device's copy", () => {
  it("never keep a cursor past a record one of them dropped late", async () => {
    const api = new FakeStoreApi()
    api.change([put(KindName.TASK, tap), put(KindName.TASK, radiators)])
    api.pages = [[put(KindName.TASK, tap), put(KindName.TASK, radiators)]]
    const shared = new MemoryReplicaStorage()
    const fast = tab(api, shared)
    await fast.pull()
    const { storage, letGo, reached } = slowTab(shared)
    const slow = tab(api, storage)
    await slow.pull()

    // The tap's deleted; the slow tab reads that, but its save is slow to land.
    api.change([{ type: FeedRecordType.GONE, kind: KindName.TASK, id: tap.id }])
    const slowPull = slow.pull()
    await reached()
    // Restored; the fast tab reads both and keeps the tap.
    api.change([put(KindName.TASK, { ...tap, version: 3 })])
    await fast.pull()
    letGo()
    await slowPull
    // Something else changes; the fast tab keeps it, moving the cursor on past the restore.
    api.change([put(KindName.TASK, { ...radiators, title: "Bleed every radiator", version: 2 })])
    await fast.pull()

    // A tab opened now starts from what's kept, and reads the feed on from its cursor.
    const next = tab(api, shared)
    await next.pull()
    expect(titles(next)).toEqual(["Bleed every radiator", "Fix the tap"])
  })

  it("never keep a cursor past a record a late snapshot left out", async () => {
    const api = new FakeStoreApi()
    api.change([put(KindName.TASK, tap)])
    api.pages = [[put(KindName.TASK, tap)]]
    const shared = new MemoryReplicaStorage()
    const fast = tab(api, shared)
    await fast.pull()

    // The slow tab copies everything (a new feed), but its copy is slow to land.
    api.feedId = "feed-2"
    const { storage, letOneGo, reached } = slowTab(shared)
    const slow = tab(api, storage)
    const slowPull = slow.pull()
    await reached()
    // Meanwhile the fast tab copies everything too, and then reads a new task.
    await fast.pull()
    api.change([put(KindName.TASK, radiators)])
    api.pages = [[put(KindName.TASK, tap), put(KindName.TASK, radiators)]]
    await fast.pull()
    // Its copy lands, and then the tab's closed before it reads on: nothing more it writes lands.
    await letOneGo()
    void slowPull
    api.change([put(KindName.TASK, { ...tap, title: "Fix the kitchen tap", version: 2 })])
    await fast.pull()

    const next = tab(api, shared)
    await next.pull()
    expect(titles(next)).toEqual(["Bleed the radiators", "Fix the kitchen tap"])
  })

  it("copy everything again if the copy's cleared while they're open", async () => {
    const api = new FakeStoreApi()
    api.change([put(KindName.TASK, tap)])
    api.pages = [[put(KindName.TASK, tap)]]
    const shared = new MemoryReplicaStorage()
    const open = tab(api, shared)
    await open.pull()

    // As the browser clears it, or signing out elsewhere does.
    shared.feedId = undefined
    api.pages = [[put(KindName.TASK, tap), put(KindName.TASK, radiators)]]
    api.change([put(KindName.TASK, radiators)])
    await open.pull()

    expect((await shared.load())?.records.map(({ id }) => id).sort()).toEqual([tap.id, radiators.id].sort())
  })

  it("copy everything once, over a copy that can't be read", async () => {
    const api = new FakeStoreApi()
    api.change([put(KindName.TASK, tap)])
    api.pages = [[put(KindName.TASK, tap)]]
    const shared = new MemoryReplicaStorage()
    await tab(api, shared).pull()

    // The records can't be read, though where the copy had got to can.
    const load = vi.spyOn(shared, "load")
    for (let times = 0; times < 3; times++) load.mockRejectedValueOnce(new Error("unreadable"))
    const before = api.calls.filter((call) => call.startsWith("snapshot")).length
    await tab(api, shared).pull()

    expect(load).toHaveBeenCalledTimes(1)
    expect(api.calls.filter((call) => call.startsWith("snapshot")).length).toBe(before + 1)
  })
})
