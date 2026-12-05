import { Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { test } from "../fixtures/taxa-fixture.ts"

test("undoing adding a task by mistake, and redoing it", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const tab = await taxa.openTab("Matt")
  const inbox = await tab.openInbox()
  await inbox.capture("Fix the tap")
  await inbox.capture("Fix the tpa")
  await inbox.expectTasks(["H-1 Fix the tap", "H-2 Fix the tpa"])

  await inbox.keyboard.press("mod+z")
  await inbox.undoNotice.expectSays("Undid: Added H-2")
  await inbox.expectTasks(["H-1 Fix the tap"])
  await taxa.expectTaskCount(1)

  await inbox.undoNotice.goBack()
  await inbox.undoNotice.expectSays("Redid: Added H-2")
  await inbox.expectTasks(["H-1 Fix the tap", "H-2 Fix the tpa"])
  await inbox.keyboard.press("mod+z")
  await inbox.keyboard.press("mod+Shift+z")
  await inbox.expectTasks(["H-1 Fix the tap", "H-2 Fix the tpa"])
})

test("undoing any change, last first, from any page", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const tab = await taxa.openTab("Matt")
  const detail = await tab.openTask("H-1")
  await detail.expectRef("H-1")
  await detail.keyboard.rename("Fix the kitchen tap")
  await detail.expectTitle("Fix the kitchen tap")
  await detail.setPriorityWithKeys(Priority.HIGH)
  await taxa.expectTask("H-1", { priority: Priority.HIGH })

  const home = await detail.sidebar.openDomain("Home")
  await home.keyboard.press("mod+z")
  await home.undoNotice.expectSays("Undid: Changed H-1")
  await taxa.expectTask("H-1", { priority: Priority.NORMAL })
  await home.keyboard.press("mod+z")
  await home.undoNotice.expectSays("Undid: Renamed H-1")
  await home.expectTasks(["H-1 Fix the tap"])
})

test("saying why a change can't be undone, when it's been changed since", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap")
  const tab = await taxa.openTab("Matt")
  const inbox = await tab.openInbox()
  await inbox.keyboard.press("j")
  await inbox.keyboard.renameRow("Fix the kitchen tap")
  await inbox.expectTasks(["H-1 Fix the kitchen tap"])
  await taxa.matt.client.updateTask("H-1", { set: { title: "Fix the bathroom tap" } })
  await inbox.keyboard.press("mod+z")
  await inbox.undoNotice.expectSays("Can't undo that: you changed H-1's title since. Undo that first.")
})

test("the timeline shows what matters, all changes when asked, and can put back notes a change replaced", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Home", "H")
  const tap = await taxa.matt.addTask("Fix the tap", { domain: "H", notes: "Washer size **15mm**" })
  await taxa.matt.client.updateTask(tap.ref, { set: { priority: Priority.HIGH } })
  await taxa.matt.client.updateTask(tap.ref, { set: { notes: "Oops" } })
  await taxa.matt.client.changeStatus(tap.ref, { status: TaskStatus.IN_PROGRESS })
  await taxa.matt.client.updateTask(tap.ref, { set: { title: "Fix the kitchen tap" } })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")
  await detail.expectTimelineShown(["Matt created this", "Matt started it"], "Show all changes (3 more)")
  await detail.showAllChanges()
  await detail.expectTimelineShown(
    [
      "Matt created this",
      "Matt set priority to high",
      "Matt edited the notes",
      "Matt started it",
      "Matt renamed it “Fix the kitchen tap”"
    ],
    "Show fewer changes"
  )

  await detail.expectNotesBefore("edited the notes", "Washer size 15mm")
  await detail.restoreNotesFrom("edited the notes")
  await detail.expectNotesText("Washer size 15mm")
  await taxa.expectTask("H-1", { notes: "Washer size **15mm**" })
  await detail.keyboard.press("mod+z")
  await taxa.expectTask("H-1", { notes: "Oops" })
})

test("restoring a deleted task from the bin", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const tap = await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const bins = await taxa.matt.addTask("Put the bins out", { domain: "H" })
  await taxa.matt.client.deleteTask(bins.ref)
  await taxa.advance(60_000)
  await taxa.matt.client.deleteTask(tap.ref)
  const home = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openDomain("Home"))
  const bin = await home.sidebar.openBin()
  await bin.expectTasks(["H-1 Fix the tap", "H-2 Put the bins out"])
  await bin.expectAccessible()

  await bin.restore("Fix the tap")
  await bin.expectTasks(["H-2 Put the bins out"])
  await taxa.expectTaskCount(1)
  await bin.restore("Put the bins out")
  await bin.expectEmpty()
  // Restoring is a change like any other.
  await bin.keyboard.press("mod+z")
  await bin.undoNotice.expectSays("Undid: Restored H-2")
  await bin.expectTasks(["H-2 Put the bins out"])
})

test("⌘Z takes back the last change, though ticking off one before it is still on offer", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap")
  await taxa.matt.addTask("Pay the bill")
  const inbox = await (await taxa.openTab("Matt")).openInbox()
  await inbox.complete("Fix the tap")
  await inbox.expectUndoOffered("Fix the tap")
  await inbox.keyboard.press("j")
  await inbox.keyboard.renameRow("Pay the gas bill")
  await inbox.expectTasks(["✓ H-1 Fix the tap", "H-2 Pay the gas bill"])

  await inbox.keyboard.press("mod+z")
  await inbox.undoNotice.expectSays("Undid: Renamed H-2")
  await inbox.expectTasks(["✓ H-1 Fix the tap", "H-2 Pay the bill"])
  await taxa.expectTask("H-1", { status: TaskStatus.DONE })
})

test("undoing on a task's page: a change to its notes, or adding it", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { notes: "Washer size" })
  const tab = await taxa.openTab("Matt")
  const detail = await tab.openTask("H-1")
  await detail.expectRef("H-1")
  await detail.keyboard.writeNotes(" 15mm")
  await taxa.expectTask("H-1", { notes: "Washer size 15mm" })
  await detail.keyboard.press("mod+z")
  await detail.undoNotice.expectSays("Undid: Changed H-1")
  await detail.expectNotesText("Washer size")

  const inbox = await detail.keyboard.backToList()
  await inbox.capture("Call the plumber")
  const plumber = await inbox.openTask("Call the plumber")
  await plumber.keyboard.press("mod+z")
  await plumber.undoNotice.expectSays("Undid: Added H-2")
  await plumber.expectDeleted()
})

test("on a slow network, ⌘Z just after a change takes back that change, not the one before", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap")
  await taxa.matt.addTask("Pay the bill")
  const tab = await taxa.openTab("Matt")
  const inbox = await tab.openInbox()
  await inbox.keyboard.press("j")
  await inbox.keyboard.renameRow("Fix the kitchen tap")
  await inbox.expectTasks(["H-1 Fix the kitchen tap", "H-2 Pay the bill"])

  await tab.slowNetwork(500)
  await inbox.complete("Pay the bill")
  await inbox.keyboard.press("mod+z")
  await inbox.undoNotice.expectSays("Undid: Marked H-2 done")
  await taxa.expectTask("H-2", { status: TaskStatus.OPEN })
  await taxa.expectTask("H-1", { title: "Fix the kitchen tap" })
})

test("undoing and redoing while an agent changes the same task, live", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code")
  const tab = await taxa.openTab("Matt")
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.keyboard.press("j")
  await home.keyboard.renameRow("Fix the kitchen tap")
  await home.expectTasks(["H-1 Fix the kitchen tap"])

  // What the agent changed is left alone; what Matt did is undone, and redone.
  await claude.changeTask("H-1", { priority: Priority.HIGH })
  await taxa.expectTask("H-1", { priority: Priority.HIGH })
  await home.keyboard.press("mod+z")
  await home.undoNotice.expectSays("Undid: Renamed H-1")
  await home.expectTasks(["H-1 Fix the tap"])
  await taxa.expectTask("H-1", { title: "Fix the tap", priority: Priority.HIGH })
  await home.keyboard.press("mod+Shift+z")
  await home.undoNotice.expectSays("Redid: Renamed H-1")
  await home.expectTasks(["H-1 Fix the kitchen tap"])
  await taxa.expectTask("H-1", { title: "Fix the kitchen tap" })

  // Renamed again by the agent, Matt's rename can't be undone without losing that.
  await claude.changeTask("H-1", { title: "Fix the kitchen tap today" })
  await home.expectTasks(["H-1 Fix the kitchen tap today"])
  await home.keyboard.press("mod+z")
  await home.undoNotice.expectSays(
    "Can't undo that: Claude Code for Matt changed H-1's title since, and undoing it would overwrite their change."
  )
  await home.expectTasks(["H-1 Fix the kitchen tap today"])
  await taxa.expectTask("H-1", { title: "Fix the kitchen tap today", priority: Priority.HIGH })
})
