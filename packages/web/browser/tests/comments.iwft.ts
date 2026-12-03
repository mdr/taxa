import { Priority } from "@taxa/shared/tasks/task"
import { test } from "../fixtures/taxa-fixture.ts"
import { NotesFormat } from "../../src/notes/notes-format.ts"

const MINUTE = 60 * 1000

test("commenting on a task adds to its timeline and leaves the task as it is", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H", notes: "The kitchen one" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await taxa.advance(MINUTE)
  await detail.comments.add("Rang the plumber: he'll come **Thursday**")
  await detail.comments.expectBoxEmpty()
  await taxa.advance(MINUTE)
  await detail.setPriority(Priority.HIGH)
  await taxa.advance(MINUTE)
  await detail.comments.addWithKeyboard("Bought the washers")
  await detail.comments.expectComments([
    { author: "Matt", body: "Rang the plumber: he'll come Thursday" },
    { author: "Matt", body: "Bought the washers" }
  ])
  await detail.comments.expectTimeline([
    "Matt created this",
    "Rang the plumber: he'll come Thursday",
    "Bought the washers"
  ])
  await detail.expectAccessible()
  await taxa.expectComments("H-1", ["Rang the plumber: he'll come **Thursday**", "Bought the washers"])
  await taxa.expectTask("H-1", { notes: "The kitchen one", version: 2 })
})

test("a comment is formatted as it's written, with the toolbar, shortcuts and links", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await detail.comments.expectBoxEmpty()
  await detail.comments.startWriting("Rang the ")
  await detail.comments.switchFormat(NotesFormat.BOLD)
  await detail.comments.type("plumber")
  await detail.comments.switchFormat(NotesFormat.BOLD)
  await detail.comments.type(": he'll come ")
  await detail.comments.press("mod+i")
  await detail.comments.type("Thursday")
  await detail.comments.press("mod+i")
  await detail.comments.type(". See his ")
  await detail.comments.addLink("price list", "example.com/prices")
  await detail.expectAccessible()
  await detail.comments.press("Enter")
  await detail.comments.expectComments([
    { author: "Matt", body: "Rang the plumber: he'll come Thursday. See his price list" }
  ])
  await detail.comments.expectBoxEmpty()
  await detail.comments.expectBoxFocused()
  await taxa.expectComments("H-1", [
    "Rang the **plumber**: he'll come *Thursday*. See his [price list](https://example.com/prices)"
  ])
})

test("Enter sends a comment and Shift+Enter starts a new line, but in a list Enter carries it on", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await detail.comments.startWriting("Still to do:")
  await detail.comments.press("Shift+Enter")
  await detail.comments.switchFormat(NotesFormat.BULLET_LIST)
  await detail.comments.type("the bathroom tap")
  await detail.comments.press("Enter")
  await detail.comments.type("the garden tap")
  await detail.comments.press("Enter")
  // An empty item: Enter leaves the list.
  await detail.comments.press("Enter")
  await detail.comments.type("Back on Friday")
  await detail.comments.expectBoxText("Still to do:the bathroom tapthe garden tapBack on Friday")
  await taxa.expectComments("H-1", [])
  await detail.comments.press("Enter")
  await detail.comments.expectBoxEmpty()
  await taxa.expectComments("H-1", ["Still to do:\n\n- the bathroom tap\n- the garden tap\n\nBack on Friday"])

  // ⌘Enter sends from inside a list.
  await detail.comments.type("- Bought the washers")
  await detail.comments.press("mod+Enter")
  await detail.comments.expectBoxEmpty()
  await taxa.expectComments("H-1", [
    "Still to do:\n\n- the bathroom tap\n- the garden tap\n\nBack on Friday",
    "- Bought the washers"
  ])
})

test("having chosen Markdown, comments are written and edited as Markdown", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await detail.comments.writeAsMarkdown(true)
  await detail.comments.startWriting("Still to do:")
  await detail.comments.press("Shift+Enter")
  await detail.comments.type("* the **bathroom** tap")
  await detail.expectAccessible()
  await detail.comments.press("Enter")
  await detail.comments.expectComments([{ author: "Matt", body: "Still to do:the bathroom tap" }])
  await detail.comments.expectBoxFocused()
  await taxa.expectComments("H-1", ["Still to do:\n* the **bathroom** tap"])

  await detail.comments.startEditing("Still to do")
  await detail.comments.expectEditedMarkdown("Still to do:\n* the **bathroom** tap")
  await detail.expectAccessible()
  await detail.comments.type(", upstairs")
  await detail.comments.press("Enter")
  await detail.comments.expectEdited("Still to do")
  await taxa.expectComments("H-1", ["Still to do:\n* the **bathroom** tap, upstairs"])

  await detail.comments.writeAsMarkdown(false)
  await detail.comments.addWithKeyboard("Bought the washers")
  await taxa.expectComments("H-1", ["Still to do:\n* the **bathroom** tap, upstairs", "Bought the washers"])
})

test("an agent's formatted comment isn't rewritten by opening it, only by changing it", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Research boiler engineers", { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code")
  await claude.client.addComment("H-1", { body: "Found *two* with good reviews:\n\n* Ace Heating\n* Boilerworks" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await detail.comments.startEditing("Found two")
  await detail.expectAccessible()
  await detail.comments.saveEdit()
  await detail.comments.expectNotEdited("Found two")
  await taxa.expectComments("H-1", ["Found *two* with good reviews:\n\n* Ace Heating\n* Boilerworks"])

  await detail.comments.startEditing("Found two")
  await detail.comments.press("Enter")
  await detail.comments.press("mod+b")
  await detail.comments.type("Combi Care")
  await detail.comments.press("mod+Enter")
  await detail.comments.expectEdited("Found two")
  await taxa.expectComments("H-1", ["Found *two* with good reviews:\n\n- Ace Heating\n- Boilerworks\n- **Combi Care**"])
})

test("an agent's comment shows under its name, and is yours to edit or delete", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Research boiler engineers", { domain: "H" })
  const claude = await taxa.matt.agent("Claude Code", "boiler research")
  await claude.client.addComment("H-1", { body: "Found three with good reviews:\n\n- Ace Heating\n- Boilerworks" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")
  await detail.comments.expectComments([
    {
      author: "Claude Code for Matt (boiler research)",
      body: "Found three with good reviews:Ace HeatingBoilerworks"
    }
  ])
  await detail.comments.edit("Found three", "Found two with good reviews: Ace Heating, Boilerworks")
  await detail.comments.expectEdited("Found two")
  await taxa.expectComments("H-1", ["Found two with good reviews: Ace Heating, Boilerworks"])
  await detail.comments.delete("Found two")
  await taxa.expectComments("H-1", [])
})

test("editing a comment, deleting it, and undoing that", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  await taxa.matt.client.addComment("H-1", { body: "Rang the plumbr" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  await detail.comments.abandonEdit("Rang the plumbr", "Never mind")
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumbr" }])
  await detail.comments.edit("Rang the plumbr", "Rang the plumber")
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumber" }])
  await detail.comments.expectEdited("Rang the plumber")
  await taxa.expectComments("H-1", ["Rang the plumber"])

  await detail.comments.delete("Rang the plumber")
  await detail.comments.expectComments([])
  await taxa.expectComments("H-1", [])
  await detail.comments.undoDelete()
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumber" }])
  await taxa.expectComments("H-1", ["Rang the plumber"])
})

test("⌘Z takes back the last thing done to a comment, and ⇧⌘Z puts it back", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")
  await detail.setPriority(Priority.HIGH)
  await detail.comments.add("Rang the plumbr")
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumbr" }])

  // Posting it was the last change, so that's what's taken back, not the priority.
  await detail.keyboard.press("mod+z")
  await detail.comments.expectComments([])
  await detail.undoNotice.expectSays("Undid: Commented on H-1")
  await taxa.expectComments("H-1", [])
  await taxa.expectTask("H-1", { priority: Priority.HIGH })
  await detail.keyboard.press("mod+Shift+z")
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumbr" }])

  await detail.comments.edit("Rang the plumbr", "Rang the plumber")
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumber" }])
  await detail.keyboard.press("mod+z")
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumbr" }])
  await taxa.expectComments("H-1", ["Rang the plumbr"])

  await detail.comments.delete("Rang the plumbr")
  await detail.comments.expectComments([])
  await detail.keyboard.press("mod+z")
  await detail.comments.expectComments([{ author: "Matt", body: "Rang the plumbr" }])
})
