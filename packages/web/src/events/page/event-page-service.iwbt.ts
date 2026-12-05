import { QueryClient } from "@tanstack/react-query"
import { ClearableEventField, Firmness, WhenKind, type Event, type EventWhen } from "@taxa/shared/events/event"
import { KindName } from "@taxa/shared/kinds/kind"
import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "../../../../server/src/test-support/in-process-server.ts"
import type { TestUser } from "../../../../server/src/test-support/test-user.ts"
import { useInProcessServer } from "../../../../server/src/test-support/use-in-process-server.ts"
import type { StoreService } from "../../store/store-service.ts"
import { realStore } from "../../test-support/real-store.ts"
import { storeEventCache, type EventCache } from "./event-cache.ts"
import { EventChangeType, EventPageService, type EventChange } from "./event-page-service.ts"
import { ANALYTICS_CODES } from "../../telemetry/codes.ts"
import { testTelemetry, type TestTelemetry } from "../../test-support/test-telemetry.ts"

const THURSDAY: EventWhen = { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00" }
const FRIDAY: EventWhen = { kind: WhenKind.DAYS, from: "2026-01-09", to: "2026-01-09" }

const rename = (title: string): EventChange => ({ type: EventChangeType.UPDATE, request: { set: { title } } })
const move = (when: EventWhen): EventChange => ({ type: EventChangeType.UPDATE, request: { set: { when } } })

interface Setup {
  matt: TestUser
  talk: Event
  store: StoreService
  cache: EventCache
  service: EventPageService
  telemetry: TestTelemetry
}

/** Matt with a talk on Thursday, and a service making his changes through a store of his own. */
const makeEventPageService = async (server: InProcessServer): Promise<Setup> => {
  const matt = await server.user("Matt")
  await matt.addDomain("Home", "H")
  const talk = await matt.client.addEvent({ title: "Botany talk", when: THURSDAY, place: "Village Hall" })
  const store = await realStore(matt.client, testTelemetry().logger)
  const cache = storeEventCache(store, new QueryClient())
  const telemetry = testTelemetry()
  return {
    matt,
    talk,
    store,
    cache,
    telemetry,
    service: new EventPageService(store, cache, telemetry.analytics, telemetry.logger)
  }
}

describe("EventPageService", () => {
  const it = useInProcessServer()

  it("makes a change, shows the event as it then is at once, and sends it", async ({ server }) => {
    const { matt, talk, store, cache, service, telemetry } = await makeEventPageService(server)
    const changed = await service.change(talk, {
      type: EventChangeType.UPDATE,
      request: { set: { firmness: Firmness.LOOSE }, clear: [ClearableEventField.PLACE] }
    })
    expect(changed).toMatchObject({ firmness: Firmness.LOOSE, version: talk.version + 1 })
    expect(changed?.place).toBeUndefined()
    expect(cache.latest(talk.id)).toEqual(changed)
    expect(service.state.problem).toBeUndefined()
    expect(telemetry.tracked()).toEqual([
      [ANALYTICS_CODES.event.changed, { eventId: talk.id, change: EventChangeType.UPDATE, fields: "firmness,place" }]
    ])
    await store.pull()
    expect(await matt.client.event(talk.id)).toMatchObject({ firmness: Firmness.LOOSE, version: talk.version + 1 })
  })

  it("bases each change on the last, so changes made in quick succession all happen", async ({ server }) => {
    const { matt, talk, store, service } = await makeEventPageService(server)
    // Both from the event as the page first had it.
    await Promise.all([service.change(talk, rename("Winter twigs")), service.change(talk, move(FRIDAY))])
    await store.pull()
    expect(await matt.client.event(talk.id)).toMatchObject({ title: "Winter twigs", when: FRIDAY, version: 3 })
    expect(service.state.problem).toBeUndefined()
  })

  it("changes only what it says, keeping what someone else changed since, unseen", async ({ server }) => {
    const { matt, talk, store, service } = await makeEventPageService(server)
    const claude = await matt.agent("Claude Code")
    await claude.client.updateEvent(talk.id, { set: { when: FRIDAY } })
    expect(await service.change(talk, rename("Winter twigs"))).toMatchObject({ title: "Winter twigs" })
    await store.pull()
    expect(await matt.client.event(talk.id)).toMatchObject({ title: "Winter twigs", when: FRIDAY })
    expect(store.state.records?.[KindName.EVENT].get(talk.id)).toMatchObject({ title: "Winter twigs", when: FRIDAY })
  })

  it("deletes an event, and restores it", async ({ server }) => {
    const { matt, talk, store, cache, service } = await makeEventPageService(server)
    const deleted = await service.change(talk, { type: EventChangeType.DELETE })
    expect(deleted?.deletedAt).toBeDefined()
    await store.pull()
    expect(await matt.client.events({ from: "2026-01-08", to: "2026-01-08" })).toEqual([])
    const restored = await service.change(talk, { type: EventChangeType.RESTORE })
    expect(restored?.deletedAt).toBeUndefined()
    expect(cache.latest(talk.id)).toEqual(restored)
    await store.pull()
    expect(await matt.client.events({ from: "2026-01-08", to: "2026-01-08" })).toHaveLength(1)
  })

  it("undoes a change from the timeline, and undoes that to redo it", async ({ server }) => {
    const { talk, store, service, telemetry } = await makeEventPageService(server)
    await service.change(talk, move(FRIDAY))
    await store.pull()
    const undone = await service.change(talk, { type: EventChangeType.UNDO, version: 2 })
    expect(undone).toMatchObject({ when: THURSDAY, version: 3 })
    expect(await service.change(talk, { type: EventChangeType.UNDO, version: undone!.version })).toMatchObject({
      when: FRIDAY
    })
    expect(telemetry.tracked().map(([code]) => code)).toEqual([
      ANALYTICS_CODES.event.changed,
      ANALYTICS_CODES.event.undone,
      ANALYTICS_CODES.event.undone
    ])
  })

  it("says why a change can't be undone", async ({ server }) => {
    const { matt, talk, store, service } = await makeEventPageService(server)
    await service.change(talk, move(FRIDAY))
    await store.pull()
    const claude = await matt.agent("Claude Code")
    await claude.client.updateEvent(talk.id, { set: { when: THURSDAY } })
    expect(await service.change(talk, { type: EventChangeType.UNDO, version: 2 })).toBeUndefined()
    expect(service.state.problem).toBe(
      "Can't undo that: Claude Code for Matt changed that event since, and undoing it would overwrite their change."
    )
  })

  it("says why it couldn't be made, when refused here as the server would", async ({ server }) => {
    const { talk, service } = await makeEventPageService(server)
    expect(await service.change(talk, rename(""))).toBeUndefined()
    expect(service.state.problem).toBeDefined()
  })
})
