import type { Clock } from "@taxa/shared/clock"
import { describe, expect, it } from "vite-plus/test"
import { ServerClock } from "./server-clock.ts"

const at = (now: number): Clock => ({ now: () => now, setTimeout: () => undefined, clearTimeout: () => undefined })
const answeredAt = (date: string): Response => new Response(undefined, { headers: { date } })

describe("the page's clock", () => {
  const device = Date.parse("2026-12-05T09:00:00Z")

  it("goes by the server's when the device's is well out", () => {
    const clock = new ServerClock(at(device))
    clock.heard(answeredAt("Sat, 05 Dec 2026 12:00:00 GMT"))
    expect(new Date(clock.now()).toISOString()).toBe("2026-12-05T12:00:00.000Z")
  })

  it("trusts the device's within a few seconds, and when the server doesn't say", () => {
    const clock = new ServerClock(at(device))
    clock.heard(answeredAt("Sat, 05 Dec 2026 09:00:03 GMT"))
    expect(clock.now()).toBe(device)
    clock.heard(new Response())
    expect(clock.now()).toBe(device)
  })
})
