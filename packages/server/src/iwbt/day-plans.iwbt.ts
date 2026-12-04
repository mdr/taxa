import { describe, expect } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
import { CoreOp } from "@taxa/shared/kinds/kind"
import { DAY_PLAN_SERVER_KIND } from "../days/day-plan-server-kind.ts"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

describe("day plans", () => {
  const it = useInProcessServer()

  it("put today's tasks in your order, those not placed coming after", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap", { scheduled: "2026-01-05" })
    const quote = await matt.addTask("Send the quote", { scheduled: "2026-01-04" })
    await matt.addTask("Book the MOT", { scheduled: "2026-01-05" })
    expect(await matt.client.dayPlan("2026-01-05")).toEqual({ date: "2026-01-05", taskIds: [], version: 0 })

    const plan = await matt.client.setDayPlan("2026-01-05", { taskIds: [quote.id, tap.id, quote.id] })
    expect(plan).toEqual({ date: "2026-01-05", taskIds: [quote.id, tap.id], version: 1 })
    expect(await matt.client.dayPlan("2026-01-05")).toEqual(plan)
    const today = await matt.client.tasks({ when: "TODAY" })
    expect(today.map(({ title }) => title)).toEqual(["Send the quote", "Fix the tap", "Book the MOT"])

    await matt.client.setDayPlan("2026-01-05", { taskIds: [tap.id] })
    expect((await matt.client.dayPlan("2026-01-05")).taskIds).toEqual([tap.id])
  })

  it("keep only your own tasks, and each person's plan to themselves", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const jo = await server.user("Jo")
    await jo.addDomain("Jo", "J")
    const tap = await matt.addTask("Fix the tap", { scheduled: "2026-01-05" })
    const hers = await jo.addTask("Jo's own", { scheduled: "2026-01-05" })
    expect((await matt.client.setDayPlan("2026-01-05", { taskIds: [hers.id, tap.id] })).taskIds).toEqual([tap.id])
    expect((await jo.client.dayPlan("2026-01-05")).taskIds).toEqual([])
    await expectProblem(matt.client.dayPlan("tomorrow"), ProblemType.INVALID_REQUEST)
  })

  it("keep both of two moves made at once from the same order, each changing only its task's place", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const [tap, quote, mot] = await Promise.all(
      ["Fix the tap", "Send the quote", "Book the MOT"].map((title) => matt.addTask(title, { scheduled: "2026-01-05" }))
    )
    const plan = await matt.client.setDayPlan("2026-01-05", { taskIds: [tap!.id, quote!.id, mot!.id] })

    // Two devices, each having seen that order: one moves the MOT first, the other the tap after the quote.
    await matt.client.moveInDayPlan("2026-01-05", { task: mot!.id })
    const both = await matt.client.moveInDayPlan("2026-01-05", { task: tap!.id, after: quote!.id })
    expect(both).toEqual({ date: "2026-01-05", taskIds: [mot!.id, quote!.id, tap!.id], version: plan.version + 2 })

    // Moving after a task that isn't in the plan puts it last; one that isn't joins it.
    const extra = await matt.addTask("Ring the bank", { scheduled: "2026-01-05" })
    expect((await matt.client.moveInDayPlan("2026-01-05", { task: mot!.id, after: extra.id })).taskIds).toEqual([
      quote!.id,
      tap!.id,
      mot!.id
    ])
    expect((await matt.client.moveInDayPlan("2026-01-05", { task: extra.id })).taskIds[0]).toBe(extra.id)
    await expectProblem(
      matt.client.moveInDayPlan("2026-01-05", { task: quote!.id }, plan.version),
      ProblemType.VERSION_CONFLICT
    )
  })

  it("can't be undone or deleted, and move only tasks you can see", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const jo = await server.user("Jo")
    await jo.addDomain("Jo", "J")
    const hers = await jo.addTask("Jo's own", { scheduled: "2026-01-05" })
    await expectProblem(matt.client.moveInDayPlan("2026-01-05", { task: hers.id }), ProblemType.NOT_FOUND)
    const op = { id: undefined, record: "2026-01-05", request: { version: 1 }, ifMatch: undefined, seen: undefined }
    await expect(server.apply(matt, DAY_PLAN_SERVER_KIND, { ...op, type: CoreOp.UNDO })).rejects.toThrow(
      "can't be deleted, restored or undone"
    )
    await expect(server.apply(matt, DAY_PLAN_SERVER_KIND, { ...op, type: CoreOp.DELETE })).rejects.toThrow(
      "can't be deleted, restored or undone"
    )
  })
})
