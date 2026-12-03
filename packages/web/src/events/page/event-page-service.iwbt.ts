import { ProblemType } from "@taxa/shared/api/problem"
import { ClearableEventField, Firmness, WhenKind, type Event, type EventWhen } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import { LogLevel } from "@taxa/shared/telemetry/log"
import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "../../../../server/src/test-support/in-process-server.ts"
import type { TestUser } from "../../../../server/src/test-support/test-user.ts"
import { useInProcessServer } from "../../../../server/src/test-support/use-in-process-server.ts"
import type { EventCache } from "./event-cache.ts"
import { EVENT_CONFLICT_NOTICE, EventChangeType, EventPageService, type EventChange } from "./event-page-service.ts"
import { ANALYTICS_CODES, LOG_CODES } from "../../telemetry/codes.ts"
import { testTelemetry, type TestTelemetry } from "../../test-support/test-telemetry.ts"

/** The page's cache, in memory: what it was last shown of each event. */
class FakeEventCache implements EventCache {
  readonly #events = new Map<EventId, Event>()

  readonly latest = (id: EventId): Event | undefined => this.#events.get(id)

  readonly show = (event: Event): Promise<void> => {
    this.#events.set(event.id, event)
    return Promise.resolve()
  }
}

const THURSDAY: EventWhen = { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00" }
const FRIDAY: EventWhen = { kind: WhenKind.DAYS, from: "2026-01-09", to: "2026-01-09" }

const rename = (title: string): EventChange => ({ type: EventChangeType.UPDATE, request: { set: { title } } })
const move = (when: EventWhen): EventChange => ({ type: EventChangeType.UPDATE, request: { set: { when } } })

interface Setup {
  matt: TestUser
  talk: Event
  cache: FakeEventCache
  service: EventPageService
  telemetry: TestTelemetry
}

/** Matt with a talk on Thursday, and a service making his changes through a cache of its own. */
const makeEventPageService = async (server: InProcessServer): Promise<Setup> => {
  const matt = await server.user("Matt")
  await matt.addDomain("Home", "H")
  const talk = await matt.client.addEvent({ title: "Botany talk", when: THURSDAY, place: "Village Hall" })
  const cache = new FakeEventCache()
  const telemetry = testTelemetry()
  return {
    matt,
    talk,
    cache,
    telemetry,
    service: new EventPageService(matt.client, cache, telemetry.analytics, telemetry.logger)
  }
}

describe("EventPageService", () => {
  const it = useInProcessServer()

  it("makes a change and shows the event as it then is", async ({ server }) => {
    const { talk, cache, service, telemetry } = await makeEventPageService(server)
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
  })

  it("bases each change on the last, so changes made in quick succession all happen", async ({ server }) => {
    const { matt, talk, service } = await makeEventPageService(server)
    // Both from the event as the page first had it.
    await Promise.all([service.change(talk, rename("Winter twigs")), service.change(talk, move(FRIDAY))])
    expect(await matt.client.event(talk.id)).toMatchObject({ title: "Winter twigs", when: FRIDAY, version: 3 })
    expect(service.state.problem).toBeUndefined()
  })

  it("refuses a change to an event changed elsewhere since, and shows it as it now is", async ({ server }) => {
    const { matt, talk, cache, service, telemetry } = await makeEventPageService(server)
    const claude = await matt.agent("Claude Code")
    const theirs = await claude.client.updateEvent(talk.id, { set: { when: FRIDAY } })
    expect(await service.change(talk, rename("Winter twigs"))).toBeUndefined()
    expect(service.state.problem).toBe(EVENT_CONFLICT_NOTICE)
    expect(cache.latest(talk.id)).toEqual(theirs)
    expect(telemetry.records.map(({ level, code, fields }) => [level, code, fields])).toEqual([
      [
        LogLevel.WARN,
        LOG_CODES.event.changeRefused,
        { eventId: talk.id, change: EventChangeType.UPDATE, problem: ProblemType.VERSION_CONFLICT }
      ]
    ])
    // The next is based on what it was shown, and forgets the problem.
    expect(await service.change(talk, rename("Winter twigs"))).toMatchObject({ title: "Winter twigs", when: FRIDAY })
    expect(service.state.problem).toBeUndefined()
  })

  it("deletes an event, and restores it", async ({ server }) => {
    const { matt, talk, cache, service } = await makeEventPageService(server)
    const deleted = await service.change(talk, { type: EventChangeType.DELETE })
    expect(deleted?.deletedAt).toBeDefined()
    expect(await matt.client.events({ from: "2026-01-08", to: "2026-01-08" })).toEqual([])
    const restored = await service.change(talk, { type: EventChangeType.RESTORE })
    expect(restored?.deletedAt).toBeUndefined()
    expect(cache.latest(talk.id)).toEqual(restored)
    expect(await matt.client.events({ from: "2026-01-08", to: "2026-01-08" })).toHaveLength(1)
  })

  it("undoes a change from the timeline, and undoes that to redo it", async ({ server }) => {
    const { talk, service, telemetry } = await makeEventPageService(server)
    const moved = await service.change(talk, move(FRIDAY))
    const undone = await service.change(talk, { type: EventChangeType.UNDO, version: moved!.version })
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

  it("says why a change can't be undone, and catches up with what stood in the way", async ({ server }) => {
    const { matt, talk, cache, service } = await makeEventPageService(server)
    const moved = await service.change(talk, move(FRIDAY))
    const claude = await matt.agent("Claude Code")
    const theirs = await claude.client.updateEvent(talk.id, { set: { when: THURSDAY } })
    expect(await service.change(talk, { type: EventChangeType.UNDO, version: moved!.version })).toBeUndefined()
    expect(service.state.problem).toBe(
      "Can't undo that: Claude Code for Matt changed that event since, and undoing it would overwrite their change."
    )
    expect(cache.latest(talk.id)).toEqual(theirs)
  })

  it("says so when the server can't be reached", async ({ server }) => {
    const { talk, cache, telemetry } = await makeEventPageService(server)
    const unreachable = (): Promise<Event> => Promise.reject(new TypeError("Failed to fetch"))
    const service = new EventPageService(
      {
        updateEvent: unreachable,
        deleteEvent: unreachable,
        restoreEvent: unreachable,
        undoEvent: unreachable,
        event: unreachable
      },
      cache,
      telemetry.analytics,
      telemetry.logger
    )
    expect(await service.change(talk, rename("Winter twigs"))).toBeUndefined()
    expect(service.state.problem).toBe("Can't reach the server. Check your connection and try again.")
  })
})
