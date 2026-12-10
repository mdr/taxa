import { expect } from "@playwright/test"
import { Horizon, Priority } from "@taxa/shared/tasks/task"
import { Firmness, WhenKind } from "@taxa/shared/events/event"
import { test } from "../fixtures/taxa-fixture.ts"

const DAY = 24 * 60 * 60 * 1000

test("Today says what's been carried over, and offers what might want doing today", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H", scheduled: "2026-01-05" })
  await taxa.matt.addTask("Send the quote", { domain: "H", scheduled: "2026-01-02" })
  await taxa.matt.addTask("Pay the bill", { domain: "H", due: "2026-01-02" })
  await taxa.matt.addTask("Renew the insurance", { domain: "H", due: "2026-01-05" })
  await taxa.matt.addTask("Call Mum", { domain: "H", horizon: Horizon.SOON, priority: Priority.URGENT })
  await taxa.matt.addTask("Book the MOT", { domain: "H", due: "2026-01-04" })
  await taxa.matt.addTask("Research boilers", { domain: "H", horizon: Horizon.SOON })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))

  await today.expectTasks(["H-1 Fix the tap", "H-2 Send the quote"])
  await today.expectHighlights("Fix the tap", "")
  await today.expectHighlights("Send the quote", "Carried over from Fri 2 Jan")
  await today.deadlines.expectOffered([
    "Pay the bill: Overdue since Fri 2 Jan",
    "Book the MOT: Overdue since Sun 4 Jan",
    "Renew the insurance: Due today"
  ])
  await today.attention.expectOffered(["Call Mum: Soon · urgent"])
  await today.expectAccessible()

  await today.deadlines.planForToday("Book the MOT")
  // With no order planned, today's tasks come most pressing first.
  await today.expectTasks(["H-6 Book the MOT", "H-1 Fix the tap", "H-2 Send the quote"])
  await taxa.expectTask("H-6", { scheduled: "2026-01-05" })
  await today.deadlines.expectOffered(["Pay the bill: Overdue since Fri 2 Jan", "Renew the insurance: Due today"])

  await today.deadlines.planForToday("Pay the bill")
  await today.deadlines.planForToday("Renew the insurance")
  await today.deadlines.expectNothingOffered()
  await today.attention.planForToday("Call Mum")
  await today.attention.expectNothingOffered()
})

test("Today's box points to Plan today when there's more than it shows", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  for (const title of ["One", "Two", "Three", "Four"])
    await taxa.matt.addTask(title, { domain: "H", horizon: Horizon.SOON, priority: Priority.URGENT })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))
  await today.attention.expectOffered(["One: Soon · urgent", "Two: Soon · urgent", "Three: Soon · urgent"])
  const planning = await today.attention.reviewAll(4)
  await planning.plan.expectSuggestions(["One", "Two", "Three", "Four"])
})

test("Soon asks after a task that's sat in it four weeks", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Look into a standing desk", { domain: "H", horizon: Horizon.SOON })
  await taxa.advance(20 * DAY)
  await taxa.matt.addTask("Research boilers", { domain: "H", horizon: Horizon.SOON })
  await taxa.advance(9 * DAY)
  const soon = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Soon"))
  await soon.expectHighlights("Look into a standing desk", "In Soon for 4 weeks")
  await soon.expectHighlights("Research boilers", "")
  const home = await soon.sidebar.openDomain("Home")
  await home.expectHighlights("Research boilers", "Soon")
})

test("a session starts from today's tasks, in the order planned", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Bleed the radiators", { domain: "H", priority: Priority.URGENT })
  const tap = await taxa.matt.addTask("Fix the tap", { domain: "H", scheduled: "2026-01-05" })
  const quote = await taxa.matt.addTask("Send the quote", { domain: "H", scheduled: "2026-01-05" })
  await taxa.matt.client.setDayPlan("2026-01-05", { taskIds: [quote.id, tap.id] })
  const setup = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openSession())
  const planner = await setup.chooseTasks()
  await planner.plan.expectSuggestions(["Send the quote", "Fix the tap", "Bleed the radiators"])
})

test("an empty Today leads straight to planning it", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H" })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))
  await today.expectTasks([])
  await today.expectAccessible()
  const planning = await today.planToday()
  await planning.plan.search("tap")
  await planning.plan.add("Fix the tap")
  await (await planning.done()).expectTasks(["H-1 Fix the tap"])
})

test("Today shows what's happening today, and the days ahead in brief", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const claude = await taxa.matt.agent("Claude Code")
  // Monday 5 January.
  await taxa.matt.client.addEvent({
    title: "Botany talk",
    when: { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00" }
  })
  await taxa.matt.client.addEvent({
    title: "Haircut",
    when: { kind: WhenKind.TIME, date: "2026-01-05", start: "16:30", end: "17:00" },
    place: "The Cutting Room"
  })
  await claude.client.addEvent({
    title: "Parcel",
    when: { kind: WhenKind.TIME, date: "2026-01-05", start: "10:00", end: "14:00" },
    firmness: Firmness.LOOSE
  })
  await taxa.matt.client.addEvent({
    title: "Edinburgh",
    when: { kind: WhenKind.DAYS, from: "2026-01-04", to: "2026-01-06" }
  })
  await taxa.matt.client.addEvent({
    title: "Mum visiting",
    when: { kind: WhenKind.DAYS, from: "2026-01-10", to: "2026-01-11" }
  })
  await taxa.matt.client.addEvent({
    title: "Next week",
    when: { kind: WhenKind.DAYS, from: "2026-01-12", to: "2026-01-12" }
  })
  await taxa.matt.addTask("Renew the insurance", { domain: "H", due: "2026-01-09" })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))

  await today.events.expectHappening([
    "all day | Edinburgh | day 2 of 3 | firm",
    "10:00–14:00 | Parcel might happen | added by Claude Code for Matt | loose",
    "16:30–17:00 | Haircut | The Cutting Room | firm"
  ])
  await today.events.expectPlaceLink("Haircut", "https://www.google.com/maps/search/?api=1&query=The%20Cutting%20Room")
  await today.events.expectAhead(["Thu Botany talk 19:00", "Fri Renew the insurance due", "Sat Mum visiting"])
  await today.expectAccessible()

  // Changes elsewhere show without reloading.
  await taxa.matt.client.addEvent({
    title: "Call from the bank",
    when: { kind: WhenKind.DAYS, from: "2026-01-05", to: "2026-01-05" },
    firmness: Firmness.LOOSE
  })
  await today.events.expectHappening([
    "all day | Edinburgh | day 2 of 3 | firm",
    "all day | Call from the bank might happen | loose",
    "10:00–14:00 | Parcel might happen | added by Claude Code for Matt | loose",
    "16:30–17:00 | Haircut | The Cutting Room | firm"
  ])
})

test("Today shows no events when there are none", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Fix the tap", { domain: "H", scheduled: "2026-01-05" })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))
  await today.expectTasks(["H-1 Fix the tap"])
  await today.events.expectNothingHappening()
  await today.events.expectNothingAhead()
})

test("Matt adds events from Today: at a time, whole days, and ones that might happen", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  const work = await taxa.matt.addDomain("Work", "W")
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))

  // Monday 5 January.
  const talk = await today.events.addEvent()
  await talk.expectAccessible()
  await talk.fill({ title: "Botany talk", date: "2026-01-08", at: "19:00-18:00" })
  await talk.expectRefused("It should end after it starts, on the same day.")
  await talk.add({
    title: "Botany talk",
    date: "2026-01-08",
    at: "19:00-20:30",
    domain: "Work",
    place: "Village Hall",
    notes: "Bring the slides"
  })
  await today.events.expectAhead(["Thu Botany talk 19:00"])

  await (await today.events.addEvent()).add({ title: "Parcel", at: "10:00-14:00", mightHappen: true })
  await (await today.events.addEvent()).add({ title: "Edinburgh", until: "2026-01-07" })
  await today.events.expectHappening([
    "all day | Edinburgh | day 1 of 3 | firm",
    "10:00–14:00 | Parcel might happen | loose"
  ])

  const cancelled = await today.events.addEvent()
  await cancelled.fill({ title: "Not this one", at: "12:00" })
  await cancelled.cancel()

  const [held] = (await taxa.matt.client.events({ from: "2026-01-08", to: "2026-01-08" })).filter(
    ({ title }) => title === "Botany talk"
  )
  expect(held).toMatchObject({
    domainId: work.id,
    place: "Village Hall",
    notes: "Bring the slides",
    when: { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00", end: "20:30" }
  })
  await expect
    .poll(async () => (await taxa.matt.client.events({ from: "2026-01-05", to: "2026-01-11" })).length)
    .toBe(3)
})

test("a task hidden until a day comes back on Today, to take up, keep or hide again", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Visit Kew", { domain: "H", horizon: Horizon.SOMEDAY, start: "2026-01-07" })
  await taxa.matt.addTask("Try pottery", { domain: "H", horizon: Horizon.SOMEDAY, start: "2026-01-06" })
  await taxa.matt.addTask("Learn Welsh", { domain: "H", horizon: Horizon.SOMEDAY, start: "2026-01-06" })
  await taxa.matt.addTask("Plant tulips", { domain: "H", horizon: Horizon.SOMEDAY, start: "2026-03-01" })
  await taxa.advance(2 * DAY)
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))

  await today.attention.expectOffered([
    "Try pottery: Back from hiding since Tue 6 Jan",
    "Learn Welsh: Back from hiding since Tue 6 Jan",
    "Visit Kew: Back from hiding today"
  ])
  await today.attention.planForToday("Visit Kew")
  await today.expectTasks(["H-1 Visit Kew"])
  await taxa.expectTask("H-1", { scheduled: "2026-01-07", horizon: undefined, start: undefined })

  await today.attention.answer("Try pottery", "Keep in Someday")
  await taxa.expectTask("H-2", { horizon: Horizon.SOMEDAY, start: undefined })
  await today.attention.hideAgain("Learn Welsh", "In a month")
  await taxa.expectTask("H-3", { horizon: Horizon.SOMEDAY, start: "2026-02-07" })
  await today.attention.expectNothingOffered()
})

test("a list keeps its hidden tasks behind a line that says how many", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Plant tulips", { domain: "H", horizon: Horizon.SOMEDAY, start: "2026-03-01" })
  await taxa.matt.addTask("Visit Kew", { domain: "H", horizon: Horizon.SOMEDAY, start: "2026-01-07" })
  await taxa.matt.addTask("Learn Welsh", { domain: "H", horizon: Horizon.SOMEDAY })
  const someday = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Someday"))

  await someday.expectTasks(["H-3 Learn Welsh"])
  await someday.showHidden("2 hidden until later")
  await someday.expectHidden(["H-2 Visit Kew", "H-1 Plant tulips"])
  await someday.expectHighlights("Visit Kew", "Hidden until Wed 7 Jan")
  await someday.search("tulips")
  await someday.expectHidden(["H-1 Plant tulips"])
})
