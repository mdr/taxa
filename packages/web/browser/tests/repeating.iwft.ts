import { MissedDays, OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { test } from "../fixtures/taxa-fixture.ts"

const DAY = 24 * 60 * 60 * 1000
const DAILY = { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }

// The clock starts on Monday 5 January 2026.
test("ticking off a repeating task does it today and moves it on; unticking takes that back", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Revise Anki cards", { domain: "H", repeat: DAILY })
  await taxa.matt.addTask("Fix the tap", { domain: "H", scheduled: "2026-01-05" })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))
  await today.expectRepeats("Revise Anki cards", "Every day")

  await today.complete("Revise Anki cards")
  await today.expectUndoOffered("Revise Anki cards · next tomorrow")
  await today.expectTasks(["✓ H-1 Revise Anki cards", "H-2 Fix the tap"])
  await taxa.expectTask("H-1", { status: TaskStatus.OPEN, scheduled: "2026-01-06" })
  await taxa.expectOccurrences("H-1", ["2026-01-05 DONE"])

  await today.reopen("Revise Anki cards")
  await taxa.expectTask("H-1", { status: TaskStatus.OPEN, scheduled: "2026-01-05" })
  await taxa.expectOccurrences("H-1", [])
  await today.expectTasks(["H-1 Revise Anki cards", "H-2 Fix the tap"])
})

test("a repeating task done today is done for now: its next can't be done or skipped till it comes round", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Revise Anki cards", { domain: "H", repeat: DAILY })
  await taxa.matt.client.changeStatus("H-1", { status: TaskStatus.DONE })
  await taxa.matt.addTask("Put the bins out", {
    domain: "H",
    scheduled: "2026-01-07",
    repeat: { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }
  })
  const tab = await taxa.openTab("Matt")
  const home = await (await tab.openInbox()).sidebar.openDomain("Home")
  await home.expectTasks(["✓ H-1 Revise Anki cards", "H-2 Put the bins out"])
  await home.expectNotYet("Revise Anki cards", "Done for now: next tomorrow")
  await home.expectNotYet("Put the bins out", "Comes round Wed 7 Jan")
  await home.expectAccessible()

  const detail = await home.openTask("Revise Anki cards")
  await detail.expectNotYet("Done for now")
  await detail.keyboard.press("x")
  await taxa.expectOccurrences("H-1", ["2026-01-05 DONE"])

  await taxa.advance(DAY)
  const next = await (await tab.openInbox()).sidebar.openDomain("Home")
  await next.complete("Revise Anki cards")
  await taxa.expectOccurrences("H-1", ["2026-01-06 DONE", "2026-01-05 DONE"])
})

test("a task made to repeat from its page, done and skipped there, with its history", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Revise Anki cards", { domain: "H" })
  const tab = await taxa.openTab("Matt")
  let detail = await tab.openTask("H-1")

  await detail.setRepeat("Every day")
  await detail.expectRepeat("Every day")
  await detail.expectHistory(["Mon 5 Jan: due"], ["Nothing yet", "Due today"])
  await detail.setStatus(TaskStatus.DONE)
  await detail.expectHistory(["Mon 5 Jan: done"], ["1 of 1 done", "Next tomorrow"])

  await taxa.advance(DAY)
  detail = await tab.openTask("H-1")
  await detail.skipThisTime()
  await detail.expectHistory(["Mon 5 Jan: done", "Tue 6 Jan: skipped"], ["1 of 1 done", "1 skipped", "Next tomorrow"])
  await detail.keyboard.press("mod+z")
  await detail.expectHistory(["Mon 5 Jan: done", "Tue 6 Jan: due"], ["1 of 1 done", "Due today"])
  await taxa.expectTask("H-1", { scheduled: "2026-01-06" })

  await detail.typeRepeat("every monday and thursday")
  await detail.expectRepeat("Every Monday and Thursday")
  await detail.expectActivity([
    "Matt created this",
    "Matt set it to repeat every day and set scheduled to Mon 5 Jan",
    "Matt did Mon 5 Jan, and moved it to Tue 6 Jan",
    "Matt skipped Tue 6 Jan, and moved it to Wed 7 Jan",
    "Matt undid change 4: put it back to Tue 6 Jan",
    "Matt set it to repeat every Monday and Thursday"
  ])
  await detail.expectAccessible()
})

test("taking a repeating task out of today's plan skips it this time", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Revise Anki cards", { domain: "H", repeat: DAILY })
  await taxa.matt.addTask("Fix the tap", { domain: "H", scheduled: "2026-01-05" })
  const today = await (await taxa.openTab("Matt")).openInbox().then((inbox) => inbox.sidebar.openList("Today"))
  const planning = await today.planToday()
  await planning.plan.expectPlan(["1 Revise Anki cards", "2 Fix the tap"])
  await planning.plan.remove("Revise Anki cards")
  await planning.plan.expectPlan(["1 Fix the tap"])
  await taxa.expectTask("H-1", { scheduled: "2026-01-06" })
  await taxa.expectOccurrences("H-1", ["2026-01-05 SKIPPED"])
})

test("days missed show on Today and in the history, and are recorded with its next change", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Revise Anki cards", { domain: "H", repeat: DAILY })
  await taxa.matt.addTask("Put the bins out", {
    domain: "H",
    repeat: { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }
  })
  taxa.server.advance(3 * DAY)
  const tab = await taxa.openTab("Matt")
  const today = await tab.openInbox().then((inbox) => inbox.sidebar.openList("Today"))
  await today.expectHighlights("Revise Anki cards", "Missed 3 days")
  await today.expectRepeats("Revise Anki cards", "Every day")
  await today.expectHighlights("Put the bins out", "Carried over from Mon 5 Jan")
  await today.expectRepeats("Put the bins out", "Every Monday")

  const detail = await tab.openTask("H-1")
  await detail.expectHistory(
    ["Mon 5 Jan: missed", "Tue 6 Jan: missed", "Wed 7 Jan: missed", "Thu 8 Jan: due"],
    ["0 of 3 done", "Due today"]
  )
  await detail.setStatus(TaskStatus.DONE)
  await detail.expectHistory(
    ["Mon 5 Jan: missed", "Tue 6 Jan: missed", "Wed 7 Jan: missed", "Thu 8 Jan: done"],
    ["1 of 4 done", "Next tomorrow"]
  )
  await detail.setMissedDays("CARRY_OVER")
  await taxa.expectTask("H-1", { repeat: { ...DAILY, missed: MissedDays.CARRY_OVER, starts: "2026-01-05" } })
  await detail.expectActivity([
    "Matt created this",
    "Matt did Thu 8 Jan, and moved it to Fri 9 Jan; recorded 3 days, Mon 5 Jan to Wed 7 Jan as missed",
    "Matt set it to carry missed days over"
  ])
})

test("a task made to repeat monthly on a weekday as it falls in the month, or typed", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Review the bank account", { domain: "H" })
  const detail = await (await taxa.openTab("Matt")).openTask("H-1")

  // Today, Monday 5 January, is the month's first Monday.
  await detail.setRepeat("Monthly on the first Monday")
  await detail.expectRepeat("Monthly on the first Monday")
  await taxa.expectTask("H-1", { scheduled: "2026-01-05" })

  await detail.typeRepeat("monthly on the last working day")
  await detail.expectRepeat("Monthly on the last working day")
})

test("all of a repeating task's history: its streaks, a year of days, and when and by whom each was done", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Revise Anki cards", { domain: "H", repeat: DAILY })
  // Monday to Thursday: done, skipped, done, done; then Friday goes by.
  const { DONE, SKIPPED } = OccurrenceOutcome
  for (const outcome of [DONE, SKIPPED, DONE, DONE] as const) {
    const { scheduled } = await taxa.matt.client.task("H-1")
    await taxa.matt.client.recordOccurrence("H-1", { outcome, date: scheduled })
    taxa.server.advance(DAY)
  }
  taxa.server.advance(DAY)
  const days = ["Mon 5 Jan: done", "Tue 6 Jan: skipped", "Wed 7 Jan: done", "Thu 8 Jan: done", "Fri 9 Jan: missed"]

  const detail = await (await taxa.openTab("Matt")).openTask("H-1")
  await detail.expectHistory(
    [...days, "Sat 10 Jan: due"],
    ["3 of 4 done", "75% · 1 skipped", "0 days", "Longest 3 days"]
  )
  const history = await detail.openHistory()
  await history.expectFigure("Current streak", "0 days")
  await history.expectFigure("Longest streak", "3 days", "Mon 5 Jan to Thu 8 Jan")
  await history.expectFigure("Since Mon 5 Jan", "75%", "3 of 4 done, 1 skipped")
  await history.expectDays([...days, "Sat 10 Jan: due"])
  await history.expectChosen("Fri 9 Jan", "It's recorded as missed when it next changes")
  await history.choose("Wed 7 Jan: done")
  await history.expectChosen("Wed 7 Jan", "by Matt")
  await history.keyboard.press("ArrowDown")
  await history.expectChosen("Thu 8 Jan", "Done on Thu 8 Jan at")
  await history.expectAccessible()

  const back = await history.backToTask()
  await back.expectRepeat("Every day")
})

test("a day gone by, opened from the task's page, marked done after all, then undone", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Revise Anki cards", { domain: "H", repeat: DAILY })
  // Monday and Tuesday done; Wednesday goes by, and Thursday's done. It's Friday.
  for (const advance of [DAY, 2 * DAY, DAY]) {
    const { scheduled } = await taxa.matt.client.task("H-1")
    await taxa.matt.client.recordOccurrence("H-1", { outcome: OccurrenceOutcome.DONE, date: scheduled })
    taxa.server.advance(advance)
  }

  const detail = await (await taxa.openTab("Matt")).openTask("H-1")
  await detail.expectHistory(
    ["Mon 5 Jan: done", "Tue 6 Jan: done", "Wed 7 Jan: missed", "Thu 8 Jan: done", "Fri 9 Jan: due"],
    ["3 of 4 done", "1 day"]
  )
  const history = await detail.openHistoryDay("Wed 7 Jan: missed")
  await history.expectChosen("Wed 7 Jan", "Recorded as missed on Thu 8 Jan")
  await history.markDone()
  await history.expectChosen("Wed 7 Jan", "Done on Wed 7 Jan, recorded Fri 9 Jan at")
  await history.expectFigure("Current streak", "4 days")
  await taxa.expectOccurrences("H-1", ["2026-01-08 DONE", "2026-01-07 DONE", "2026-01-06 DONE", "2026-01-05 DONE"])
  await history.expectAccessible()

  await history.keyboard.press("mod+z")
  await history.expectChosen("Wed 7 Jan", "Recorded as missed on Thu 8 Jan")
  await history.expectFigure("Current streak", "1 day")

  // Today's, done from here, moves it on.
  await history.choose("Fri 9 Jan: due")
  await history.markDone()
  await history.expectChosen("Fri 9 Jan", "Done on Fri 9 Jan at")
  await taxa.expectTask("H-1", { scheduled: "2026-01-10" })
})

test("one that comes round every 2 weeks shows each time and how late; one counted from when it's done, the days between", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Put the bins out", {
    domain: "H",
    repeat: { every: 2, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }
  })
  await taxa.matt.addTask("Water the ferns", {
    domain: "H",
    repeat: { every: 3, unit: RepeatUnit.DAY, from: RepeatFrom.COMPLETION }
  })
  const done = async (ref: string): Promise<void> => {
    const { scheduled } = await taxa.matt.client.task(ref)
    await taxa.matt.client.recordOccurrence(ref, { outcome: OccurrenceOutcome.DONE, date: scheduled })
  }
  await done("H-1")
  await done("H-2")
  taxa.server.advance(4 * DAY)
  await done("H-2")
  taxa.server.advance(3 * DAY)
  await done("H-2")
  // Tuesday 20th: the bins, a day late.
  taxa.server.advance(8 * DAY)
  await done("H-1")

  const tab = await taxa.openTab("Matt")
  const bins = await tab.openTask("H-1")
  await bins.expectHistory(
    ["Mon 5 Jan: done", "Mon 19 Jan: done, +1 day late"],
    ["Last 12 times", "2 of 2 done", "Next Mon 2 Feb"]
  )
  const ferns = await tab.openTask("H-2")
  await ferns.expectHistory(
    ["Fri 9 Jan: done 4 days after the time before", "Mon 12 Jan: done 3 days after the time before"],
    ["3 of 3 done"]
  )
  await ferns.expectAccessible()
})

const THREE_TIMES = { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE, times: 3 }

test("a task repeating some times a week waits quietly in Today until it needs every day left", async ({ taxa }) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Go running", { domain: "H", repeat: THREE_TIMES })
  await taxa.matt.addTask("Fix the tap", { domain: "H", scheduled: "2026-01-05" })
  const tab = await taxa.openTab("Matt")
  let today = await (await tab.openInbox()).sidebar.openList("Today")
  await today.expectGroups([
    ["Today", ["H-2 Fix the tap"]],
    ["This week", ["H-1 Go running"]]
  ])
  await today.expectWhen("Go running", "0 of 3 this week")
  await today.expectAccessible()

  await today.complete("Go running")
  await today.expectGroups([
    ["Today", ["H-2 Fix the tap"]],
    ["This week", ["✓ H-1 Go running"]]
  ])
  await today.expectWhen("Go running", "1 of 3 this week")
  await taxa.expectOccurrences("H-1", ["2026-01-05 DONE"])

  // Saturday, with two to go and two days left: it's needed today.
  await taxa.advance(5 * DAY)
  today = await (await tab.openInbox()).sidebar.openList("Today")
  await today.expectTasks(["H-1 Go running", "H-2 Fix the tap"])
  await today.expectWhen("Go running", "1 of 3: 2 to go, 2 days left")
})

test("a task repeating some times a week has its weeks in its history, and any day gone by can be marked", async ({
  taxa
}) => {
  await taxa.matt.addDomain("Home", "H")
  await taxa.matt.addTask("Go running", { domain: "H", repeat: THREE_TIMES })
  await taxa.matt.client.recordOccurrence("H-1", { outcome: OccurrenceOutcome.DONE })
  await taxa.advance(5 * DAY)
  const tab = await taxa.openTab("Matt")
  const detail = await tab.openTask("H-1")
  await detail.expectRepeat("3 times a week")
  await detail.expectHistory(
    [
      "Mon 5 Jan: done",
      "Tue 6 Jan: nothing recorded",
      "Wed 7 Jan: nothing recorded",
      "Thu 8 Jan: nothing recorded",
      "Fri 9 Jan: nothing recorded",
      "Sat 10 Jan: due"
    ],
    ["1 of 3", "2 to go, 2 days left", "None yet"]
  )

  const history = await detail.openHistoryDay("Thu 8 Jan: nothing recorded")
  await history.expectChosen("Thu 8 Jan", "Nothing's recorded for it")
  await history.markDone()
  await taxa.expectOccurrences("H-1", ["2026-01-08 DONE", "2026-01-05 DONE"])
  await history.expectWeeks(["Week of Mon 5 Jan 2 of 3 This week"])
  await history.expectFigure("This week", "2 of 3")
  await history.expectAccessible()

  const back = await history.backToTask()
  await back.askMoreTimesAWeek()
  await back.expectRepeat("4 times a week")
  await taxa.expectTask("H-1", {
    repeat: { ...THREE_TIMES, times: 4, starts: "2026-01-05", missed: MissedDays.CARRY_OVER }
  })
})
