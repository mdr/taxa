import { test } from "../fixtures/taxa-fixture.ts"

test("the menu at the foot of the sidebar opens settings and the keyboard shortcuts", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const inbox = await (await taxa.openTab("Matt")).openInbox()
  // In development no one signs in, so there's no signing out.
  await inbox.sidebar.expectAppMenu(["Settings", "Keyboard shortcuts"])

  const settings = await inbox.sidebar.openSettings()
  await settings.expectOpen()
  await settings.expectAccessible()
  await settings.close()
  await settings.expectClosed()

  const again = await inbox.keyboard.openSettings()
  await again.expectOpen()
  await inbox.keyboard.press("Escape")
  await again.expectClosed()
})

test("Taxa is light or dark as the system has it, or as chosen in settings, which it remembers", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const inbox = await (await taxa.openTab("Matt")).openInbox()
  const settings = await inbox.sidebar.openSettings()
  await settings.expectThemeChosen("System")
  await settings.expectLooks("light")
  await settings.systemIs("dark")
  await settings.expectLooks("dark")

  await settings.chooseTheme("Light")
  await settings.expectLooks("light")
  await settings.reload()
  await settings.expectLooks("light")

  await settings.systemIs("light")
  const reopened = await inbox.sidebar.openSettings()
  await reopened.expectThemeChosen("Light")
  await reopened.chooseTheme("Dark")
  await reopened.expectLooks("dark")
  await reopened.chooseTheme("System")
  await reopened.expectLooks("light")
})

test("single-key shortcuts can be turned off in settings too", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const inbox = await (await taxa.openTab("Matt")).openInbox()
  const settings = await inbox.keyboard.openSettings()
  await settings.expectSingleKeys(true)
  await settings.setSingleKeys(false)
  await settings.close()
  const help = await inbox.sidebar.openShortcuts()
  await help.expectSingleKeys(false)
})

test("settings say what's kept on this device to read offline, and can fetch it all again", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const tap = await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.client.addComment(tap.id, { body: "Washer's in the drawer" })
  const inbox = await (await taxa.openTab("Matt")).openInbox()
  const settings = await inbox.sidebar.openSettings()
  await settings.expectKeptOffline("1 task, 0 events, 1 comment")

  await taxa.matt.addTask("Bleed the radiators", { domain: "H" })
  await settings.fetchAllAgain()
  await settings.expectKeptOffline("2 tasks, 0 events, 1 comment")
})
