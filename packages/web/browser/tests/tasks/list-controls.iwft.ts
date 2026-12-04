import { Horizon, TaskStatus } from "@taxa/shared/tasks/task"
import { RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { test } from "../../fixtures/taxa-fixture.ts"
import type { TaskListPage } from "../../pages/TaskListPage.ts"

/** A domain with one of most things a list can be filtered by, tasks P-1 to P-6, and the list open. */
const openPersonal = async (taxa: Parameters<Parameters<typeof test>[2]>[0]["taxa"]): Promise<TaskListPage> => {
  await taxa.matt.addDomain("Personal", "P")
  await taxa.matt.addTask("Renew passport", {
    domain: "P",
    tags: ["Life Admin", "Jo"],
    checklist: ["Take a photo"],
    due: "2026-01-09"
  })
  await taxa.matt.addTask("Fix the tap", { domain: "P", tags: ["House"] })
  await taxa.matt.addTask("Sell the old drive", { domain: "P", tags: ["Life Admin"] })
  await taxa.matt.addTask("Learn the banjo", { domain: "P", horizon: Horizon.SOMEDAY })
  await taxa.matt.addTask("Put the bins out", {
    domain: "P",
    repeat: { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }
  })
  await taxa.matt.addTask("Buy a washer", { domain: "P" })
  await taxa.matt.changeStatus("P-2", TaskStatus.IN_PROGRESS)
  await taxa.matt.changeStatus("P-3", TaskStatus.WAITING, "the buyer")
  await taxa.matt.changeStatus("P-6", TaskStatus.DONE)
  return (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openDomain("Personal"))
}

test("filtering a list by status, when, deadline and more, with a chip for each", async ({ taxa }) => {
  const list = await openPersonal(taxa)
  await list.expectTasks([
    "P-2 Fix the tap",
    "P-1 Renew passport",
    "P-3 Sell the old drive",
    "P-4 Learn the banjo",
    "P-5 Put the bins out"
  ])
  await list.controls.expectFilterCount(0)

  await list.controls.filterBy("status", "Waiting")
  await list.expectTasks(["P-3 Sell the old drive"])
  await list.controls.expectChips(["Waiting"])
  await list.controls.expectFilterCount(1)
  await list.controls.expectAddressSearch("status=waiting")

  await list.controls.filterBy("status", "In progress")
  await list.expectTasks(["P-2 Fix the tap", "P-3 Sell the old drive"])
  await list.controls.removeChip("Waiting")
  await list.expectTasks(["P-2 Fix the tap"])
  await list.controls.removeChip("In progress")
  await list.controls.expectChips([])
  await list.controls.expectAddressSearch("")

  await list.controls.filterBy("when", "Someday")
  await list.expectTasks(["P-4 Learn the banjo"])
  await list.controls.clearAll()

  await list.controls.filterBy("due", "Due this week")
  await list.expectTasks(["P-1 Renew passport"])
  await list.controls.clearAll()
  await list.controls.filterBy("more", "Has a checklist")
  await list.expectTasks(["P-1 Renew passport"])
  await list.controls.filterBy("more", "Repeating")
  await list.controls.expectChips(["Has a checklist", "Repeating"])
  await list.controls.expectFilteredOut()
  await list.controls.clearAll()
  await list.controls.filterBy("more", "Repeating")
  await list.expectTasks(["P-5 Put the bins out"])
  await list.controls.openFilter()
  await list.expectAccessible()
})

test("a domain's tags are in a bar, to filter by in a click, and done tasks can be asked for", async ({ taxa }) => {
  const list = await openPersonal(taxa)
  await list.controls.expectTagBar(["Life Admin 2", "House 1", "Jo 1", "No tag 2"])
  await list.controls.toggleTag("Life Admin")
  await list.controls.expectTagPressed("Life Admin", true)
  await list.expectTasks(["P-1 Renew passport", "P-3 Sell the old drive"])
  await list.controls.expectChips(["#Life Admin"])
  await list.controls.toggleTag("No tag")
  await list.expectTasks([
    "P-1 Renew passport",
    "P-3 Sell the old drive",
    "P-4 Learn the banjo",
    "P-5 Put the bins out"
  ])
  await list.controls.toggleTag("Life Admin")
  await list.controls.toggleTag("No tag")
  await list.controls.expectChips([])

  await list.controls.filterBy("status", "Done")
  await list.expectTasks(["✓ P-6 Buy a washer"])
  await list.expectAccessible()
})

test("a list is sorted and grouped from its View menu, and lasts a reload and a link", async ({ taxa }) => {
  const list = await openPersonal(taxa)
  await list.controls.sortBy("Title")
  await list.expectTasks([
    "P-2 Fix the tap",
    "P-4 Learn the banjo",
    "P-5 Put the bins out",
    "P-1 Renew passport",
    "P-3 Sell the old drive"
  ])
  await list.controls.sortBy("Ref")
  await list.expectTasks([
    "P-1 Renew passport",
    "P-2 Fix the tap",
    "P-3 Sell the old drive",
    "P-4 Learn the banjo",
    "P-5 Put the bins out"
  ])

  await list.controls.groupBy("Status")
  await list.expectGroups([
    ["In progress", ["P-2 Fix the tap"]],
    ["Waiting", ["P-3 Sell the old drive"]],
    ["Open", ["P-1 Renew passport", "P-4 Learn the banjo", "P-5 Put the bins out"]]
  ])
  await list.controls.expectAddressSearch("sort=ref&group=status")
  await list.controls.reload()
  await list.expectGroups([
    ["In progress", ["P-2 Fix the tap"]],
    ["Waiting", ["P-3 Sell the old drive"]],
    ["Open", ["P-1 Renew passport", "P-4 Learn the banjo", "P-5 Put the bins out"]]
  ])
  await list.controls.openView()
  await list.expectAccessible()
  await list.controls.closeMenu()

  await list.controls.groupBy("When")
  await list.expectGroups([
    ["Today", ["P-5 Put the bins out"]],
    ["Any time", ["P-1 Renew passport", "P-2 Fix the tap", "P-3 Sell the old drive"]],
    ["Someday", ["P-4 Learn the banjo"]]
  ])
  await list.controls.groupBy("Tag")
  await list.expectGroups([
    ["House", ["P-2 Fix the tap"]],
    ["Life Admin", ["P-1 Renew passport", "P-3 Sell the old drive"]],
    ["No tag", ["P-4 Learn the banjo", "P-5 Put the bins out"]]
  ])
  await list.controls.groupBy("None")
  await list.controls.sortBy("Taxa's order")
  await list.controls.expectAddressSearch("")
})

test("Deadlines is grouped by due date until it's told otherwise", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Book the MOT", { domain: "H", due: "2026-01-09" })
  await taxa.matt.addTask("Send the form", { domain: "H", due: "2026-01-14", tags: ["Admin"] })
  const deadlines = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openDeadlines())
  await deadlines.controls.groupBy("None")
  await deadlines.expectTasks(["H-1 Book the MOT", "H-2 Send the form"])
  await deadlines.controls.expectAddressSearch("group=none")
  await deadlines.controls.groupBy("Due date")
  await deadlines.expectGroups([
    ["This week", ["H-1 Book the MOT"]],
    ["Next week", ["H-2 Send the form"]]
  ])
  await deadlines.controls.filterBy("tag", "Admin")
  await deadlines.expectGroups([["Next week", ["H-2 Send the form"]]])
})
