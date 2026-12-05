import { Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { test } from "../../fixtures/taxa-fixture.ts"

test("changes made with no connection show at once, are kept, and are sent when it's back", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const tab = await taxa.openTab("Matt")
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["H-1 Fix the tap"])

  await tab.goOffline()
  await home.complete("Fix the tap")
  await home.capture("Put the bins out")
  await tab.sync.expectOffline("2 changes to send")
  await home.expectTasks(["✓ H-1 Fix the tap", "H-… Put the bins out"])
  await taxa.expectTask("H-1", { status: TaskStatus.OPEN })
  // One still waiting for its number opens, and changes, all the same.
  const bins = await home.openTask("Put the bins out")
  await bins.expectRef("H-…")
  await bins.setPriority(Priority.HIGH)
  await bins.expectPriority(Priority.HIGH)

  await tab.goOnline()
  await tab.sync.expectSays("3 changes sent")
  await tab.sync.expectOnline()
  await bins.expectRef("H-2")
  await taxa.expectTask("H-1", { status: TaskStatus.DONE })
  await taxa.expectTask("H-2", { title: "Put the bins out", priority: Priority.HIGH })
})

test("a change the server won't take is kept under Couldn't be sent, till it's discarded", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const tab = await taxa.openTab("Matt")
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["H-1 Fix the tap"])

  await tab.goOffline()
  await home.keyboard.press("j")
  await home.keyboard.renameRow("Fix the kitchen tap")
  await tab.sync.expectOffline("1 change to send")
  // Gone for good elsewhere meanwhile.
  await taxa.matt.client.deleteTask("H-1")
  await taxa.matt.client.purgeTask("H-1")
  await tab.goOnline()
  await tab.sync.expectParked(["A change to H-1 Fix the kitchen tap: deleted for good"])
  await tab.sync.discard()
  await tab.sync.expectParked([])
})

test("with a proxy answering for a server that's down, the app opens from what it kept", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const tab = await taxa.openTab("Matt")
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["H-1 Fix the tap"])
  await tab.expectCopyKept()

  await tab.proxyDown()
  await tab.reload()
  await tab.sync.expectOffline()
  await home.expectTasks(["H-1 Fix the tap"])
})
