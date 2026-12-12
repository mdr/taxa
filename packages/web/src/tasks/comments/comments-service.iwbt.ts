import { describe, expect } from "vite-plus/test"
import { useInProcessServer } from "../../../../server/src/test-support/use-in-process-server.ts"
import { ANALYTICS_CODES } from "../../telemetry/codes.ts"
import { testTelemetry } from "../../test-support/test-telemetry.ts"
import { NotesMode } from "../../notes/notes-mode.ts"
import { FakeModeStore } from "../../test-support/fake-mode-store.ts"
import { CommentsService, type CommentHistory, type CommentsApi } from "./comments-service.ts"

/** A history that only makes each change, as the tab's would, without noting it. */
const noHistory: CommentHistory = { changeComment: ({ make }) => make() }

describe("CommentsService", () => {
  const it = useInProcessServer()

  it("adds what's written, then empties the draft", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const telemetry = testTelemetry()
    let refreshed = 0
    const comments = new CommentsService(
      matt.client,
      noHistory,
      tap,
      () => {
        refreshed++
        return Promise.resolve()
      },
      telemetry.analytics,
      new FakeModeStore()
    )

    await comments.post()
    expect(refreshed).toBe(0)
    comments.write("Rang the plumber")
    await comments.post()
    expect(comments.state).toMatchObject({ draft: "", posting: false, problem: undefined })
    const [added] = await matt.client.comments(tap.ref)
    expect(added?.body).toBe("Rang the plumber")
    expect(refreshed).toBe(1)
    expect(telemetry.tracked()).toEqual([[ANALYTICS_CODES.comment.added, { taskId: tap.id, commentId: added?.id }]])
  })

  it("edits a comment, and leaves it as it was when the edit is cancelled or changes nothing", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const comment = await matt.client.addComment(tap.ref, { body: "Rang the plumbr" })
    const comments = new CommentsService(
      matt.client,
      noHistory,
      tap,
      () => Promise.resolve(),
      testTelemetry().analytics,
      new FakeModeStore()
    )

    comments.startEditing(comment)
    comments.writeEdit("Something else")
    comments.cancelEditing()
    comments.startEditing(comment)
    await comments.saveEdit(comment)
    expect((await matt.client.comments(tap.ref))[0]?.version).toBe(1)

    comments.startEditing(comment)
    comments.writeEdit("Rang the plumber")
    await comments.saveEdit(comment)
    expect(comments.state.editing).toBeUndefined()
    expect(await matt.client.comments(tap.ref)).toMatchObject([{ body: "Rang the plumber", version: 2 }])
  })

  it("leaves an agent's comment as written when an edit only restyles its Markdown", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Research boilers")
    const comment = await matt.client.addComment(tap.ref, { body: "Options\n-------\n\n* Combi\n* System" })
    const comments = new CommentsService(
      matt.client,
      noHistory,
      tap,
      () => Promise.resolve(),
      testTelemetry().analytics,
      new FakeModeStore()
    )

    comments.startEditing(comment)
    comments.writeEdit("## Options\n\n- Combi\n- System")
    await comments.saveEdit(comment)
    expect(comments.state.editing).toBeUndefined()
    expect(await matt.client.comments(tap.ref)).toMatchObject([{ body: comment.body, version: 1 }])
  })

  it("switches between formatted and Markdown, and remembers which", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const modes = new FakeModeStore()
    const telemetry = testTelemetry()
    const comments = new CommentsService(
      matt.client,
      noHistory,
      tap,
      () => Promise.resolve(),
      telemetry.analytics,
      modes
    )
    expect(comments.state.mode).toBe(NotesMode.RICH)

    comments.switchMode()
    expect(comments.state.mode).toBe(NotesMode.MARKDOWN)
    expect(modes.mode).toBe(NotesMode.MARKDOWN)
    expect(telemetry.tracked()).toEqual([[ANALYTICS_CODES.comment.modeSwitched, { mode: NotesMode.MARKDOWN }]])
  })

  it("says so when the comment changed since it was shown, and keeps the edit", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const comment = await matt.client.addComment(tap.ref, { body: "Rang the plumber" })
    await matt.client.editComment(comment.id, { body: "Rang the plumber twice" })
    const comments = new CommentsService(
      matt.client,
      noHistory,
      tap,
      () => Promise.resolve(),
      testTelemetry().analytics,
      new FakeModeStore()
    )
    comments.startEditing(comment)
    comments.writeEdit("Rang him")
    await comments.saveEdit(comment)
    expect(comments.state.editing).toEqual({ id: comment.id, body: "Rang him" })
    expect(comments.state.problem).toMatch(/changed since/)
  })

  it("deletes a comment", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const comment = await matt.client.addComment(tap.ref, { body: "Rang the plumber" })
    const telemetry = testTelemetry()
    const comments = new CommentsService(
      matt.client,
      noHistory,
      tap,
      () => Promise.resolve(),
      telemetry.analytics,
      new FakeModeStore()
    )
    await comments.remove(comment)
    expect(await matt.client.comments(tap.ref)).toEqual([])
    expect(telemetry.tracked().map(([code]) => code)).toEqual([ANALYTICS_CODES.comment.deleted])
  })

  it("keeps the draft and says why when the server can't be reached", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const unreachable = (): Promise<never> => Promise.reject(new TypeError("Failed to fetch"))
    const api: CommentsApi = {
      addComment: unreachable,
      editComment: unreachable,
      deleteComment: unreachable
    }
    const comments = new CommentsService(
      api,
      noHistory,
      tap,
      () => Promise.resolve(),
      testTelemetry().analytics,
      new FakeModeStore()
    )
    comments.write("Rang the plumber")
    await comments.post()
    expect(comments.state).toMatchObject({
      draft: "Rang the plumber",
      posting: false,
      problem: "Can't reach the server. Check your connection and try again."
    })
  })
})
