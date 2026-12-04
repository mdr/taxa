import { TaskStatus } from "@taxa/shared/tasks/task"
import { RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { test } from "../../fixtures/taxa-fixture.ts"

test("a list's rows line up as columns, within a readable width, and say status in the circle", async ({ taxa }) => {
  await taxa.matt.addDomain("Personal", "P")
  const move = await taxa.matt.addTask("Move regular charity giving", {
    domain: "P",
    tags: ["Life Admin"],
    checklist: ["Cancel the old order", "Set up the new one"],
    scheduled: "2026-01-09"
  })
  await taxa.matt.addTask("Decide how to dispose of the old drive", {
    domain: "P",
    tags: ["Life Admin"],
    checklist: ["Check the disks are wiped", "Photograph it", "List it"],
    scheduled: "2026-01-12"
  })
  const drive = await taxa.matt.addTask("Sell the old drive", { domain: "P" })
  await taxa.matt.client.changeStatus(drive.ref, { status: TaskStatus.WAITING, waitingOn: "the buyer to reply" })
  await taxa.matt.addTask("Weed the beds", {
    domain: "P",
    repeat: { every: 1, unit: RepeatUnit.MONTH, from: RepeatFrom.SCHEDULE }
  })
  await taxa.matt.client.changeStatus(move.ref, { status: TaskStatus.IN_PROGRESS })
  const list = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openDomain("Personal"))

  await list.expectTaskCount(4)
  await list.expectColumns([
    "Move regular charity giving",
    "Decide how to dispose of the old drive",
    "Sell the old drive"
  ])
  await list.expectCappedWidth(960)
  await list.expectRepeats("Weed the beds", "Monthly on the 5th")
  await list.expectBesideTitle("Move regular charity giving")
  await list.expectHighlights("Move regular charity giving", "0/2 Fri 9 Jan #Life Admin")
  await list.expectStatus("Move regular charity giving", "In progress")
  await list.expectStatus("Sell the old drive", "Waiting")
  await list.expectHighlights("Sell the old drive", "the buyer to reply")
  await list.expectAccessible()
})

test("on a phone, a row's ref, checklist, when and tags go in a line under its title", async ({ taxa }) => {
  await taxa.matt.addDomain("Personal", "P")
  const title = "Move regular charity giving"
  await taxa.matt.addTask(title, { domain: "P", tags: ["Life Admin"], checklist: ["Cancel the old order"] })
  const tab = await taxa.openTab("Matt")
  await tab.onPhone()
  const inbox = await tab.openInbox()
  await inbox.sidebar.unfold()
  const list = await inbox.sidebar.openDomain("Personal")
  await list.expectRefUnderTitle(title)
  await list.expectTouchTargets(title)
  await list.expectHighlights(title, "0/1 #Life Admin")
  await list.expectFitsWidth()
  await list.expectAccessible()
})
