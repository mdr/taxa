import { describe, expect } from "vite-plus/test"
import type { Task } from "@taxa/shared/tasks/task"
import type { InProcessServer } from "../../../../server/src/test-support/in-process-server.ts"
import type { TestUser } from "../../../../server/src/test-support/test-user.ts"
import { useInProcessServer } from "../../../../server/src/test-support/use-in-process-server.ts"
import type { StoreService } from "../../store/store-service.ts"
import { ANALYTICS_CODES } from "../../telemetry/codes.ts"
import { testTelemetry, type TestTelemetry } from "../../test-support/test-telemetry.ts"
import { NotesMode } from "../../notes/notes-mode.ts"
import { FakeModeStore } from "../../test-support/fake-mode-store.ts"
import { realStore } from "../../test-support/real-store.ts"
import { CommentsService, storeComments, type CommentHistory } from "./comments-service.ts"

/** A history that only makes each change, as the tab's would, without noting it. */
const noHistory: CommentHistory = { changeComment: async ({ make }) => (await make()).value }

interface Setup {
  matt: TestUser
  tap: Task
  store: StoreService
  telemetry: TestTelemetry
  modes: FakeModeStore
  comments: CommentsService
}

/** Matt with a task, and its comments as his page has them; `before` runs before his page copies everything. */
const setUp = async (
  server: InProcessServer,
  before?: (matt: TestUser, tap: Task) => Promise<void>
): Promise<Setup> => {
  const matt = await server.user("Matt")
  await matt.addDomain("Matt", "M")
  const tap = await matt.addTask("Fix the tap")
  await before?.(matt, tap)
  const telemetry = testTelemetry()
  const store = await realStore(matt.client, testTelemetry().logger)
  const modes = new FakeModeStore()
  const comments = new CommentsService(storeComments(store), noHistory, tap, telemetry.analytics, modes)
  return { matt, tap, store, telemetry, modes, comments }
}

describe("CommentsService", () => {
  const it = useInProcessServer()

  it("adds what's written, then empties the draft, and sends it", async ({ server }) => {
    const { matt, tap, store, telemetry, comments } = await setUp(server)

    await comments.post()
    comments.write("Rang the plumber")
    await comments.post()
    expect(comments.state).toMatchObject({ draft: "", posting: false, problem: undefined })
    await store.pull()
    const [added] = await matt.client.comments(tap.ref)
    expect(added?.body).toBe("Rang the plumber")
    expect(telemetry.tracked()).toEqual([[ANALYTICS_CODES.comment.added, { taskId: tap.id, commentId: added?.id }]])
  })

  it("edits a comment, and leaves it as it was when the edit is cancelled or changes nothing", async ({ server }) => {
    const { matt, tap, store, comments } = await setUp(server, async (who, task) => {
      await who.client.addComment(task.ref, { body: "Rang the plumbr" })
    })
    const [comment] = await matt.client.comments(tap.ref)

    comments.startEditing(comment!)
    comments.writeEdit("Something else")
    comments.cancelEditing()
    comments.startEditing(comment!)
    await comments.saveEdit(comment!)
    await store.pull()
    expect((await matt.client.comments(tap.ref))[0]?.version).toBe(1)

    comments.startEditing(comment!)
    comments.writeEdit("Rang the plumber")
    await comments.saveEdit(comment!)
    expect(comments.state.editing).toBeUndefined()
    await store.pull()
    expect(await matt.client.comments(tap.ref)).toMatchObject([{ body: "Rang the plumber", version: 2 }])
  })

  it("keeps a change made elsewhere while the comment's being edited, to another paragraph", async ({ server }) => {
    const { matt, tap, store, comments } = await setUp(server, async (who, task) => {
      await who.client.addComment(task.ref, { body: "Rang the plumber\n\nHe'll come Friday" })
    })
    const [comment] = await matt.client.comments(tap.ref)

    comments.startEditing(comment!)
    await matt.client.editComment(comment!.id, { body: "Rang the plumber at 9\n\nHe'll come Friday" })
    await store.pull()
    const changed = store.state.records?.COMMENT.get(comment!.id)
    comments.writeEdit("Rang the plumber\n\nHe'll come Friday after 2")
    await comments.saveEdit(changed!)
    await store.pull()
    expect((await matt.client.comments(tap.ref))[0]?.body).toBe("Rang the plumber at 9\n\nHe'll come Friday after 2")
  })

  it("leaves an agent's comment as written when an edit only restyles its Markdown", async ({ server }) => {
    const { matt, tap, store, comments } = await setUp(server, async (who, task) => {
      await who.client.addComment(task.ref, { body: "Options\n-------\n\n* Combi\n* System" })
    })
    const [comment] = await matt.client.comments(tap.ref)

    comments.startEditing(comment!)
    comments.writeEdit("## Options\n\n- Combi\n- System")
    await comments.saveEdit(comment!)
    expect(comments.state.editing).toBeUndefined()
    await store.pull()
    expect(await matt.client.comments(tap.ref)).toMatchObject([{ body: comment!.body, version: 1 }])
  })

  it("switches between formatted and Markdown, and remembers which", async ({ server }) => {
    const { telemetry, modes, comments } = await setUp(server)
    expect(comments.state.mode).toBe(NotesMode.RICH)

    comments.switchMode()
    expect(comments.state.mode).toBe(NotesMode.MARKDOWN)
    expect(modes.mode).toBe(NotesMode.MARKDOWN)
    expect(telemetry.tracked()).toEqual([[ANALYTICS_CODES.comment.modeSwitched, { mode: NotesMode.MARKDOWN }]])
  })

  it("deletes a comment", async ({ server }) => {
    const { matt, tap, store, telemetry, comments } = await setUp(server, async (who, task) => {
      await who.client.addComment(task.ref, { body: "Rang the plumber" })
    })
    const [comment] = await matt.client.comments(tap.ref)

    await comments.remove(comment!)
    await store.pull()
    expect(await matt.client.comments(tap.ref)).toEqual([])
    expect(telemetry.tracked().map(([code]) => code)).toEqual([ANALYTICS_CODES.comment.deleted])
  })

  it("adds a comment with no server, sending it once there is one", async ({ server }) => {
    const { matt, tap, store, comments } = await setUp(server)
    const answered = store.state.queue.length

    comments.write("Rang the plumber")
    await comments.post()
    expect(comments.state).toMatchObject({ draft: "", problem: undefined })
    expect(store.state.queue).toHaveLength(answered + 1)
    await store.pull()
    expect((await matt.client.comments(tap.ref)).map(({ body }) => body)).toEqual(["Rang the plumber"])
  })

  it("keeps the draft and says why when the change is refused", async ({ server }) => {
    const { comments } = await setUp(server)
    comments.write("x".repeat(100_001))
    await comments.post()
    expect(comments.state).toMatchObject({ draft: "x".repeat(100_001), posting: false })
    expect(comments.state.problem).toBeDefined()
  })
})
