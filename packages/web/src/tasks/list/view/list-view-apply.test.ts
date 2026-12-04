import { TaskStatus } from "@taxa/shared/tasks/task"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { describe, expect, it } from "vite-plus/test"
import { applyView } from "./list-view-apply.ts"
import { GroupKey, NO_FILTER, SortKey, type ListView } from "./list-view.ts"

const tap = makeTask({ number: 1, title: "Fix the tap" })
const boiler = makeTask({ number: 2, title: "Bleed the boiler", status: TaskStatus.WAITING })
const washer = makeTask({ number: 3, title: "Buy a washer", status: TaskStatus.DONE })
const view = (change: Partial<ListView["filter"]>, sort = SortKey.DEFAULT): ListView => ({
  filter: { ...NO_FILTER, ...change },
  sort,
  group: GroupKey.NONE
})
const titles = (tasks: readonly { title: string }[] | undefined): string[] | undefined =>
  tasks?.map((task) => task.title)

describe("applyView", () => {
  it("keeps finished tasks apart unless asked for", () => {
    const viewed = applyView([tap, boiler], [washer], view({}), "2026-01-05")
    expect(titles(viewed.open)).toEqual(["Fix the tap", "Bleed the boiler"])
    expect(titles(viewed.finished)).toEqual(["Buy a washer"])
  })

  it("filters both, so a status leaves the finished ones out", () => {
    const viewed = applyView([tap, boiler], [washer], view({ statuses: [TaskStatus.WAITING] }), "2026-01-05")
    expect(titles(viewed.open)).toEqual(["Bleed the boiler"])
    expect(viewed.finished).toEqual([])
  })

  it("lists finished tasks with the rest when asked for, sorted together", () => {
    const viewed = applyView(
      [tap, boiler],
      [washer],
      view({ statuses: [TaskStatus.OPEN, TaskStatus.DONE] }, SortKey.TITLE),
      "2026-01-05"
    )
    expect(titles(viewed.open)).toEqual(["Buy a washer", "Fix the tap"])
    expect(viewed.finished).toEqual([])
  })

  it("waits for the list to load", () => {
    expect(applyView(undefined, [], view({}), "2026-01-05").open).toBeUndefined()
  })
})
