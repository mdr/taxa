import { Priority, TaskStatus, Horizon } from "@taxa/shared/tasks/task"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { describe, expect, it } from "vite-plus/test"
import { groupTasks } from "./list-group.ts"
import { sortTasks } from "./list-sort.ts"
import { GroupKey, SortKey } from "./list-view.ts"

const TODAY = "2026-01-05"

const tap = makeTask({ number: 10, title: "fix the tap", due: "2026-01-20", updatedAt: "2026-01-05T10:00:00.000Z" })
const passport = makeTask({
  number: 2,
  title: "Renew passport",
  status: TaskStatus.WAITING,
  tags: ["Life Admin", "Jo"],
  updatedAt: "2026-01-05T12:00:00.000Z"
})
const banjo = makeTask({
  number: 3,
  title: "Book the MOT",
  horizon: Horizon.SOMEDAY,
  due: "2026-01-06",
  priority: Priority.HIGH,
  updatedAt: "2026-01-05T09:00:00.000Z"
})
const bins = makeTask({
  number: 4,
  title: "Put the bins out",
  status: TaskStatus.IN_PROGRESS,
  tags: ["House"],
  scheduled: "2026-01-05"
})
const all = [tap, passport, banjo, bins]
const refs = (tasks: readonly { ref: string }[]): string[] => tasks.map(({ ref }) => ref)

describe("sortTasks", () => {
  it("leaves the default order as it came", () => {
    expect(refs(sortTasks(all, SortKey.DEFAULT))).toEqual(["H-10", "H-2", "H-3", "H-4"])
  })

  it("sorts by due date, those without last", () => {
    expect(refs(sortTasks(all, SortKey.DUE))).toEqual(["H-3", "H-10", "H-4", "H-2"])
  })

  it("sorts by title, whatever the case", () => {
    expect(refs(sortTasks(all, SortKey.TITLE))).toEqual(["H-3", "H-10", "H-4", "H-2"])
  })

  it("sorts by ref in numbers, not letters", () => {
    expect(refs(sortTasks(all, SortKey.REF))).toEqual(["H-2", "H-3", "H-4", "H-10"])
  })

  it("sorts by latest change first", () => {
    expect(refs(sortTasks(all, SortKey.UPDATED))[0]).toBe("H-2")
    expect(refs(sortTasks(all, SortKey.UPDATED)).at(-1)).toBe("H-3")
  })
})

describe("groupTasks", () => {
  const names = (group: GroupKey): [string, string[]][] =>
    groupTasks(all, group, TODAY).map(({ name, tasks }) => [name, refs(tasks)])

  it("makes no groups for none", () => {
    expect(groupTasks(all, GroupKey.NONE, TODAY)).toEqual([])
  })

  it("groups by status, in progress first", () => {
    expect(names(GroupKey.STATUS)).toEqual([
      ["In progress", ["H-4"]],
      ["Waiting", ["H-2"]],
      ["Open", ["H-10", "H-3"]]
    ])
  })

  it("groups by when, someday last", () => {
    expect(names(GroupKey.WHEN)).toEqual([
      ["Today", ["H-4"]],
      ["Any time", ["H-10", "H-2"]],
      ["Someday", ["H-3"]]
    ])
  })

  it("groups by first tag, alphabetically, the untagged last", () => {
    expect(names(GroupKey.TAG)).toEqual([
      ["House", ["H-4"]],
      ["Life Admin", ["H-2"]],
      ["No tag", ["H-10", "H-3"]]
    ])
  })

  it("groups by when they're due, as Deadlines does", () => {
    expect(groupTasks([banjo, tap], GroupKey.DUE, TODAY).map(({ name }) => name)).toEqual(["This week", "January"])
  })
})
