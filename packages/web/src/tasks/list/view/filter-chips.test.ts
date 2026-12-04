import { TaskStatus } from "@taxa/shared/tasks/task"
import { When } from "@taxa/shared/tasks/when"
import { describe, expect, it } from "vite-plus/test"
import { filterChips, toggled, withTagToggled } from "./filter-chips.ts"
import { DueFilter, NO_FILTER } from "./list-view.ts"

describe("filterChips", () => {
  it("has no chips for no filter", () => {
    expect(filterChips(NO_FILTER)).toEqual([])
  })

  it("has a chip for each part, each saying what the filter is without it", () => {
    const filter = {
      statuses: [TaskStatus.WAITING, TaskStatus.OPEN],
      whens: [When.SOMEDAY],
      tags: ["Life Admin"],
      untagged: true,
      due: DueFilter.OVERDUE,
      hasChecklist: true,
      repeating: true
    }
    const chips = filterChips(filter)
    expect(chips.map(({ label }) => label)).toEqual([
      "Waiting",
      "Open",
      "Someday",
      "Overdue",
      "#Life Admin",
      "No tag",
      "Has a checklist",
      "Repeating"
    ])
    expect(chips[0]?.without.statuses).toEqual([TaskStatus.OPEN])
    expect(chips[3]?.without.due).toBeUndefined()
    expect(chips[4]?.without.tags).toEqual([])
  })
})

describe("toggled", () => {
  it("adds a choice, or takes it off", () => {
    expect(toggled(["a"], "b")).toEqual(["a", "b"])
    expect(toggled(["a", "b"], "a")).toEqual(["b"])
  })
})

describe("withTagToggled", () => {
  it("matches tags whatever their case", () => {
    expect(withTagToggled(["Life Admin"], "life admin")).toEqual([])
    expect(withTagToggled([], "House")).toEqual(["House"])
  })
})
