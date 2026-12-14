import { expect } from "@playwright/test"
import { Firmness, WhenKind, type Event } from "@taxa/shared/events/event"
import { test } from "../fixtures/taxa-fixture.ts"

const MAPS = "https://www.google.com/maps/search/?api=1&query="

// Monday 5 January.
const THURSDAY_EVENING = { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00", end: "20:30" } as const

test("an event's page, reached from Today, shows everything about it", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addDomain("Work", "W")
  const claude = await taxa.matt.agent("Claude Code")
  await claude.client.addEvent({
    title: "Botany talk",
    when: THURSDAY_EVENING,
    domain: "W",
    place: "Village Hall",
    notes: "## Winter twigs\n\nBring the slides",
    source: "Email: Winter programme"
  })
  await taxa.matt.client.addEvent({
    title: "Parcel",
    when: { kind: WhenKind.TIME, date: "2026-01-05", start: "10:00", end: "14:00" },
    firmness: Firmness.LOOSE,
    domain: "H"
  })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))

  const talk = await today.events.openEvent("Botany talk")
  await talk.expectTitle("Botany talk")
  await talk.expectWhen("Thu 8 Jan, 19:00–20:30")
  await talk.expectFirmness("Firm")
  await talk.expectPlace("Village Hall")
  await talk.expectPlaceLink({ text: "Map", href: `${MAPS}Village%20Hall` })
  await talk.expectDomain("Work")
  await talk.expectSource("Email: Winter programme")
  await talk.expectAddedBy("Claude Code for Matt")
  await talk.expectNotesHeading("Winter twigs")
  await talk.expectTimeline(["Claude Code for Matt added it"])
  await talk.expectUndoable([])
  await talk.expectAccessible()
  await talk.expectAccessibleWithPopovers()

  await talk.backToToday()
  const parcel = await today.events.openEvent("Parcel")
  await parcel.expectWhen("Mon 5 Jan, 10:00–14:00")
  await parcel.expectFirmness("Might happen")
  await parcel.expectPlace("Where")
  await parcel.expectPlaceLink(undefined)
  await parcel.expectAddedBy("Matt")
  await parcel.expectAccessible()
})

test("editing an event on its page, each change in its timeline", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const work = await taxa.matt.addDomain("Work", "W")
  const added = await taxa.matt.client.addEvent({ title: "Talk", when: THURSDAY_EVENING, domain: "H" })
  const talk = await (await taxa.openTab("Matt")).openEvent(added.id)

  await talk.rename("Botany talk")
  await talk.fillWhen({ at: "19:00-18:00" })
  await talk.expectWhenRefused("It should end after it starts, on the same day.")
  await talk.move({ date: "2026-01-09", at: "18:30" })
  await talk.expectWhen("Fri 9 Jan, 18:30")
  await talk.toggleFirmness("Might happen")
  await talk.expectFirmness("Might happen")
  await talk.setPlace("Zoom https://zoom.us/j/1")
  await talk.expectPlaceLink({ text: "Open link", href: "https://zoom.us/j/1" })
  await talk.setPlace("Village Hall")
  await talk.expectPlace("Village Hall")
  await talk.moveToDomain("Work")
  await talk.expectDomain("Work")
  await talk.typeNotes("## Plan\nBring the slides")
  await talk.expectNotesHeading("Plan")
  await talk.expectTimeline([
    "Matt added it",
    "Matt renamed it “Botany talk”",
    "Matt moved it to Fri 9 Jan, 18:30",
    "Matt marked it as might happen",
    "Matt set the place to “Zoom https://zoom.us/j/1”",
    "Matt set the place to “Village Hall”",
    "Matt moved it to Work",
    "Matt changed the notes"
  ])
  await talk.expectNoProblem()
  await talk.expectAccessible()
  const held = async (): Promise<Event> => taxa.matt.client.event(added.id)
  await expect.poll(held).toMatchObject({
    title: "Botany talk",
    when: { kind: WhenKind.TIME, date: "2026-01-09", start: "18:30" },
    firmness: Firmness.LOOSE,
    place: "Village Hall",
    domainId: work.id,
    notes: "## Plan\n\nBring the slides"
  })

  await talk.toggleFirmness("Make firm")
  await talk.expectFirmness("Firm")
  await talk.clearPlace()
  await talk.expectPlace("Where")
  await talk.move({ until: "2026-01-11" })
  await talk.expectWhen("Fri 9 Jan – Sun 11 Jan")
  await expect.poll(async () => (await held()).place).toBeUndefined()
  await expect.poll(held).toMatchObject({
    when: { kind: WhenKind.DAYS, from: "2026-01-09", to: "2026-01-11" },
    firmness: Firmness.FIRM
  })
})

test("with one domain, an event's page has none to choose; and there's no page for an event that isn't", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Home", "H")
  const added = await taxa.matt.client.addEvent({ title: "Talk", when: THURSDAY_EVENING })
  const tab = await taxa.openTab("Matt")
  const talk = await tab.openEvent(added.id)
  await talk.expectTitle("Talk")
  await talk.expectNoDomainChoice()

  await (await tab.openEvent("0190a1b2-0000-7000-8000-5e5510000002")).expectNotFound()
})

test("an event's page is also at its ref, as a task's is", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const added = await taxa.matt.client.addEvent({ title: "Talk", when: THURSDAY_EVENING })
  const tab = await taxa.openTab("Matt")

  const byRef = await tab.openEvent(added.ref)
  await byRef.expectTitle("Talk")
  await byRef.expectWhen("Thu 8 Jan, 19:00–20:30")
  await (await tab.openEvent(added.ref.replace("H-", "").toLowerCase())).expectTitle("Talk")
  await (await tab.openEvent("H-E99")).expectNotFound()
})

test("a change to an event based on an old version is refused, and the latest shown", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const added = await taxa.matt.client.addEvent({ title: "Talk", when: THURSDAY_EVENING })
  const talk = await (await taxa.openTab("Matt")).openEvent(added.id)
  await talk.expectFirmness("Firm")

  // The page doesn't hear of the agent's change, as when it and Matt's cross.
  taxa.server.stopAnnouncingChanges()
  const claude = await taxa.matt.agent("Claude Code")
  await claude.client.updateEvent(added.id, { set: { title: "Botany talk" } })
  await talk.toggleFirmness("Might happen")
  await talk.expectConflictNotice()
  await talk.expectTitle("Botany talk")
  await talk.expectFirmness("Firm")

  await talk.toggleFirmness("Might happen")
  await talk.expectFirmness("Might happen")
  await talk.expectNoProblem()
})

test("deleting an event from its menu, then restoring it from its page", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const added = await taxa.matt.client.addEvent({ title: "Talk", when: THURSDAY_EVENING })
  const listed = async (): Promise<number> => (await taxa.matt.client.events()).length
  const tab = await taxa.openTab("Matt")
  const talk = await tab.openEvent(added.id)

  await talk.delete()
  await expect.poll(listed).toBe(0)
  await talk.expectTimeline(["Matt added it", "Matt deleted it"])
  await talk.expectAccessible()

  // Still there to come back to.
  const again = await tab.openEvent(added.id)
  await again.expectDeleted()
  await again.restore()
  await expect.poll(listed).toBe(1)
  await again.expectTimeline(["Matt added it", "Matt deleted it", "Matt restored it"])
})

test("undoing a change from an event's timeline, and being told when it can't be", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const added = await taxa.matt.client.addEvent({ title: "Talk", when: THURSDAY_EVENING, place: "Village Hall" })
  const talk = await (await taxa.openTab("Matt")).openEvent(added.id)

  await talk.move({ date: "2026-01-09", at: "18:30" })
  await talk.expectUndoable(["Matt moved it to Fri 9 Jan, 18:30"])
  await talk.undoFromTimeline("Matt moved it to Fri 9 Jan, 18:30")
  await talk.expectWhen("Thu 8 Jan, 19:00–20:30")
  await talk.expectTimeline([
    "Matt added it",
    "Matt moved it to Fri 9 Jan, 18:30",
    "Matt undid change 2: moved it to Thu 8 Jan, 19:00–20:30"
  ])
  // What's undone isn't offered again; undoing the undo redoes it.
  await talk.expectUndoable(["Matt undid change 2: moved it to Thu 8 Jan, 19:00–20:30"])
  await talk.undoFromTimeline("Matt undid change 2")
  await talk.expectWhen("Fri 9 Jan, 18:30")
  await talk.expectAccessible()

  // An agent's change can be undone too, unless what it changed has changed since.
  const claude = await taxa.matt.agent("Claude Code")
  await claude.client.updateEvent(added.id, { set: { place: "Church Hall" } })
  await talk.expectPlace("Church Hall")
  await talk.setPlace("Scout Hut")
  await talk.undoFromTimeline("Claude Code for Matt set the place to “Church Hall”")
  await talk.expectProblem("Can't undo that: you changed that event since. Undo that first.")
  await talk.expectPlace("Scout Hut")
  await talk.undoFromTimeline("Matt set the place to “Scout Hut”")
  await talk.expectPlace("Church Hall")
  await talk.expectNoProblem()
  await talk.undoFromTimeline("Claude Code for Matt set the place to “Church Hall”")
  await talk.expectPlace("Village Hall")
})
