import { Horizon, TaskStatus } from "@taxa/shared/tasks/task"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { checklistItemId } from "@taxa/shared/ids"
import { When } from "@taxa/shared/tasks/when"
import { RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { describe, expect, it } from "vite-plus/test"
import { filterTasks, tagCounts, wantsFinished } from "./list-filter.ts"
import { DueFilter, NO_FILTER } from "./list-view.ts"

const TODAY = "2026-01-05"

const tap = makeTask({ number: 1, title: "Fix the tap", tags: ["House"], due: "2026-01-02" })
const passport = makeTask({
  number: 2,
  title: "Renew passport",
  status: TaskStatus.WAITING,
  tags: ["Life Admin", "Jo"],
  checklist: [{ id: checklistItemId("0190a1b2-0000-7000-8000-00000000000a"), text: "Photo", done: false }],
  due: "2026-01-09"
})
const banjo = makeTask({ number: 3, title: "Learn the banjo", horizon: Horizon.SOMEDAY, due: "2026-02-01" })
const bins = makeTask({
  number: 4,
  title: "Put the bins out",
  status: TaskStatus.IN_PROGRESS,
  scheduled: "2026-01-05",
  repeat: { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE, starts: "2026-01-05" }
})
const all = [tap, passport, banjo, bins]

const titles = (filter: Partial<typeof NO_FILTER>): string[] =>
  filterTasks(all, { ...NO_FILTER, ...filter }, TODAY).map(({ title }) => title)

describe("filterTasks", () => {
  it("keeps everything with no filter", () => {
    expect(titles({})).toHaveLength(4)
  })

  it("keeps the statuses chosen", () => {
    expect(titles({ statuses: [TaskStatus.WAITING, TaskStatus.IN_PROGRESS] })).toEqual([
      "Renew passport",
      "Put the bins out"
    ])
  })

  it("keeps the Whens chosen, someday included", () => {
    expect(titles({ whens: [When.SOMEDAY] })).toEqual(["Learn the banjo"])
    expect(titles({ whens: [When.TODAY, When.ANY_TIME] })).toEqual([
      "Fix the tap",
      "Renew passport",
      "Put the bins out"
    ])
  })

  it("keeps tasks with any tag chosen, in any case, or with none", () => {
    expect(titles({ tags: ["life admin"] })).toEqual(["Renew passport"])
    expect(titles({ tags: ["House", "Jo"] })).toEqual(["Fix the tap", "Renew passport"])
    expect(titles({ untagged: true })).toEqual(["Learn the banjo", "Put the bins out"])
    expect(titles({ untagged: true, tags: ["House"] })).toEqual(["Fix the tap", "Learn the banjo", "Put the bins out"])
  })

  it("keeps deadlines overdue, this week's, or any", () => {
    expect(titles({ due: DueFilter.OVERDUE })).toEqual(["Fix the tap"])
    expect(titles({ due: DueFilter.THIS_WEEK })).toEqual(["Renew passport"])
    expect(titles({ due: DueFilter.ANY })).toEqual(["Fix the tap", "Renew passport", "Learn the banjo"])
  })

  it("keeps those with a checklist, or repeating", () => {
    expect(titles({ hasChecklist: true })).toEqual(["Renew passport"])
    expect(titles({ repeating: true })).toEqual(["Put the bins out"])
  })

  it("keeps only tasks that pass every part", () => {
    expect(titles({ statuses: [TaskStatus.WAITING], due: DueFilter.OVERDUE })).toEqual([])
    expect(titles({ statuses: [TaskStatus.WAITING], due: DueFilter.THIS_WEEK })).toEqual(["Renew passport"])
  })
})

describe("wantsFinished", () => {
  it("is whether done or cancelled tasks are asked for", () => {
    expect(wantsFinished({ ...NO_FILTER, statuses: [TaskStatus.OPEN] })).toBe(false)
    expect(wantsFinished({ ...NO_FILTER, statuses: [TaskStatus.OPEN, TaskStatus.CANCELLED] })).toBe(true)
  })
})

describe("tagCounts", () => {
  it("counts each tag, case aside, most used first, and the tasks without one", () => {
    const more = makeTask({ number: 5, tags: ["life admin"] })
    expect(tagCounts([...all, more])).toEqual({
      tags: [
        { name: "Life Admin", count: 2 },
        { name: "House", count: 1 },
        { name: "Jo", count: 1 }
      ],
      untagged: 2
    })
  })

  it("leaves out the tag a list is made of", () => {
    expect(tagCounts(all, "life admin").tags.map(({ name }) => name)).toEqual(["House", "Jo"])
  })
})
