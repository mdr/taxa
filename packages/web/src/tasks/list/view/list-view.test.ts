import { TaskStatus } from "@taxa/shared/tasks/task"
import { When } from "@taxa/shared/tasks/when"
import { describe, expect, it } from "vite-plus/test"
import { DueFilter, GroupKey, isFiltering, listViewSearch, NO_FILTER, parseListView, SortKey } from "./list-view.ts"

describe("parseListView", () => {
  it("is the list as it comes with nothing in the address", () => {
    expect(parseListView("", false)).toEqual({ filter: NO_FILTER, sort: SortKey.DEFAULT, group: GroupKey.NONE })
    expect(parseListView("", true).group).toBe(GroupKey.DUE)
  })

  it("reads each part of the filter, the sort and the group", () => {
    const view = parseListView(
      "status=in-progress,waiting&when=someday&tag=Life%20Admin,House&untagged=1&due=week&checklist=1&repeating=1&sort=title&group=status",
      false
    )
    expect(view).toEqual({
      filter: {
        statuses: [TaskStatus.IN_PROGRESS, TaskStatus.WAITING],
        whens: [When.SOMEDAY],
        tags: ["Life Admin", "House"],
        untagged: true,
        due: DueFilter.THIS_WEEK,
        hasChecklist: true,
        repeating: true
      },
      sort: SortKey.TITLE,
      group: GroupKey.STATUS
    })
  })

  it("ignores what it doesn't know", () => {
    const view = parseListView("status=nonsense,done&sort=random&group=&due=never", false)
    expect(view.filter.statuses).toEqual([TaskStatus.DONE])
    expect(view.filter.due).toBeUndefined()
    expect(view.sort).toBe(SortKey.DEFAULT)
    expect(view.group).toBe(GroupKey.NONE)
  })
})

describe("listViewSearch", () => {
  it("says nothing for a list as it comes", () => {
    expect(listViewSearch({ filter: NO_FILTER, sort: SortKey.DEFAULT, group: GroupKey.NONE }, false)).toBe("")
    expect(listViewSearch({ filter: NO_FILTER, sort: SortKey.DEFAULT, group: GroupKey.DUE }, true)).toBe("")
  })

  it("says only what differs, and reads back as it was", () => {
    const view = parseListView("status=open,done&tag=Life%20Admin&due=overdue&sort=updated&group=tag", false)
    expect(listViewSearch(view, false)).toBe("status=open%2Cdone&tag=Life+Admin&due=overdue&sort=updated&group=tag")
    expect(parseListView(listViewSearch(view, false), false)).toEqual(view)
  })

  it("keeps no grouping on Deadlines, which groups by due date unless told not to", () => {
    const view = parseListView("group=none", true)
    expect(view.group).toBe(GroupKey.NONE)
    expect(listViewSearch(view, true)).toBe("group=none")
  })
})

describe("isFiltering", () => {
  it("is whether anything narrows the list", () => {
    expect(isFiltering(NO_FILTER)).toBe(false)
    expect(isFiltering({ ...NO_FILTER, repeating: true })).toBe(true)
    expect(isFiltering({ ...NO_FILTER, untagged: true })).toBe(true)
  })
})
