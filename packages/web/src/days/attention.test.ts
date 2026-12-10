import { Horizon, Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { describe, expect, it } from "vite-plus/test"
import { needingAttention } from "./attention.ts"

const TODAY = "2026-01-05"

describe("needingAttention", () => {
  it("finds what's urgent and lined up for soon, leaving deadlines to their own box", () => {
    const tasks = [
      makeTask({ number: 1, title: "Urgent, soon", horizon: Horizon.SOON, priority: Priority.URGENT }),
      makeTask({ number: 2, title: "Overdue", due: "2026-01-04" }),
      makeTask({ number: 3, title: "Urgent, any time", priority: Priority.URGENT }),
      makeTask({ number: 4, title: "Soon, not urgent", horizon: Horizon.SOON }),
      makeTask({
        number: 5,
        title: "Urgent, soon, waiting",
        horizon: Horizon.SOON,
        priority: Priority.URGENT,
        status: TaskStatus.WAITING
      })
    ]
    const { asking, urgent } = needingAttention(tasks, TODAY, new Set())
    expect(asking).toEqual([])
    expect(urgent.map(({ task, reason }) => [task.title, reason])).toEqual([["Urgent, soon", "Soon · urgent"]])
  })

  it("asks of those back from hiding, longest back first, but not one with a day or one Deadlines offers", () => {
    const deadline = makeTask({ number: 6, title: "Back, due tomorrow", start: "2026-01-02", due: "2026-01-06" })
    const tasks = [
      makeTask({ number: 1, title: "Back today", horizon: Horizon.SOMEDAY, start: TODAY }),
      makeTask({
        number: 2,
        title: "Back since Friday",
        start: "2026-01-02",
        priority: Priority.URGENT,
        horizon: Horizon.SOON
      }),
      makeTask({ number: 3, title: "Still hidden", horizon: Horizon.SOMEDAY, start: "2026-01-06" }),
      makeTask({ number: 4, title: "Back, scheduled", start: "2026-01-02", scheduled: "2026-01-07" }),
      makeTask({ number: 5, title: "Back, waiting", start: "2026-01-02", status: TaskStatus.WAITING }),
      deadline
    ]
    const { asking, urgent } = needingAttention(tasks, TODAY, new Set([deadline.id]))
    expect(asking.map(({ task, reason }) => [task.title, reason])).toEqual([
      ["Back since Friday", "Back from hiding since Fri 2 Jan"],
      ["Back today", "Back from hiding today"]
    ])
    expect(urgent).toEqual([])
  })
})
