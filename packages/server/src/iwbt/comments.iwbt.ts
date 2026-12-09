import { describe, expect } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
import { commentId, uuidv7 } from "@taxa/shared/ids"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

const MINUTE = 60 * 1000

describe("comments", () => {
  const it = useInProcessServer()

  it("records what's happened on a task, oldest first, with who said it, leaving the task as it is", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const claude = await matt.agent("Claude Code", "mdr/taxa")
    const tap = await matt.addTask("Fix the tap", { notes: "The kitchen one" })
    await matt.client.addComment(tap.ref, { body: "Rang the plumber: he'll call back Thursday." })
    server.advance(MINUTE)
    await claude.client.addComment(tap.ref, { body: "  Found the part: **15mm** compression fitting.  " })

    const comments = await matt.client.comments(tap.ref)
    expect(
      comments.map(({ author, body }) => [author.user.name, author.agent?.name, author.agentContext, body])
    ).toEqual([
      ["Matt", undefined, undefined, "Rang the plumber: he'll call back Thursday."],
      ["Matt", "Claude Code", "mdr/taxa", "Found the part: **15mm** compression fitting."]
    ])
    expect(comments[1]).toMatchObject({ taskId: tap.id, createdAt: "2026-01-05T09:01:00.000Z", version: 1 })
    expect(await matt.client.task(tap.ref)).toMatchObject({ notes: "The kitchen one", version: tap.version })
    expect(server.logs.filter(({ code }) => code === "comment.added").map(({ fields }) => fields)).toEqual([
      expect.objectContaining({ taskId: tap.id, commentId: comments[0]!.id, version: 1 }),
      expect.objectContaining({ taskId: tap.id, commentId: comments[1]!.id, version: 1 })
    ])
    expect(JSON.stringify(server.logs)).not.toContain("plumber")
  })

  it("adds a comment once, however often the request is retried", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const first = await matt.client.addComment(tap.ref, { body: "Rang the plumber" }, "key-1")
    expect(await matt.client.addComment(tap.ref, { body: "Rang the plumber" }, "key-1")).toEqual(first)
    const id = commentId(uuidv7(server.clock.now()))
    await matt.client.addComment(tap.ref, { id, body: "Bought washers" })
    await expectProblem(matt.client.addComment(tap.ref, { id, body: "Bought washers" }), ProblemType.INVALID_REQUEST)
    expect((await matt.client.comments(tap.ref)).map(({ body }) => body)).toEqual([
      "Rang the plumber",
      "Bought washers"
    ])
  })

  it("won't add an empty comment, nor one on a task someone can't see", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const anna = await server.user("Anna")
    const tap = await matt.addTask("Fix the tap")
    await expectProblem(matt.client.addComment(tap.ref, { body: "   " }), ProblemType.INVALID_REQUEST)
    await expectProblem(anna.client.addComment(tap.ref, { body: "Hello" }), ProblemType.NOT_FOUND)
    await expectProblem(anna.client.comments(tap.ref), ProblemType.NOT_FOUND)
  })

  it("lets its author edit, delete and restore it, logging each change", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const comment = await matt.client.addComment(tap.ref, { body: "Rang the plumbr" })
    server.advance(MINUTE)
    const edited = await matt.client.editComment(comment.id, { body: "Rang the plumber" }, comment.version)
    expect(edited).toMatchObject({ body: "Rang the plumber", editedAt: "2026-01-05T09:01:00.000Z", version: 2 })
    await expectProblem(
      matt.client.editComment(comment.id, { body: "Rang him" }, comment.version),
      ProblemType.VERSION_CONFLICT
    )
    expect(await matt.client.editComment(comment.id, { body: "Rang the plumber" })).toMatchObject({ version: 2 })

    const deleted = await matt.client.deleteComment(comment.id)
    expect(deleted).toMatchObject({ version: 3, deletedAt: "2026-01-05T09:01:00.000Z" })
    expect(await matt.client.comments(tap.ref)).toEqual([])
    // Edited while deleted, it stays deleted until restored.
    expect(await matt.client.editComment(comment.id, { body: "Rang him" })).toMatchObject({
      body: "Rang him",
      version: 4,
      deletedAt: "2026-01-05T09:01:00.000Z"
    })
    expect(await matt.client.comments(tap.ref)).toEqual([])
    const restored = await matt.client.restoreComment(comment.id)
    expect(restored).toMatchObject({ body: "Rang him", version: 5 })
    expect(restored.deletedAt).toBeUndefined()
    expect((await matt.client.comments(tap.ref)).map(({ body }) => body)).toEqual(["Rang him"])

    expect(
      server.logs.filter(({ code }) => code.startsWith("comment.")).map(({ code, fields }) => [code, fields["version"]])
    ).toEqual([
      ["comment.added", 1],
      ["comment.edited", 2],
      ["comment.deleted", 3],
      ["comment.edited", 4],
      ["comment.restored", 5]
    ])
    expect((await server.storedComments(tap.id))[0]!.logged).toEqual([
      { body: { to: "Rang the plumbr" } },
      { body: { from: "Rang the plumbr", to: "Rang the plumber" } },
      { deletedAt: { to: "2026-01-05T09:01:00.000Z" } },
      { body: { from: "Rang the plumber", to: "Rang him" } },
      { deletedAt: { from: "2026-01-05T09:01:00.000Z" } }
    ])
  })

  it("is its author's to change, and the person's whose agent wrote it, but no other agent's", async ({ server }) => {
    const matt = await server.user("Matt")
    const anna = await server.user("Anna")
    const claude = await matt.agent("Claude Code")
    const codex = await matt.agent("Codex")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const mine = await matt.client.addComment(tap.ref, { body: "Rang the plumber" })
    const its = await claude.client.addComment(tap.ref, { body: "Found the part" })
    await expectProblem(claude.client.editComment(mine.id, { body: "Hacked" }), ProblemType.FORBIDDEN)
    await expectProblem(codex.client.deleteComment(its.id), ProblemType.FORBIDDEN)
    await expectProblem(anna.client.deleteComment(mine.id), ProblemType.NOT_FOUND)
    expect(await claude.client.editComment(its.id, { body: "Found the part: 15mm" })).toMatchObject({ version: 2 })
    expect(await matt.client.editComment(its.id, { body: "Found the part: 15mm washer" })).toMatchObject({ version: 3 })
    await matt.client.deleteComment(its.id)
    expect((await matt.client.comments(tap.ref)).map(({ body }) => body)).toEqual(["Rang the plumber"])
  })

  it("undoes a change by the version it brought the comment to, and undoing that redoes it", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const added = await matt.client.addComment(tap.ref, { body: "Rang the plumbr" })
    const edited = await matt.client.editComment(added.id, { body: "Rang the plumber" })

    const unedited = await matt.client.undoComment(added.id, edited.version)
    expect(unedited).toMatchObject({ body: "Rang the plumbr", version: 3 })
    expect(await matt.client.undoComment(added.id, unedited.version)).toMatchObject({ body: "Rang the plumber" })
    const removed = await matt.client.undoComment(added.id, added.version)
    expect(await matt.client.comments(tap.ref)).toEqual([])
    expect(await matt.client.undoComment(added.id, removed.version)).toMatchObject({ body: "Rang the plumber" })
    expect((await matt.client.comments(tap.ref)).map(({ body }) => body)).toEqual(["Rang the plumber"])
    expect(server.logs.filter(({ code }) => code === "comment.undone")).toHaveLength(4)
  })

  it("won't undo an edit that's been changed since, nor someone else's change", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const claude = await matt.agent("Claude Code")
    const tap = await matt.addTask("Fix the tap")
    const added = await matt.client.addComment(tap.ref, { body: "Rang the plumbr" })
    const edited = await matt.client.editComment(added.id, { body: "Rang the plumber" })
    await matt.client.editComment(added.id, { body: "Rang the plumber twice" })
    await expectProblem(matt.client.undoComment(added.id, edited.version), ProblemType.VERSION_CONFLICT)
    await expectProblem(claude.client.undoComment(added.id, added.version), ProblemType.FORBIDDEN)
    await expectProblem(matt.client.undoComment(added.id, 99), ProblemType.NOT_FOUND)
  })

  it("finds a task by what its comments say, but not by a deleted one", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const plumber = await matt.addTask("Call the plumber")
    await matt.addTask("Fix the tap")
    await matt.client.addComment(plumber.ref, { body: "He'll bring a new tap on Thursday" })
    const deleted = await matt.client.addComment(plumber.ref, { body: "Quoted £80" })
    await matt.client.deleteComment(deleted.id)
    const titles = async (search: string): Promise<string[]> =>
      (await matt.client.tasks({ search })).map(({ title }) => title)
    expect(await titles("tap")).toEqual(["Fix the tap", "Call the plumber"])
    expect(await titles("plumber thursday")).toEqual(["Call the plumber"])
    expect(await titles("quoted")).toEqual([])
  })

  it("is wiped when its task is deleted for good", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const comment = await matt.client.addComment(tap.ref, { body: "Rang the plumber" }, "key-1")
    await matt.client.editComment(comment.id, { body: "Rang the plumber again" })
    await matt.client.deleteTask(tap.ref)
    await matt.client.purgeTask(tap.ref)
    expect(await server.storedComments(tap.id)).toEqual([{ body: "", logged: [{}, {}] }])
    await expectProblem(matt.client.restoreComment(comment.id), ProblemType.NOT_FOUND)
    // Its key's kept, without what was written, so a late retry isn't added again.
    const retried = await matt.addTask("Book the dentist")
    await expectProblem(matt.client.addComment(retried.ref, { body: "New" }, "key-1"), ProblemType.NOT_FOUND)
  })
})
