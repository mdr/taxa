import { Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { expect } from "@playwright/test"
import { test } from "../fixtures/taxa-fixture.ts"
import { taskPropertiesTestIds } from "../../src/tasks/detail/TaskPropertiesTestIds.ts"
import { activityListTestIds } from "../../src/tasks/detail/ActivityListTestIds.ts"
import { commentCardTestIds } from "../../src/tasks/comments/CommentCardTestIds.ts"

test("what an agent changes shows at once, in a list and on its task's page", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const list = await (await taxa.openTab("Matt")).openInbox()
  await list.sidebar.openDomain("Home")
  await list.expectTasks(["H-1 Fix the tap"])

  const claude = await taxa.matt.agent("Claude Code")
  await claude.changeTask("H-1", { title: "Fix the kitchen tap" })
  await claude.addTask("Bleed the radiators", { domain: "H", inbox: false })
  await list.expectTasks(["H-1 Fix the kitchen tap", "H-2 Bleed the radiators"])

  const tap = await list.openTask("Fix the kitchen tap")
  await claude.changeStatus("H-1", TaskStatus.WAITING, "the plumber")
  await tap.expectStatus(TaskStatus.WAITING)
  await claude.changeTask("H-1", { title: "Fix the kitchen tap, at last" })
  await tap.expectTitle("Fix the kitchen tap, at last")
})

test("a list someone else's change doesn't touch stays just as it is", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addDomain("Work", "W")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.addTask("Bleed the radiators", { domain: "H" })
  await taxa.matt.addTask("Send the report", { domain: "W" })
  const claude = await taxa.matt.agent("Claude Code")
  const tab = await taxa.openTab("Matt")
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["H-1 Fix the tap", "H-2 Bleed the radiators"])
  const live = tab.liveChanges()
  await live.markShown()
  await live.countMovements()
  await live.recordPointing()

  await live.refreshedBy(() => claude.changeTask("W-3", { title: "Send the quarterly report" }))
  await live.refreshedBy(() => claude.addTask("Book the venue", { domain: "W", inbox: false }))
  await live.expectShownUntouched()
  await live.expectNeverPointedOut()
})

test("what changes elsewhere in a list is pointed out where it is, and moves into place", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.addTask("Bleed the radiators", { domain: "H" })
  await taxa.matt.addTask("Sort the loft", { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code")
  const tab = await taxa.openTab("Matt")
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["H-1 Fix the tap", "H-2 Bleed the radiators", "H-3 Sort the loft"])
  const live = tab.liveChanges()
  await live.allowMotion()
  await live.countMovements()
  // What's there on opening a list is just there.
  await live.expectNothingPointedOut()

  await claude.changeTask("H-1", { title: "Fix the kitchen tap" })
  await home.expectTasks(["H-1 Fix the kitchen tap", "H-2 Bleed the radiators", "H-3 Sort the loft"])
  await live.expectRowPointedOut("Fix the kitchen tap")
  await live.expectRowNotPointedOut("Bleed the radiators")

  // Urgent, it goes first, the rest making way.
  await claude.addTask("Pay the bill", { domain: "H", inbox: false, priority: Priority.URGENT })
  await home.expectTasks([
    "H-4 Pay the bill",
    "H-1 Fix the kitchen tap",
    "H-2 Bleed the radiators",
    "H-3 Sort the loft"
  ])
  await live.expectRowPointedOut("Pay the bill")
  await live.expectMoved()

  await claude.client.deleteTask("H-3")
  await home.expectTasks(["H-4 Pay the bill", "H-1 Fix the kitchen tap", "H-2 Bleed the radiators"])
  await live.expectSettled()
  await home.expectAccessible()

  // What Matt does himself he knows of.
  await live.refreshedBy(() => home.complete("Bleed the radiators"))
  await live.expectRowNotPointedOut("Bleed the radiators")
})

test("on a task's page, what changes elsewhere is pointed out field by field, and who did it", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code")
  const tab = await taxa.openTab("Matt")
  const detail = await tab.openTask("H-1")
  await detail.expectActivity(["Matt created this"])
  const live = tab.liveChanges()

  await claude.changeStatus("H-1", TaskStatus.IN_PROGRESS)
  await detail.expectStatus(TaskStatus.IN_PROGRESS)
  await detail.expectActivity(["Matt created this", "Claude Code for Matt started it"])
  await live.expectPointedOut([
    taskPropertiesTestIds.status,
    taskPropertiesTestIds.inProgressBy,
    activityListTestIds.entry
  ])

  await live.expectNothingPointedOut()
  await claude.client.addComment("H-1", { body: "On it: the washer's gone." })
  await detail.comments.expectComments([{ author: "Claude Code for Matt", body: "On it: the washer's gone." }])
  await live.expectPointedOut([commentCardTestIds.comment])

  // What Matt does himself he knows of.
  await live.expectNothingPointedOut()
  await live.refreshedBy(() => detail.setPriority(Priority.HIGH))
  await detail.expectPriority(Priority.HIGH)
  await live.expectNothingPointedOut()
})

test("asked for less motion, what changes elsewhere is only tinted", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.addTask("Bleed the radiators", { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code")
  const tab = await taxa.openTab("Matt")
  const live = tab.liveChanges()
  await live.askForLessMotion()
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["H-1 Fix the tap", "H-2 Bleed the radiators"])
  await live.countMovements()

  await claude.addTask("Pay the bill", { domain: "H", inbox: false, priority: Priority.URGENT })
  await home.expectTasks(["H-3 Pay the bill", "H-1 Fix the tap", "H-2 Bleed the radiators"])
  await live.expectRowPointedOut("Pay the bill")
  await live.expectNothingMoved()
})

test("a task added above where the list is scrolled to doesn't push it down", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  for (let chore = 1; chore <= 20; chore++) await taxa.matt.addTask(`Chore ${chore}`, { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code")
  const tab = await taxa.openTab("Matt")
  const live = tab.liveChanges()
  await live.useSmallWindow()
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTaskCount(20)
  await live.scrollToBottom()
  const top = await live.rowTop("Chore 20")

  await claude.addTask("Pay the bill", { domain: "H", inbox: false, priority: Priority.URGENT })
  await home.expectTaskCount(21)
  await live.expectSettled()
  expect(Math.abs((await live.rowTop("Chore 20")) - top)).toBeLessThanOrEqual(2)
})

test("coming back to a list or a task, what changed while away is just there, not pointed out", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addDomain("Work", "W")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.addTask("Send the report", { domain: "W" })
  const claude = await taxa.matt.agent("Claude Code")
  const tab = await taxa.openTab("Matt")
  const live = tab.liveChanges()
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["H-1 Fix the tap"])
  const tap = await home.openTask("Fix the tap")
  await tap.expectTitle("Fix the tap")

  const work = await tap.sidebar.openDomain("Work")
  await work.expectTasks(["W-2 Send the report"])
  await live.refreshedBy(() => claude.changeTask("H-1", { title: "Fix the kitchen tap", priority: Priority.HIGH }))
  await live.refreshedBy(() => claude.addTask("Bleed the radiators", { domain: "H", inbox: false }))

  await live.recordPointing()
  const back = await work.sidebar.openDomain("Home")
  await back.expectTasks(["H-1 Fix the kitchen tap", "H-3 Bleed the radiators"])
  const again = await back.openTask("Fix the kitchen tap")
  await again.expectPriority(Priority.HIGH)
  await again.expectActivity([
    "Matt created this",
    "Claude Code for Matt renamed it “Fix the kitchen tap” and set priority to high"
  ])
  await live.expectNeverPointedOut()
})
