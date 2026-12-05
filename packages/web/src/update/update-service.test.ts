import { describe, expect, it } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { testTelemetry } from "../test-support/test-telemetry.ts"
import { UpdateService, type ReloadMemory } from "./update-service.ts"

const NOW = Date.UTC(2026, 0, 5, 9)

interface Made {
  service: UpdateService
  events: string[]
  writing: { editing: boolean; flush: () => Promise<void> }
}

const makeUpdate = ({ editing = false, lastReload = undefined as number | undefined } = {}): Made => {
  const events: string[] = []
  const writing = {
    editing,
    flush: (): Promise<void> => {
      events.push("flushed")
      return Promise.resolve()
    }
  }
  let last = lastReload
  const memory: ReloadMemory = { last: () => last, note: (at) => (last = at) }
  const service = new UpdateService(
    () => events.push("reloaded"),
    writing,
    memory,
    () => NOW,
    testTelemetry().logger
  )
  return { service, events, writing }
}

/** Lets the update's awaits run. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe("UpdateService", () => {
  it("updates at once when no one's writing, keeping drafts first", async () => {
    const { service, events } = makeUpdate()
    service.available("new worker")
    await settled()
    expect(events).toEqual(["flushed", "reloaded"])
    expect(service.state.ready).toBe(false)
  })

  it("takes the waiting worker rather than reloading, once there is one", async () => {
    const { service, events } = makeUpdate()
    service.useWorker(() => {
      events.push("took the waiting worker")
      return Promise.resolve()
    })
    service.available("new worker")
    await settled()
    expect(events).toEqual(["flushed", "took the waiting worker"])
  })

  it("waits for someone writing, then updates when asked or when the page goes out of sight", async () => {
    const { service, events, writing } = makeUpdate({ editing: true })
    service.available("new worker")
    await settled()
    expect(service.state.ready).toBe(true)
    service.hidden()
    expect(events).toEqual([])
    writing.editing = false
    service.hidden()
    await settled()
    expect(events).toEqual(["flushed", "reloaded"])
  })

  it("asks rather than reloading again within a minute, so a server that keeps refusing can't loop it", async () => {
    const { service, events } = makeUpdate({ lastReload: NOW - 30_000 })
    service.noteFailure(new TaxaApiError(426, { type: ProblemType.CLIENT_TOO_OLD, message: "Too old" }))
    await settled()
    expect(events).toEqual([])
    expect(service.state.ready).toBe(true)
  })
})
