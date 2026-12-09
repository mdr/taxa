import { describe, expect } from "vite-plus/test"
import { ActivityType } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

describe("undo", () => {
  const it = useInProcessServer()

  it("takes back any change by the version it brought the task to, and undoing that redoes it", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap")
    const filed = await matt.client.updateTask(tap.ref, { set: { inbox: false, priority: Priority.HIGH } })
    const done = await matt.client.changeStatus(filed.ref, { status: TaskStatus.DONE })

    const undone = await matt.client.undoTask(tap.id, done.version)
    expect(undone).toMatchObject({ status: TaskStatus.OPEN, version: 4 })
    expect(undone.completedAt).toBeUndefined()
    const refiled = await matt.client.undoTask(tap.id, filed.version)
    expect(refiled).toMatchObject({ ref: "H-1", inbox: true, priority: Priority.NORMAL })
    const redone = await matt.client.undoTask(tap.id, undone.version)
    expect(redone).toMatchObject({ status: TaskStatus.DONE })

    const log = await matt.client.activity(tap.id)
    expect(log.map(({ type, version, undoesVersion }) => [type, version, undoesVersion])).toEqual([
      [ActivityType.TASK_CREATED, 1, undefined],
      [ActivityType.TASK_UPDATED, 2, undefined],
      [ActivityType.TASK_STATUS_CHANGED, 3, undefined],
      [ActivityType.TASK_UPDATED, 4, 3],
      [ActivityType.TASK_UPDATED, 5, 2],
      [ActivityType.TASK_UPDATED, 6, 4]
    ])
  })

  it("takes back a task added by mistake, not even leaving it in the bin, and redoes it", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const oops = await matt.addTask("Fix the tpa")
    const deleted = await matt.client.undoTask(oops.id, oops.version)
    expect(deleted.deletedAt).toBeDefined()
    expect(await matt.client.tasks({})).toEqual([])
    expect(await matt.client.tasks({ deleted: "true" })).toEqual([])
    const restored = await matt.client.undoTask(oops.id, deleted.version)
    expect(restored.deletedAt).toBeUndefined()
    const again = await matt.client.undoTask(oops.id, restored.version)
    expect(again.deletedAt).toBeDefined()
    expect(await matt.client.tasks({ deleted: "true" })).toEqual([])
  })

  it("won't take back a task added once someone else has changed it, nor one brought back by a redo", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const claude = await matt.agent("Claude Code")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    await matt.client.updateTask(tap.id, { set: { priority: Priority.HIGH } })
    const undone = await matt.client.undoTask(tap.id, tap.version)
    const redone = await matt.client.undoTask(tap.id, undone.version)

    await claude.client.updateTask(tap.id, { set: { notes: "Washer size 22mm" } })
    await matt.client.updateTask(tap.id, { set: { priority: Priority.LOW } })
    for (const version of [tap.version, redone.version]) {
      const refused = await expectProblem(matt.client.undoTask(tap.id, version), ProblemType.VERSION_CONFLICT)
      expect(refused.message).toBe(
        "Can't undo that: Claude Code for Matt changed H-1 since, and undoing it would lose their change. Delete it instead."
      )
    }
    expect((await matt.client.task(tap.id)).notes).toBe("Washer size 22mm")
  })

  it("won't take back a task added once someone else has commented on it", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const claude = await matt.agent("Claude Code")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    await claude.client.addComment(tap.id, { body: "Washer size 22mm" })

    const refused = await expectProblem(matt.client.undoTask(tap.id, tap.version), ProblemType.VERSION_CONFLICT)
    expect(refused.message).toBe(
      "Can't undo that: Claude Code for Matt commented on H-1 since, and undoing it would lose that. Delete it instead."
    )
    expect((await matt.client.comments(tap.id)).map(({ body }) => body)).toEqual(["Washer size 22mm"])
  })

  it("won't put back a follow-on link that would now make a loop", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const disks = await matt.addTask("Buy disks", { domain: "H" })
    const photos = await matt.addTask("Copy the photos", { domain: "H", followsOn: disks.ref })
    const other = await matt.addTask("Clear the shed", { domain: "H" })
    const moved = await matt.client.updateTask(photos.id, { set: { followsOn: other.ref } })
    await matt.client.updateTask(disks.id, { set: { followsOn: photos.ref } })

    await expectProblem(matt.client.undoTask(photos.id, moved.version), ProblemType.VERSION_CONFLICT)
    expect((await matt.client.task(photos.id)).followsOnId).toBe(other.id)
  })

  it("puts a deleted task back in the bin, undoing restoring it", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    await matt.client.deleteTask(tap.ref)
    const restored = await matt.client.restoreTask(tap.ref)
    await matt.client.undoTask(tap.id, restored.version)
    expect((await matt.client.tasks({ deleted: "true" })).map(({ title }) => title)).toEqual(["Fix the tap"])
  })

  it("undoes an agent's change, and won't undo what's been changed since", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const claude = await matt.agent("Claude Code")
    const tap = await matt.addTask("Fix the tap")
    const byClaude = await claude.client.updateTask(tap.id, {
      set: { priority: Priority.URGENT, title: "FIX THE TAP" }
    })
    await matt.client.updateTask(tap.id, { set: { priority: Priority.LOW } })
    const refused = await expectProblem(matt.client.undoTask(tap.id, byClaude.version), ProblemType.VERSION_CONFLICT)
    expect(refused.message).toBe("Can't undo that: you changed M-1's priority since. Undo that first.")
    await expectProblem(matt.client.undoTask(tap.id, 99), ProblemType.NOT_FOUND)
  })

  it("says who changed what an undo or redo would put back, and what they changed", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const claude = await matt.agent("Claude Code", "mdr/taxa")
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    const renamed = await matt.client.updateTask(tap.id, {
      set: { title: "Fix the kitchen tap", priority: Priority.HIGH }
    })
    await claude.client.updateTask(tap.id, { set: { title: "Fix the kitchen tap today", due: "2026-01-09" } })

    const undoing = await expectProblem(matt.client.undoTask(tap.id, renamed.version), ProblemType.VERSION_CONFLICT)
    expect(undoing.message).toBe(
      "Can't undo that: Claude Code for Matt (mdr/taxa) changed H-1's title since, and undoing it would overwrite their change."
    )

    // Undone before Claude's change, then redone after it.
    const bins = await matt.addTask("Put the bins out", { domain: "H" })
    const urgent = await matt.client.updateTask(bins.id, { set: { priority: Priority.URGENT, notes: "Blue bin" } })
    const undone = await matt.client.undoTask(bins.id, urgent.version)
    await claude.client.updateTask(bins.id, { set: { notes: "Green bin" } })
    const redoing = await expectProblem(matt.client.undoTask(bins.id, undone.version), ProblemType.VERSION_CONFLICT)
    expect(redoing.message).toBe(
      "Can't redo that: Claude Code for Matt (mdr/taxa) changed H-2's notes since, and redoing it would overwrite their change."
    )
  })

  it("says who changed a comment an undo would put back", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const claude = await matt.agent("Claude Code")
    await matt.addTask("Fix the tap", { domain: "H" })
    const comment = await claude.client.addComment("H-1", { body: "Rang the plumbr" })
    const fixed = await claude.client.editComment(comment.id, { body: "Rang the plumber" })
    await matt.client.editComment(comment.id, { body: "Rang the plumber: Tuesday" })
    const refused = await expectProblem(
      claude.client.undoComment(comment.id, fixed.version),
      ProblemType.VERSION_CONFLICT
    )
    expect(refused.message).toBe(
      "Can't undo that: Matt changed that comment since, and undoing it would overwrite their change."
    )
  })
})
