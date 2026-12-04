import { describe, expect } from "vite-plus/test"
import { IDEMPOTENCY_KEY_HEADER, ProblemType } from "@taxa/shared/api/problem"
import { ChecklistChangeType } from "@taxa/shared/tasks/checklist"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { TASKS_PATH, TaskSchema, TaskStatus, type Task } from "@taxa/shared/tasks/task"
import type { TestCaller } from "../test-support/test-user.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

interface Sent {
  method?: string
  body?: unknown
  headers?: Record<string, string>
}

/** A request to one of a task's routes, with whatever headers: what the client's methods don't all send yet. */
const send = async (
  as: TestCaller,
  path: string,
  { method = "POST", body = {}, headers = {} }: Sent
): Promise<Response> =>
  fetch(`${as.httpUrl}${TASKS_PATH}/${path}`, {
    method,
    headers: { authorization: `Bearer ${as.secret}`, "content-type": "application/json", ...headers },
    body: method === "DELETE" ? undefined : JSON.stringify(body)
  })

const taskIn = async (response: Response): Promise<Task> => TaskSchema.parse(await response.json())

describe("every route that changes a task", () => {
  const it = useInProcessServer()

  it("makes its change once per Idempotency-Key, however often it's retried", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const giving = await matt.addTask("Move giving to my name", { scheduled: "2026-01-05" })
    const retried = async (key: string, path: string, sent: Sent): Promise<Task> => {
      const headers = { [IDEMPOTENCY_KEY_HEADER]: key }
      const first = await taskIn(await send(matt, path, { ...sent, headers }))
      expect(await taskIn(await send(matt, path, { ...sent, headers }))).toEqual(first)
      return first
    }

    const added = await retried("add", `${giving.ref}/checklist`, {
      body: { type: ChecklistChangeType.ADD, texts: ["Oxfam"] }
    })
    expect(added.checklist.map(({ text }) => text)).toEqual(["Oxfam"])
    const noted = await retried("note", giving.ref, { method: "PATCH", body: { appendNotes: "Rang them." } })
    expect(noted.notes).toBe("Rang them.")
    await retried("wait", `${giving.ref}/status`, { body: { status: TaskStatus.WAITING } })
    const undone = await retried("undo", `${giving.ref}/undo`, { body: { version: noted.version } })
    expect(undone.notes).toBe("")
    await retried("delete", giving.ref, { method: "DELETE" })
    const restored = await retried("restore", `${giving.ref}/restore`, {})
    expect(restored.version).toBe(7)
    expect((await matt.client.task(giving.ref)).checklist).toHaveLength(1)

    const bins = await matt.addTask("Bins", {
      scheduled: "2026-01-05",
      repeat: { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }
    })
    // With no date to say which it's for, only the key stops a retry doing next week's too.
    const done = await retried("bins", `${bins.ref}/occurrences`, { body: { outcome: OccurrenceOutcome.DONE } })
    expect(done.scheduled).toBe("2026-01-12")
    expect(await matt.client.occurrences(bins.ref)).toHaveLength(1)
  })

  it("is refused when If-Match isn't the task's version", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const bins = await matt.addTask("Bins", {
      scheduled: "2026-01-05",
      repeat: { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }
    })
    const stale = { "if-match": '"7"' }
    const attempts: [string, Sent][] = [
      [`${bins.ref}/checklist`, { body: { type: ChecklistChangeType.ADD, texts: ["Blue bin"] } }],
      [`${bins.ref}/occurrences`, { body: { outcome: OccurrenceOutcome.DONE } }],
      [`${bins.ref}/undo`, { body: { version: 1 } }],
      [`${bins.ref}/status`, { body: { status: TaskStatus.WAITING } }],
      [bins.ref, { method: "PATCH", body: { set: { title: "Recycling" } } }],
      [bins.ref, { method: "DELETE" }]
    ]
    for (const [path, sent] of attempts) {
      const response = await send(matt, path, { ...sent, headers: stale })
      expect([path, response.status]).toEqual([path, 409])
      expect(await response.json()).toMatchObject({ type: ProblemType.VERSION_CONFLICT, current: { version: 1 } })
    }
    await matt.client.deleteTask(bins.ref)
    expect((await send(matt, `${bins.ref}/restore`, { headers: stale })).status).toBe(409)
    expect((await send(matt, `${bins.ref}/restore`, { headers: { "if-match": '"2"' } })).status).toBe(200)
  })
})
