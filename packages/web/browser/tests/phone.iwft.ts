import { TaskStatus } from "@taxa/shared/tasks/task"
import { test } from "../fixtures/taxa-fixture.ts"

test("on a phone, the lists fold away behind a button, and a list fits the screen", async ({ taxa }) => {
  await taxa.matt.addDomain("Personal", "P")
  await taxa.matt.addDomain("Work", "W")
  await taxa.matt.addTask("Decide how to handle old Pixel phone", { domain: "P", tags: ["Life Admin"] })
  const title = "Go through Jo's passwords with her and fix any flagged in a data breach"
  const passwords = await taxa.matt.addTask(title, {
    domain: "P",
    tags: ["Life Admin", "Jo"],
    checklist: ["Google Password Checkup", "1Password Watchtower"]
  })
  await taxa.matt.client.changeStatus(passwords.ref, {
    status: TaskStatus.WAITING,
    waitingOn: "Jo to go through Google Password Checkup"
  })
  const tab = await taxa.openTab("Matt")
  await tab.onPhone()
  const inbox = await tab.openInbox()
  await inbox.sidebar.expectFolded()
  await inbox.sidebar.unfold()
  await inbox.sidebar.foldByTappingPage()

  await inbox.sidebar.unfold()
  const personal = await inbox.sidebar.openDomain("Personal")
  await personal.sidebar.expectFolded()
  await personal.expectFitsWidth()
  await personal.expectRefBesideTitle(title)
  await personal.search("passwords")
  await personal.expectTasks([`P-2 ${title}`])
  await personal.expectAccessible()
})

test("Taxa can be installed on a phone as an app of its own", async ({ taxa }) => {
  await taxa.matt.addDomain("Personal", "P")
  const tab = await taxa.openTab("Matt")
  await tab.onPhone()
  await tab.expectInstallable()
})
