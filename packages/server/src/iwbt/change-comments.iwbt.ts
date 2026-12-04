import { describe, expect } from "vite-plus/test"
import { ActivityType } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

describe("a comment with a change", () => {
  const it = useInProcessServer()

  it("is saved with the change, linked to the version it made, as the same person's comment", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const claude = await matt.agent("Claude Code")
    const parcel = await matt.addTask("Post the parcel")

    const done = await claude.client.changeStatus(parcel.ref, {
      status: TaskStatus.DONE,
      comment: "  Posted it; tracking 1Z999  "
    })

    expect(done).toMatchObject({ status: TaskStatus.DONE, version: parcel.version + 1 })
    expect(await matt.client.comments(parcel.ref)).toMatchObject([
      { body: "Posted it; tracking 1Z999", withVersion: done.version, author: { agent: { name: "Claude Code" } } }
    ])
    const log = await matt.client.activity(parcel.ref)
    expect(log.at(-1)).toMatchObject({ type: ActivityType.TASK_STATUS_CHANGED, version: done.version })
  })

  it("is saved as an ordinary comment when the change changes nothing", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const parcel = await matt.addTask("Post the parcel")
    const done = await matt.client.changeStatus(parcel.ref, { status: TaskStatus.DONE })

    const again = await matt.client.changeStatus(parcel.ref, { status: TaskStatus.DONE, comment: "Tracking 1Z999" })

    expect(again.version).toBe(done.version)
    expect(await matt.client.comments(parcel.ref)).toMatchObject([{ body: "Tracking 1Z999" }])
    expect((await matt.client.comments(parcel.ref))[0]).not.toHaveProperty("withVersion")
  })

  it("is not saved when the change is refused", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const parcel = await matt.addTask("Post the parcel")

    await expectProblem(
      matt.client.changeStatus(parcel.ref, { status: TaskStatus.DONE, comment: "Posted" }, parcel.version + 5),
      ProblemType.VERSION_CONFLICT
    )

    expect(await matt.client.comments(parcel.ref)).toEqual([])
    expect(await matt.client.task(parcel.ref)).toMatchObject({ status: TaskStatus.OPEN, version: parcel.version })
  })
})
