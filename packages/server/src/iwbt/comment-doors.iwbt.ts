import { describe, expect } from "vite-plus/test"
import { IDEMPOTENCY_KEY_HEADER, ProblemType } from "@taxa/shared/api/problem"
import { COMMENTS_PATH, CommentSchema, type Comment } from "@taxa/shared/comments/comment"
import { TASKS_PATH } from "@taxa/shared/tasks/task"
import type { TestCaller } from "../test-support/test-user.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

interface Sent {
  method?: string
  body?: unknown
  headers?: Record<string, string>
}

/** A request to one of the comment routes, with whatever headers: what the client's methods don't all send yet. */
const send = async (
  as: TestCaller,
  path: string,
  { method = "POST", body = {}, headers = {} }: Sent
): Promise<Response> =>
  fetch(`${as.httpUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${as.secret}`, "content-type": "application/json", ...headers },
    body: method === "DELETE" ? undefined : JSON.stringify(body)
  })

const commentIn = async (response: Response): Promise<Comment> => CommentSchema.parse(await response.json())

describe("every route that changes a comment", () => {
  const it = useInProcessServer()

  it("makes its change once per Idempotency-Key, however often it's retried", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap")
    const retried = async (key: string, path: string, sent: Sent): Promise<Comment> => {
      const headers = { [IDEMPOTENCY_KEY_HEADER]: key }
      const first = await commentIn(await send(matt, path, { ...sent, headers }))
      expect(await commentIn(await send(matt, path, { ...sent, headers }))).toEqual(first)
      return first
    }

    const added = await retried("add", `${TASKS_PATH}/${tap.ref}/comments`, { body: { body: "Rang the plumber" } })
    expect(await matt.client.comments(tap.ref)).toHaveLength(1)
    const path = `${COMMENTS_PATH}/${added.id}`
    const edited = await retried("edit", path, { method: "PATCH", body: { body: "Rang the plumber twice" } })
    expect(edited.version).toBe(2)
    const undone = await retried("undo", `${path}/undo`, { body: { version: edited.version } })
    expect(undone.body).toBe("Rang the plumber")
    await retried("delete", path, { method: "DELETE" })
    const restored = await retried("restore", `${path}/restore`, {})
    expect(restored.version).toBe(5)
  })

  it("is refused when If-Match isn't the comment's version", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap")
    const added = await matt.client.addComment(tap.ref, { body: "Rang the plumber" })
    const path = `${COMMENTS_PATH}/${added.id}`
    const stale = { "if-match": '"7"' }
    const attempts: [string, Sent][] = [
      [path, { method: "PATCH", body: { body: "Rang him" } }],
      [`${path}/undo`, { body: { version: 1 } }],
      [path, { method: "DELETE" }]
    ]
    for (const [at, sent] of attempts) {
      const response = await send(matt, at, { ...sent, headers: stale })
      expect([at, response.status]).toEqual([at, 409])
      expect(await response.json()).toMatchObject({ type: ProblemType.VERSION_CONFLICT, current: { version: 1 } })
    }
    await matt.client.deleteComment(added.id)
    expect((await send(matt, `${path}/restore`, { headers: stale })).status).toBe(409)
    expect((await send(matt, `${path}/restore`, { headers: { "if-match": '"2"' } })).status).toBe(200)
  })
})
