import { test } from "../../fixtures/taxa-fixture.ts"

test("what's being written survives the page reloading: a comment comes back, and notes are saved", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  // The comment's left unsent, and the reload comes mid-notes, before leaving them saves them.
  await detail.comments.startWriting("Rang the plumber")
  await detail.startTypingNotes("Washer, probably")
  await detail.expectDraftsKept(["Rang the plumber", "Washer, probably"])
  await detail.reload()

  await detail.comments.expectBoxText("Rang the plumber")
  await detail.expectNotesText("Washer, probably")
  await taxa.expectTask("H-1", { notes: "Washer, probably" })
  await taxa.expectComments("H-1", [])
  await detail.expectDraftsKept(["Rang the plumber"])
})
