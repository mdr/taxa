import { KindName } from "@taxa/shared/kinds/kind"
import { SessionOutcome } from "@taxa/shared/sessions/session"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { describe, expect } from "vite-plus/test"
import { useInProcessServer } from "../../../server/src/test-support/use-in-process-server.ts"
import { realStore } from "../test-support/real-store.ts"
import { SlowApi } from "../test-support/slow-api.ts"
import { testTelemetry } from "../test-support/test-telemetry.ts"
import { storeSessions } from "./session-api.ts"

describe("storeSessions", () => {
  const it = useInProcessServer()

  it("starts, moves on and ends a session with no server, showing its tasks moved, then sends it all", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const bins = await matt.addTask("Put the bins out", { domain: "H" })
    const api = new SlowApi(matt.client)
    const store = await realStore(matt.client, testTelemetry().logger, api, server.clock)
    const sessions = storeSessions(store)
    const status = (id: string): TaskStatus | undefined => store.state.records?.[KindName.TASK].get(id)?.status
    api.unreachable = true

    const endsAt = new Date(server.clock.now() + 60 * 60_000).toISOString()
    const items = [
      { taskId: tap.id, minutes: 30 },
      { taskId: bins.id, minutes: 10 }
    ]
    const started = await sessions.createSession({ endsAt, items, start: tap.id })
    expect(started.current?.taskId).toBe(tap.id)
    expect(status(tap.id)).toBe(TaskStatus.IN_PROGRESS)

    const moved = await sessions.updateSession(started.id, { finish: SessionOutcome.DONE, start: bins.id })
    expect(moved.current?.taskId).toBe(bins.id)
    expect([status(tap.id), status(bins.id)]).toEqual([TaskStatus.DONE, TaskStatus.IN_PROGRESS])
    await sessions.updateSession(started.id, { end: true })
    expect(status(bins.id)).toBe(TaskStatus.OPEN)

    api.unreachable = false
    await store.pull()
    expect(store.state.queue).toEqual([])
    expect((await matt.client.task(tap.id)).status).toBe(TaskStatus.DONE)
    expect((await matt.client.task(bins.id)).status).toBe(TaskStatus.OPEN)
    expect(await matt.client.currentSession()).toBeUndefined()
  })

  it("refuses a second session here, as the server would", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const store = await realStore(matt.client, testTelemetry().logger, matt.client, server.clock)
    const sessions = storeSessions(store)
    const endsAt = new Date(server.clock.now() + 60 * 60_000).toISOString()
    await sessions.createSession({ endsAt, items: [{ taskId: tap.id, minutes: 30 }] })
    await expect(sessions.createSession({ endsAt, items: [] })).rejects.toThrow(/already in a session/)
  })
})
