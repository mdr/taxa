import { describe, expect, it } from "vite-plus/test"
import { addDays, type IsoDate } from "@taxa/shared/dates/plain-date"
import type { HistoryEntry } from "@taxa/shared/tasks/history/history"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { makeOccurrence } from "@taxa/shared/test-support/make-occurrence"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { historyLines, weekGrid, weeksSince } from "./history-format.ts"

const { DONE, SKIPPED, MISSED } = OccurrenceOutcome

// Friday 16 January 2026.
const today = "2026-01-16"

const task = makeTask({
  title: "Revise Anki cards",
  repeat: { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE, starts: "2026-01-05" }
})

/** Entries a day apart from Monday 5 January, one per outcome. */
const days = (...outcomes: OccurrenceOutcome[]): HistoryEntry[] =>
  outcomes.map((outcome, i) => {
    const date: IsoDate = addDays("2026-01-05", i)
    return { date, outcome, occurrence: makeOccurrence(date, { outcome }) }
  })

describe("historyLines", () => {
  it("lists every time it came round, the latest first, under its streak and what it came to", () => {
    const entries = days(DONE, DONE, DONE, MISSED, DONE, SKIPPED, DONE, DONE, DONE, DONE, DONE)
    expect(historyLines({ task, entries, since: undefined, due: today, today })).toBe(
      [
        "H-1  Revise Anki cards",
        "Every day; missed days skipped",
        "",
        "Streak    6 days; longest 6 days (Fri 9 Jan – Thu 15 Jan)",
        "Since     Mon 5 Jan: 9 of 10 done (90%), 1 skipped",
        "",
        "Fri 16 Jan  due",
        "Thu 15 Jan  done",
        "Wed 14 Jan  done",
        "Tue 13 Jan  done",
        "Mon 12 Jan  done",
        "Sun 11 Jan  done",
        "Sat 10 Jan  skipped",
        "Fri 9 Jan   done",
        "Thu 8 Jan   missed",
        "Wed 7 Jan   done",
        "Tue 6 Jan   done",
        "Mon 5 Jan   done"
      ].join("\n")
    )
  })

  it("lists and counts only from --since, says when one was recorded on another day, and keeps the streak whole", () => {
    const entries = days(DONE, DONE, MISSED, DONE)
    entries[2]!.occurrence = makeOccurrence("2026-01-07", { outcome: MISSED, on: "2026-01-08" })
    const lines = historyLines({ task, entries, since: "2026-01-07", due: undefined, today }).split("\n")
    expect(lines.slice(3)).toEqual([
      "Streak    1 day; longest 2 days (Mon 5 Jan – Tue 6 Jan)",
      "Since     Wed 7 Jan: 1 of 2 done (50%)",
      "",
      "Thu 8 Jan  done",
      "Wed 7 Jan  missed (on Thu 8 Jan)"
    ])
  })

  it("says so when there's nothing yet", () => {
    expect(historyLines({ task, entries: [], since: undefined, due: today, today }).split("\n").slice(3)).toEqual([
      "Streak    0 days",
      "Since     nothing yet",
      "",
      "Fri 16 Jan  due"
    ])
  })
})

describe("weekGrid", () => {
  it("marks each day of the weeks since a Monday, with how many were done each week", () => {
    const entries = days(DONE, DONE, DONE, MISSED, DONE, SKIPPED, DONE, DONE, DONE, DONE, DONE)
    const since = weeksSince(2, today)
    expect(since).toBe("2026-01-05")
    expect(weekGrid({ task, entries, since, due: today, today }).split("\n").slice(5)).toEqual([
      "",
      "Week of  M T W T F S S   Done",
      "5 Jan    ✓ ✓ ✓ ✗ ✓ – ✓   5 of 6",
      "12 Jan   ✓ ✓ ✓ ✓ ○       4 of 4",
      "",
      "✓ done   – skipped   ✗ missed   ○ due"
    ])
  })
})
