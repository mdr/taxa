import type { OpAnswerBody, OpBody } from "@taxa/shared/api/ops"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { domainPrefix, type Domain } from "@taxa/shared/domains/domain"
import { timeZone } from "@taxa/shared/dates/plain-date"
import { domainId, taskId, userId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { OccurrenceOutcome, RepeatFrom, repeatOf, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { describe, expect, it, vi } from "vite-plus/test"
import { FakeStoreApi, put } from "../../test-support/fake-store-api.ts"
import { MemoryReplicaStorage } from "../../test-support/memory-replica-storage.ts"
import { testTelemetry } from "../../test-support/test-telemetry.ts"
import type { Person } from "../kinds/client-kind.ts"
import { StoreService } from "../store-service.ts"
import { writtenText } from "./queued-op-text.ts"
import { NO_STORAGE, type ReplicaStorage } from "../replica-storage.ts"

const MATT: Person = {
  actor: { user: { id: userId("0190a000-0000-7000-8000-000000000001"), name: "Matt" } },
  timeZone: timeZone("Europe/London")
}
const HOME: Domain = {
  id: domainId("0190a1b2-0000-7000-8000-000000000000"),
  name: "Home",
  prefix: domainPrefix("H"),
  createdAt: "2026-01-01T00:00:00.000Z",
  version: 1
}
const tap = makeTask({ number: 1, title: "Fix the tap" })

/** Retries wait to be run by hand. */
const heldTimers = { set: (): unknown => undefined, clear: (): void => undefined }

const started = async (
  api: FakeStoreApi,
  storage: ReplicaStorage = new MemoryReplicaStorage()
): Promise<StoreService> => {
  const store = new StoreService(
    api,
    testTelemetry().logger,
    () => Promise.resolve(storage),
    undefined,
    "test",
    heldTimers
  )
  store.know(MATT, [HOME])
  await store.pull()
  return store
}

const shown = (store: StoreService, id = tap.id): Task | undefined => store.state.records?.[KindName.TASK].get(id)

/** A server that takes every change to a task, answering with what it asked, a version on. */
const takesTitles =
  (from: Task) =>
  (body: OpBody): Promise<OpAnswerBody> => {
    const { set } = body.request as { set: { title: string } }
    return Promise.resolve({
      record: { ...from, title: set.title, version: from.version + 1 },
      changed: true,
      changes: {},
      replaced: []
    })
  }

const refusing = (status: number, type: ProblemType) => (): Promise<OpAnswerBody> =>
  Promise.reject(new TaxaApiError(status, { type, message: `refused: ${type}` }))

describe("changes made on the device", () => {
  it("show at once, are sent, and leave the queue when the server's answer is in the copy", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.respond = takesTitles(tap)
    const store = await started(api)

    const made = await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    expect(made.value.title).toBe("Fix the kitchen tap")
    expect(shown(store)?.title).toBe("Fix the kitchen tap")

    await store.pull()
    expect(api.sent.map(({ type, seen }) => `${type} seen ${seen}`)).toEqual(["UPDATE seen 1"])
    expect(store.state.queue).toEqual([])
    expect(shown(store)?.version).toBe(2)
  })

  it("made offline, are kept on the device, survive a reload, and go in order once it's back", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const storage = new MemoryReplicaStorage()
    const first = await started(api, storage)
    api.offline = true

    await first.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await first.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })
    await first.pull()
    expect(storage.outbox.size).toBe(2)

    const again = await started(api, storage)
    expect(shown(again)?.title).toBe("Fix the kitchen tap")
    expect(shown(again)?.status).toBe(TaskStatus.DONE)

    api.offline = false
    await again.pull()
    expect(api.sent.map(({ type }) => type)).toEqual(["UPDATE", "STATUS"])
    expect(storage.outbox.size).toBe(0)
    expect(again.state.notice).toBe("2 changes sent")
  })

  it("make a task the server hasn't heard of, named by the id chosen here, in the only domain", async () => {
    const api = new FakeStoreApi()
    api.offline = true
    const store = await started(api)
    const id = taskId("0190a1b2-0000-7000-8000-0000000000aa")

    await store.change(KindName.TASK, "CREATE", id, { title: "Bleed the radiators", checklist: ["Key"] })
    const made = shown(store, id)
    expect(made?.ref).toBe("H-…")
    expect(made?.title).toBe("Bleed the radiators")
    const { request } = store.state.queue[0]!
    expect(request).toMatchObject({ id, domain: HOME.id, checklistIds: [made?.checklist[0]?.id] })
  })

  it("refused as the server would, reject at once with its problem, and aren't queued", async () => {
    const api = new FakeStoreApi()
    const store = await started(api)

    await expect(store.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })).rejects.toMatchObject({
      problem: { type: ProblemType.NOT_FOUND }
    })
    expect(store.state.queue).toEqual([])
  })

  it("refused by the server are parked with its reason, shown no more, and so is what relied on them", async () => {
    const api = new FakeStoreApi()
    api.offline = true
    const store = await started(api)
    const id = taskId("0190a1b2-0000-7000-8000-0000000000aa")
    await store.change(KindName.TASK, "CREATE", id, { title: "Bleed the radiators" })
    await store.change(KindName.TASK, "STATUS", id, { status: TaskStatus.DONE })

    api.offline = false
    api.respond = refusing(400, ProblemType.INVALID_REQUEST)
    await store.pull()
    expect(store.state.queue.map(({ parked }) => parked?.message)).toEqual([
      "refused: INVALID_REQUEST",
      "refused: INVALID_REQUEST"
    ])
    expect(shown(store, id)).toBeUndefined()

    store.discard(store.state.queue[0]!.id)
    expect(store.state.queue).toEqual([])
  })

  it("the world's moved on from are dropped, saying why", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.offline = true
    const store = await started(api)
    await store.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })

    api.offline = false
    api.respond = refusing(409, ProblemType.VERSION_CONFLICT)
    await store.pull()
    expect(store.state.queue).toEqual([])
    expect(store.state.notice).toBe("refused: VERSION_CONFLICT")
    expect(shown(store)?.status).toBe(TaskStatus.OPEN)
  })

  it("the world's moved on from are parked to copy if something's written in them, not dropped", async () => {
    const bins = makeTask({
      number: 2,
      title: "Put the bins out",
      scheduled: "2026-01-05",
      repeat: repeatOf({ every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }, "2026-01-05")
    })
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, bins)]]
    api.respond = refusing(409, ProblemType.VERSION_CONFLICT)
    const store = await started(api)
    const tick = { outcome: OccurrenceOutcome.DONE, date: "2026-01-05" }

    await store.change(KindName.TASK, "OCCURRENCE", bins.id, tick)
    await store.pull()
    expect(store.state.queue).toEqual([])

    await store.change(KindName.TASK, "OCCURRENCE", bins.id, { ...tick, comment: "Called Jane: Friday" })
    await store.pull()
    expect(store.state.queue.map((op) => [op.parked?.type, writtenText(op)])).toEqual([
      [ProblemType.VERSION_CONFLICT, "Called Jane: Friday"]
    ])
  })

  it("stop being sent once signed out, keeping everything till they sign in", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const store = await started(api)
    api.respond = refusing(401, ProblemType.UNAUTHENTICATED)
    await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await store.pull()
    expect(store.state.stopped).toBe("SIGNED_OUT")
    expect(store.state.queue).toHaveLength(1)

    api.respond = takesTitles(tap)
    store.resume()
    await store.pull()
    expect(store.state.queue).toEqual([])
  })

  it("can be taken back before they're sent, if nothing after them changes the same record", async () => {
    const bins = makeTask({ number: 2, title: "Put the bins out" })
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap), put(KindName.TASK, bins)]]
    api.offline = true
    const store = await started(api)
    // Tried first, and held up: those after it aren't tried.
    await store.change(KindName.TASK, "UPDATE", bins.id, { set: { title: "Put the bins out tonight" } })
    const rename = await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    const done = await store.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })

    expect(await store.cancel(rename.id)).toBeUndefined()
    expect((await store.cancel(done.id))?.type).toBe("STATUS")
    expect((await store.cancel(rename.id))?.type).toBe("UPDATE")
    expect(shown(store)).toEqual(tap)
  })

  it("can't be taken back once sending's been tried, even if the network failed: the server may have it", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const store = await started(api)
    api.offline = true
    const rename = await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    const done = await store.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })
    await store.pull()

    // The one tried is sent again, under the same id, when the server can be reached.
    expect((await store.cancel(done.id))?.type).toBe("STATUS")
    expect(await store.cancel(rename.id)).toBeUndefined()
    api.offline = false
    api.respond = takesTitles(tap)
    store.resume()
    await store.pull()
    expect(api.sent.map(({ id }) => id)).toEqual([rename.id])
  })

  it("aren't sent if they can't be marked as being sent, or they could be taken back after the server's kept them", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const storage = new MemoryReplicaStorage()
    const store = await started(api, storage)
    storage.claim = () => Promise.reject(new Error("broken"))
    const rename = await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await store.pull()

    expect(api.sent).toEqual([])
    expect(store.state.queue.map(({ id }) => id)).toEqual([rename.id])
  })

  it("from two tabs at once are both kept, neither overwriting the other's", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.offline = true
    const storage = new MemoryReplicaStorage()
    const [first, second] = [await started(api, storage), await started(api, storage)]
    await first.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await second.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })
    expect([...storage.outbox.values()].map(({ type }) => type).sort()).toEqual(["STATUS", "UPDATE"])
  })

  it("tell everyone waiting for the server's answer", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.offline = true
    const store = await started(api)
    const made = await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    const answers = [store.answer(made.id), store.answer(made.id)]
    api.offline = false
    api.respond = takesTitles(tap)
    await store.pull()
    expect((await Promise.all(answers)).map(({ changed }) => changed)).toEqual([true, true])
  })

  it("discarded take with them only what relied on something the discarded one would have made", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.respond = refusing(404, ProblemType.NOT_FOUND)
    const store = await started(api)
    const rename = await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await store.change(KindName.TASK, "UPDATE", tap.id, { appendNotes: "Washer's in the drawer" })
    await store.pull()
    expect(store.state.queue.map(({ parked }) => parked !== undefined)).toEqual([true, true])
    store.discard(rename.id)
    expect(store.state.queue.map(({ request }) => Object.keys(request as object))).toEqual([["appendNotes"]])
  })

  it("say they've been sent only after a spell away", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.offline = true
    const store = await started(api)
    await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await store.pull()
    api.offline = false
    api.respond = takesTitles(tap)
    await store.pull()
    expect(store.state.notice).toBe("1 change sent")
    store.dismissNotice()
    await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the bathroom tap" } })
    await store.pull()
    expect(store.state.notice).toBeUndefined()
  })

  it("with nothing written in them, for something gone, are dropped, saying so", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.respond = refusing(404, ProblemType.NOT_FOUND)
    const store = await started(api)
    await store.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })
    await store.pull()
    expect(store.state.queue).toEqual([])
    expect(store.state.notice).toBe(
      "A change to H-1 Fix the tap wasn't sent: it's been deleted for good, or you can no longer see it."
    )
  })

  it("queued in another tab are taken in, and sent; taken back there, aren't sent from here", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.offline = true
    const storage = new MemoryReplicaStorage()
    const [here, there] = [await started(api, storage), await started(api, storage)]
    const rename = await there.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    const done = await there.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })
    // Here tries the first, and can't reach the server.
    await here.pull()
    expect(here.state.queue.map(({ id }) => id)).toEqual([rename.id, done.id])

    expect(await there.cancel(done.id)).toBeDefined()
    await Promise.resolve()
    api.offline = false
    api.respond = takesTitles(tap)
    here.resume()
    await here.pull()
    expect(api.sent.map(({ id }) => id)).toEqual([rename.id])
    expect(here.state.queue).toEqual([])
  })

  it("that can't be kept on the device aren't made", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const storage = new MemoryReplicaStorage()
    const store = await started(api, storage)
    storage.broken = true
    await expect(
      store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    ).rejects.toThrow("broken")
    expect(store.state.queue).toEqual([])
    expect(shown(store)?.title).toBe("Fix the tap")
  })

  it("tried again after being parked take with them those parked for relying on them", async () => {
    const api = new FakeStoreApi()
    api.respond = refusing(400, ProblemType.INVALID_REQUEST)
    const store = await started(api)
    const made = await store.change(KindName.TASK, "CREATE", "0190a1b2-0000-7000-8000-0000000000bb", {
      title: "Put the bins out"
    })
    await store.change(KindName.TASK, "STATUS", made.value.id, { status: TaskStatus.DONE })
    await store.pull()
    expect(store.state.queue.map(({ parked }) => parked !== undefined)).toEqual([true, true])

    api.respond = refusing(503, ProblemType.INVALID_REQUEST)
    store.retry(made.id)
    expect(store.state.queue.map(({ parked }) => parked !== undefined)).toEqual([false, false])
  })

  it("stopped by being signed out say so till one gets through", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.respond = refusing(401, ProblemType.UNAUTHENTICATED)
    const store = await started(api)
    await store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await store.pull()
    store.resume()
    expect(store.state.stopped).toBe("SIGNED_OUT")
    api.respond = takesTitles(tap)
    await store.pull()
    expect(store.state.stopped).toBeUndefined()
  })

  it("with something written in them, for something gone, are parked to copy, not dropped", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.respond = refusing(404, ProblemType.NOT_FOUND)
    const store = await started(api)
    await store.change(KindName.TASK, "CHECKLIST", tap.id, {
      type: "ADD",
      texts: ["Buy a washer", "Turn off the water"]
    })
    await store.pull()
    expect(store.state.queue.map(({ parked }) => parked?.type)).toEqual([ProblemType.NOT_FOUND])
  })

  it("parked tell whoever waits on them, and on what relied on them, at once", async () => {
    const api = new FakeStoreApi()
    api.offline = true
    const store = await started(api)
    const made = await store.change(KindName.TASK, "CREATE", "0190a1b2-0000-7000-8000-0000000000bb", {
      title: "Put the bins out"
    })
    const done = await store.change(KindName.TASK, "STATUS", made.value.id, { status: TaskStatus.DONE })
    const waiting = store.answer(done.id).catch((error: unknown) => (error as Error).message)
    api.offline = false
    api.respond = refusing(400, ProblemType.INVALID_REQUEST)
    await store.pull()
    expect(await waiting).toBe("refused: INVALID_REQUEST")
    await expect(store.answer(done.id)).rejects.toThrow("refused: INVALID_REQUEST")
  })

  it("are sent as the person whose device copy queued them", async () => {
    const api = new FakeStoreApi()
    const storage = Object.assign(new MemoryReplicaStorage(), { owner: "matt-id" })
    const store = await started(api, storage)
    await store.change(KindName.TASK, "CREATE", "0190a1b2-0000-7000-8000-0000000000cc", { title: "Put the bins out" })
    await store.pull()
    expect(api.sent.map(({ person }) => person)).toEqual(["matt-id"])
  })

  it("being sent from another tab can't be taken back here; nor can one another tab queued after", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    api.offline = true
    const storage = new MemoryReplicaStorage()
    const [here, there] = [await started(api, storage), await started(api, storage)]
    const rename = await there.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    await here.pull()
    // Here's sending it, and the server has it, but hasn't answered yet.
    let answer = (): void => undefined
    const respond = takesTitles(tap)
    api.offline = false
    api.respond = (body) => new Promise((resolve) => (answer = () => resolve(respond(body))))
    const sending = here.pull()
    await vi.waitFor(() => expect(api.sent).toHaveLength(1))

    expect(await there.cancel(rename.id)).toBeUndefined()
    answer()
    await sending
    expect(storage.outbox.size).toBe(0)

    api.offline = true
    const first = await there.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the bathroom tap" } })
    await here.pull()
    await here.change(KindName.TASK, "STATUS", tap.id, { status: TaskStatus.DONE })
    expect(await there.cancel(first.id)).toBeUndefined()
    expect([...storage.outbox.keys()]).toContain(first.id)
  })

  it("send text as merged from what the writer began with, where they said, not what the copy had by then", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const store = await started(api)
    api.respond = takesTitles(tap)
    await store.change(
      KindName.TASK,
      "UPDATE",
      tap.id,
      { set: { notes: "Ring the plumber on Monday" } },
      { base: { notes: "Ring the plumber" } }
    )
    await store.pull()
    expect(api.sent.map(({ base }) => base)).toEqual([{ notes: "Ring the plumber" }])
  })

  it("with nowhere on the device to keep them, are sent at once, not kept by the page alone", async () => {
    const api = new FakeStoreApi()
    api.pages = [[put(KindName.TASK, tap)]]
    const store = await started(api, NO_STORAGE)
    api.offline = true
    await expect(
      store.change(KindName.TASK, "UPDATE", tap.id, { set: { title: "Fix the kitchen tap" } })
    ).rejects.toThrow("Failed to fetch")
    expect(store.state.queue).toEqual([])
  })
})
