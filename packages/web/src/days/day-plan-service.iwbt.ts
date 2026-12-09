import { describe, expect } from "vite-plus/test"
import { inPlanOrder } from "@taxa/shared/days/day-plan"
import type { TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { Task } from "@taxa/shared/tasks/task"
import type { TestUser } from "../../../server/src/test-support/test-user.ts"
import { useInProcessServer } from "../../../server/src/test-support/use-in-process-server.ts"
import type { StoreService } from "../store/store-service.ts"
import { realStore } from "../test-support/real-store.ts"
import { testTelemetry } from "../test-support/test-telemetry.ts"
import { DayPlanService, storeDayPlans } from "./day-plan-service.ts"

const TODAY = "2026-01-05"

/** A device's page planning the day: its own copy, and today's tasks in the plan's order from it, as its lists work them out. */
const planOn = async (matt: TestUser): Promise<{ store: StoreService; plan: DayPlanService; refresh: () => void }> => {
  const store = await realStore(matt.client, testTelemetry().logger)
  const plan = new DayPlanService(
    storeDayPlans(store),
    { change: (task) => Promise.resolve(task) },
    testTelemetry().analytics,
    TODAY,
    () => Promise.resolve()
  )
  const refresh = (): void => {
    const records = store.state.records!
    const today = [...records[KindName.TASK].values()].filter(({ scheduled }) => scheduled === TODAY)
    const planned = [...records[KindName.DAY_PLAN].values()].find(({ date }) => date === TODAY)?.taskIds ?? []
    plan.showToday(inPlanOrder(today, planned))
  }
  refresh()
  return { store, plan, refresh }
}

const titles = (plan: DayPlanService): string[] => (plan.state.entries ?? []).map(({ task }) => task.title)

describe("DayPlanService", () => {
  const it = useInProcessServer()

  it("keeps the order shown, when tasks today had never been put in order", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const a = await matt.addTask("a", { domain: "H", scheduled: TODAY })
    for (const title of ["b", "c"]) await matt.addTask(title, { domain: "H", scheduled: TODAY })
    const { store, plan, refresh } = await planOn(matt)

    plan.move(a.id, 2)
    await plan.saved()
    await store.pull()
    refresh()

    expect(titles(plan)).toEqual(["b", "c", "a"])
  })

  it("keeps moves made at once on two devices, each moving its own task, and shows both on each", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tasks: Task[] = []
    for (const title of ["a", "b", "c", "d"]) tasks.push(await matt.addTask(title, { domain: "H", scheduled: TODAY }))
    const [a, b, c, d] = tasks.map(({ id }) => id) as [TaskId, TaskId, TaskId, TaskId]
    await matt.client.setDayPlan(TODAY, { taskIds: [a, b, c, d] })
    const phone = await planOn(matt)
    const laptop = await planOn(matt)
    expect(titles(phone.plan)).toEqual(["a", "b", "c", "d"])

    phone.plan.move(b, 0)
    laptop.plan.move(d, 2)
    await Promise.all([phone.plan.saved(), laptop.plan.saved()])
    await phone.store.pull()
    await laptop.store.pull()
    await phone.store.pull()
    phone.refresh()
    laptop.refresh()

    expect((await matt.client.dayPlan(TODAY)).taskIds).toEqual([b, a, d, c])
    expect([titles(phone.plan), titles(laptop.plan)]).toEqual([
      ["b", "a", "d", "c"],
      ["b", "a", "d", "c"]
    ])
  })
})
