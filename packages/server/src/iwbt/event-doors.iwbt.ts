import { describe, expect } from "vite-plus/test"
import { IDEMPOTENCY_KEY_HEADER, ProblemType } from "@taxa/shared/api/problem"
import { EVENTS_PATH, EventSchema, WhenKind, type CreateEventRequest, type Event } from "@taxa/shared/events/event"
import type { TestCaller } from "../test-support/test-user.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

interface Sent {
  method?: string
  body?: unknown
  headers?: Record<string, string>
}

/** A request to one of the event routes, with whatever headers: what the client's methods don't all send yet. */
const send = async (
  as: TestCaller,
  path: string,
  { method = "POST", body = {}, headers = {} }: Sent
): Promise<Response> =>
  fetch(`${as.httpUrl}${EVENTS_PATH}${path}`, {
    method,
    headers: { authorization: `Bearer ${as.secret}`, "content-type": "application/json", ...headers },
    body: method === "DELETE" ? undefined : JSON.stringify(body)
  })

const eventIn = async (response: Response): Promise<Event> => EventSchema.parse(await response.json())

const TALK: CreateEventRequest = {
  title: "Botany talk",
  when: { kind: WhenKind.DAYS, from: "2026-01-08", to: "2026-01-08" }
}

describe("every route that changes an event", () => {
  const it = useInProcessServer()

  it("makes its change once per Idempotency-Key, however often it's retried", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const retried = async (key: string, path: string, sent: Sent): Promise<Event> => {
      const headers = { [IDEMPOTENCY_KEY_HEADER]: key }
      const first = await eventIn(await send(matt, path, { ...sent, headers }))
      expect(await eventIn(await send(matt, path, { ...sent, headers }))).toEqual(first)
      return first
    }

    const talk = await retried("add", "", { body: TALK })
    expect(await matt.client.events({ from: "2026-01-08", to: "2026-01-08" })).toHaveLength(1)
    const placed = await retried("place", `/${talk.id}`, { method: "PATCH", body: { set: { place: "Room 4" } } })
    expect(placed.version).toBe(2)
    const undone = await retried("undo", `/${talk.id}/undo`, { body: { version: placed.version } })
    expect(undone.place).toBeUndefined()
    await retried("delete", `/${talk.id}`, { method: "DELETE" })
    const restored = await retried("restore", `/${talk.id}/restore`, {})
    expect(restored.version).toBe(5)
  })

  it("is refused when If-Match isn't the event's version", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const talk = await matt.client.addEvent(TALK)
    const stale = { "if-match": '"7"' }
    const attempts: [string, Sent][] = [
      [`/${talk.id}`, { method: "PATCH", body: { set: { title: "Lecture" } } }],
      [`/${talk.id}/undo`, { body: { version: 1 } }],
      [`/${talk.id}`, { method: "DELETE" }]
    ]
    for (const [path, sent] of attempts) {
      const response = await send(matt, path, { ...sent, headers: stale })
      expect([path, response.status]).toEqual([path, 409])
      expect(await response.json()).toMatchObject({ type: ProblemType.VERSION_CONFLICT, current: { version: 1 } })
    }
    await matt.client.deleteEvent(talk.id)
    expect((await send(matt, `/${talk.id}/restore`, { headers: stale })).status).toBe(409)
    expect((await send(matt, `/${talk.id}/restore`, { headers: { "if-match": '"2"' } })).status).toBe(200)
  })
})
