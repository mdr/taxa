import { RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { test } from "../../fixtures/taxa-fixture.ts"

test("taking a task through its statuses from its page", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await detail.setStatus(TaskStatus.IN_PROGRESS)
  await detail.expectStatus(TaskStatus.IN_PROGRESS)
  await detail.expectWorkingOn("Matt is working on this")
  await detail.setStatus(TaskStatus.WAITING)
  await detail.waiting.expect("", "Mon 12 Jan")
  await detail.setStatus(TaskStatus.DONE)
  await detail.expectStatus(TaskStatus.DONE)
  await detail.setStatus(TaskStatus.OPEN)
  await detail.expectStatus(TaskStatus.OPEN)
  await detail.setStatus(TaskStatus.CANCELLED)
  await detail.expectActivity([
    "Matt created this",
    "Matt started it",
    "Matt marked it waiting",
    "Matt marked it done",
    "Matt reopened it",
    "Matt cancelled it"
  ])
  await taxa.expectTask("H-1", { status: TaskStatus.CANCELLED })
})

test("a task waiting on someone says who, on its page and in its list", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the boiler", { domain: "H" })
  await taxa.matt.changeStatus("H-1", TaskStatus.WAITING, "the engineer")
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")
  await detail.waiting.expect("the engineer", "Mon 12 Jan")
  const list = await detail.sidebar.openDomain("Home")
  await list.expectHighlights("Fix the boiler", "the engineer")
  await list.expectStatus("Fix the boiler", "Waiting")
})

test("made to wait from its page, it asks on what and when to follow up, then can stop", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Sell or dispose of the floppy drive", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await detail.setStatus(TaskStatus.WAITING)
  await detail.waiting.expectAskedOnWhat()
  await detail.waiting.sayOn("moving house, and imaging any disks")
  await detail.waiting.followUp("In 3 months")
  await detail.waiting.expect("moving house, and imaging any disks", "Sun 5 Apr")
  await taxa.expectTask("H-1", {
    status: TaskStatus.WAITING,
    waitingOn: "moving house, and imaging any disks",
    followUp: "2026-04-05"
  })
  const list = await detail.sidebar.openDomain("Home")
  await list.expectHighlights("Sell or dispose of the floppy drive", "moving house, and imaging any disks")

  const again = await list.openTask("Sell or dispose of the floppy drive")
  // Said nothing, it's still waiting, and still following up then.
  await again.waiting.sayOn("")
  await again.waiting.expect("", "Sun 5 Apr")
  await again.keyboard.press("mod+z")
  await again.waiting.expect("moving house, and imaging any disks", "Sun 5 Apr")
  await again.waiting.stop()
  await again.waiting.expectNotWaiting()
  await again.expectStatus(TaskStatus.OPEN)
  await again.expectAccessible()
})

test("on a desktop, a waiting task's row keeps its details and ref beside its title, however much it says", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Personal", "P")
  const title = "Go through Jo's passwords with her and fix any flagged in a data breach"
  const task = await taxa.matt.addTask(title, {
    domain: "P",
    tags: ["Life Admin", "Jo"],
    checklist: ["Google Password Checkup", "1Password Watchtower"]
  })
  await taxa.matt.client.changeStatus(task.ref, {
    status: TaskStatus.WAITING,
    waitingOn: "Jo to go through Google Password Checkup, then sit down together one evening to change them all"
  })
  const list = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openDomain("Personal"))
  await list.expectBesideTitle(title)
})

test("undoing marking a task done puts back what it was waiting on", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const tap = await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.client.changeStatus(tap.ref, { status: TaskStatus.WAITING, waitingOn: "the plumber" })
  const home = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openDomain("Home"))
  const detail = await home.openTask("Fix the tap")
  await detail.setStatus(TaskStatus.DONE)
  await detail.toast.undo()
  await detail.expectStatus(TaskStatus.WAITING)
  await taxa.expectTask("H-1", { status: TaskStatus.WAITING, waitingOn: "the plumber", followUp: "2026-01-12" })
})

test("marking a task done from its page with the Done button, or X, and taking it back", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.addTask("Water the plants", {
    domain: "H",
    scheduled: "2026-01-05",
    repeat: { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }
  })
  const tab = await taxa.openTab("Matt")
  const detail = await tab.openTask("H-1")
  await detail.expectDoneButton("Mark done")
  await detail.markDone()
  await detail.expectDoneButton("Done")
  await detail.expectStatus(TaskStatus.DONE)
  await detail.toast.expectOffered("Fix the tap")
  await detail.expectAccessible()
  await taxa.expectTask("H-1", { status: TaskStatus.DONE })
  // Once done, the button doesn't take it back with a click: it opens a menu saying what it would do.
  await detail.changeFromDone("Reopen")
  await detail.expectDoneButton("Mark done")
  await taxa.expectTask("H-1", { status: TaskStatus.OPEN })
  await detail.keyboard.press("x")
  await taxa.expectTask("H-1", { status: TaskStatus.DONE })
  await detail.changeFromDone("In progress")
  await detail.expectStatus(TaskStatus.IN_PROGRESS)
  await taxa.expectTask("H-1", { status: TaskStatus.IN_PROGRESS })

  const plants = await tab.openTask("H-2")
  await plants.expectDoneButton("Done this time")
  await plants.markDone()
  await taxa.expectTask("H-2", { status: TaskStatus.OPEN, scheduled: "2026-01-06" })
  await plants.changeFromDone("Not done this time")
  await plants.expectDoneButton("Done this time")
  await taxa.expectTask("H-2", { status: TaskStatus.OPEN, scheduled: "2026-01-05" })
})

test("a task an agent marked started for Matt is his; one it's working on, he can take over", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Renew the passport", { domain: "H" })
  await taxa.matt.addTask("Research boiler engineers", { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code")
  await claude.client.changeStatus("H-1", { status: TaskStatus.IN_PROGRESS, forPerson: true })
  await claude.client.changeStatus("H-2", { status: TaskStatus.IN_PROGRESS })
  const tab = await taxa.openTab("Matt")

  const passport = await tab.openTask("H-1")
  await passport.expectWorkingOn("Matt is working on this")
  await passport.expectNoTakingOver()
  await passport.expectActivity(["Matt created this", "Claude Code for Matt started it for Matt"])

  const boiler = await tab.openTask("H-2")
  await boiler.expectWorkingOn("Claude Code for Matt is working on this")
  await boiler.takeOver()
  await boiler.expectWorkingOn("Matt is working on this")
  await boiler.expectNoTakingOver()
  await boiler.expectActivity(["Matt created this", "Claude Code for Matt started it", "Matt took it over"])
})
