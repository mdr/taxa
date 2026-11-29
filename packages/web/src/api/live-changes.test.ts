import { describe, expect, it } from "vite-plus/test"
import { CHANGED_EVENT } from "@taxa/shared/api/changes"
import { FakeScheduler } from "../test-support/fake-scheduler.ts"
import { testTelemetry } from "../test-support/test-telemetry.ts"
import { FIRST_RETRY_MS, GATHER_MS, LiveChanges, RETRY_AT_MOST_MS, type ChangeSource } from "./live-changes.ts"

const CONNECTING = 0
const OPEN = 1
const CLOSED = 2

/** A stream of changes, told what happens by the test. */
class FakeSource implements ChangeSource {
  readyState = CONNECTING
  closed = false
  readonly #listeners = new Map<string, (() => void)[]>()

  addEventListener(type: string, listener: () => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener])
  }

  close(): void {
    this.closed = true
    this.readyState = CLOSED
  }

  #fire(type: string): void {
    for (const listener of this.#listeners.get(type) ?? []) listener()
  }

  open(): void {
    this.readyState = OPEN
    this.#fire("open")
  }

  change(): void {
    this.#fire(CHANGED_EVENT)
  }

  /** Dropped, and the browser trying again, or given up on. */
  drop(givenUp: boolean): void {
    this.readyState = givenUp ? CLOSED : CONNECTING
    this.#fire("error")
  }
}

const following = (): {
  sources: FakeSource[]
  refreshes: () => number
  scheduler: FakeScheduler
  live: LiveChanges
  telemetry: ReturnType<typeof testTelemetry>
} => {
  const sources: FakeSource[] = []
  let refreshes = 0
  const scheduler = new FakeScheduler()
  const telemetry = testTelemetry()
  const live = new LiveChanges({
    connect: () => {
      const source = new FakeSource()
      sources.push(source)
      return source
    },
    refresh: () => refreshes++,
    scheduler,
    logger: telemetry.logger
  })
  return { sources, refreshes: () => refreshes, scheduler, live, telemetry }
}

describe("following the server's changes", () => {
  it("fetches all again once for changes told of together", () => {
    const { sources, refreshes, scheduler } = following()
    const [source] = sources
    source?.open()
    expect(refreshes()).toBe(0)

    source?.change()
    source?.change()
    scheduler.advance(GATHER_MS - 1)
    source?.change()
    expect(refreshes()).toBe(0)
    scheduler.advance(1)
    expect(refreshes()).toBe(1)

    source?.change()
    scheduler.advance(GATHER_MS)
    expect(refreshes()).toBe(2)
  })

  it("fetches all again when the browser reopens a dropped stream, for what it missed", () => {
    const { sources, refreshes, scheduler } = following()
    sources[0]?.open()
    sources[0]?.drop(false)
    sources[0]?.open()
    scheduler.advance(GATHER_MS)
    expect(refreshes()).toBe(1)
    expect(sources).toHaveLength(1)
  })

  it("opens a stream given up on again, waiting longer each time, until it follows", () => {
    const { sources, refreshes, scheduler, telemetry } = following()
    sources[0]?.drop(true)
    scheduler.advance(FIRST_RETRY_MS - 1)
    expect(sources).toHaveLength(1)
    scheduler.advance(1)
    expect(sources).toHaveLength(2)
    sources[1]?.drop(true)
    scheduler.advance(FIRST_RETRY_MS)
    expect(sources).toHaveLength(2)
    scheduler.advance(FIRST_RETRY_MS)
    expect(sources).toHaveLength(3)
    expect(telemetry.tracked()).toEqual([
      ["api.changesLost", { retryInMs: FIRST_RETRY_MS }],
      ["api.changesLost", { retryInMs: 2 * FIRST_RETRY_MS }]
    ])

    // Following at last, after failing to: what changed meanwhile is fetched.
    sources[2]?.open()
    scheduler.advance(GATHER_MS)
    expect(refreshes()).toBe(1)
    // Then dropped, and back.
    sources[2]?.drop(true)
    scheduler.advance(FIRST_RETRY_MS)
    sources[3]?.open()
    scheduler.advance(GATHER_MS)
    expect(refreshes()).toBe(2)
  })

  it("fetches nothing again on first following, nothing having been missed", () => {
    const { sources, refreshes, scheduler } = following()
    sources[0]?.open()
    scheduler.advance(GATHER_MS)
    expect(refreshes()).toBe(0)
  })

  it("waits no more than a minute to try again", () => {
    const { sources, scheduler, telemetry } = following()
    for (let tries = 0; tries < 10; tries++) {
      sources.at(-1)?.drop(true)
      scheduler.advance(RETRY_AT_MOST_MS)
    }
    expect(telemetry.tracked().at(-1)).toEqual(["api.changesLost", { retryInMs: RETRY_AT_MOST_MS }])
  })

  it("stops following when stopped, whatever it was waiting to do", () => {
    const { sources, refreshes, scheduler, live } = following()
    sources[0]?.open()
    sources[0]?.change()
    live.stop()
    scheduler.advance(RETRY_AT_MOST_MS)
    expect(sources[0]?.closed).toBe(true)
    expect(refreshes()).toBe(0)
    expect(scheduler.waiting).toBe(0)
  })
})
