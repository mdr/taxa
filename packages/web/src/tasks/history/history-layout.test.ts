import { describe, expect, it } from "vite-plus/test"
import { addDays } from "@taxa/shared/dates/plain-date"
import type { HistoryEntry } from "@taxa/shared/tasks/history/history"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit, type Repeat } from "@taxa/shared/tasks/repeat"
import { makeOccurrence } from "@taxa/shared/test-support/make-occurrence"
import {
  DayMark,
  doneText,
  gapsOf,
  HistoryView,
  historyView,
  markedWeeks,
  monthStarts,
  recentTally,
  stepChoice,
  targetDays
} from "./history-layout.ts"

const { DONE, SKIPPED, MISSED } = OccurrenceOutcome

const repeat = (fields: Partial<Repeat>): Repeat => ({
  every: 1,
  unit: RepeatUnit.DAY,
  from: RepeatFrom.SCHEDULE,
  starts: "2026-01-05",
  ...fields
})

/** Entries a day apart from Monday 5 January, one per outcome. */
const days = (...outcomes: OccurrenceOutcome[]): HistoryEntry[] =>
  outcomes.map((outcome, i) => ({ date: addDays("2026-01-05", i), outcome }))

describe("historyView", () => {
  it("draws by the week what comes round every day or on days of the week", () => {
    expect(historyView(repeat({}))).toBe(HistoryView.WEEKS)
    expect(historyView(repeat({ unit: RepeatUnit.WEEK }))).toBe(HistoryView.WEEKS)
  })

  it("draws a mark per time for what's further apart, and the days between for what counts from when it's done", () => {
    expect(historyView(repeat({ unit: RepeatUnit.WEEK, every: 2 }))).toBe(HistoryView.OCCURRENCES)
    expect(historyView(repeat({ every: 3 }))).toBe(HistoryView.OCCURRENCES)
    expect(historyView(repeat({ unit: RepeatUnit.MONTH }))).toBe(HistoryView.OCCURRENCES)
    expect(historyView(repeat({ from: RepeatFrom.COMPLETION, every: 3 }))).toBe(HistoryView.GAPS)
  })
})

describe("markedWeeks", () => {
  it("marks each day of the weeks up to this one: what became of it, due, or nothing that day", () => {
    // Monday, Wednesday and Friday, from Wednesday 7 January; today is Wednesday 14th, and due.
    const entries = [
      { date: "2026-01-07", outcome: DONE },
      { date: "2026-01-09", outcome: MISSED },
      { date: "2026-01-12", outcome: SKIPPED }
    ]
    const weeks = markedWeeks(entries, 2, { today: "2026-01-14", due: "2026-01-14" })
    expect(weeks.map(({ monday }) => monday)).toEqual(["2026-01-05", "2026-01-12"])
    expect(weeks.map(({ days }) => days.map(({ mark }) => mark))).toEqual([
      [DayMark.BEFORE, DayMark.BEFORE, DayMark.DONE, DayMark.NOT_DUE, DayMark.MISSED, DayMark.NOT_DUE, DayMark.NOT_DUE],
      [
        DayMark.SKIPPED,
        DayMark.NOT_DUE,
        DayMark.DUE,
        DayMark.TO_COME,
        DayMark.TO_COME,
        DayMark.TO_COME,
        DayMark.TO_COME
      ]
    ])
    expect(weeks[0]!.days[2]!.entry).toBe(entries[0])
  })

  it("begins on the day it's due, with nothing yet", () => {
    const [week] = markedWeeks([], 1, { today: "2026-01-07", due: "2026-01-07" })
    expect(week!.days.slice(0, 3).map(({ mark }) => mark)).toEqual([DayMark.BEFORE, DayMark.BEFORE, DayMark.DUE])
  })
})

describe("monthStarts", () => {
  it("finds the weeks in which a month begins", () => {
    const weeks = markedWeeks([], 6, { today: "2026-02-04", due: undefined })
    expect(monthStarts(weeks)).toEqual([
      { week: 0, first: "2026-01-01" },
      { week: 4, first: "2026-02-01" }
    ])
  })
})

describe("gapsOf", () => {
  it("counts the days between the days it was actually done, passing over skips and misses", () => {
    const entries: HistoryEntry[] = [
      { date: "2026-01-05", outcome: DONE },
      { date: "2026-01-08", outcome: SKIPPED },
      {
        date: "2026-01-09",
        outcome: DONE,
        occurrence: makeOccurrence("2026-01-09", { on: "2026-01-10" })
      },
      { date: "2026-01-13", outcome: MISSED },
      { date: "2026-01-14", outcome: DONE }
    ]
    expect(gapsOf(entries).map(({ entry, days }) => [entry.date, days])).toEqual([
      ["2026-01-09", 5],
      ["2026-01-14", 4]
    ])
    expect(gapsOf(entries.slice(0, 1))).toEqual([])
  })
})

describe("targetDays", () => {
  it("is about how many days it asks for between times", () => {
    expect(targetDays(repeat({ every: 3, from: RepeatFrom.COMPLETION }))).toBe(3)
    expect(targetDays(repeat({ every: 2, unit: RepeatUnit.WEEK }))).toBe(14)
  })
})

describe("recentTally", () => {
  it("counts the last 30 days for one drawn by the week, and its last 12 times for any other", () => {
    const entries = [
      ...days(MISSED, DONE),
      ...days(...Array<OccurrenceOutcome>(12).fill(DONE)).map((entry) => ({
        ...entry,
        date: addDays(entry.date, 40)
      }))
    ]
    expect(recentTally(HistoryView.WEEKS, entries, "2026-02-26")).toEqual({
      label: "Last 30 days",
      tally: { done: 12, skipped: 0, missed: 0 }
    })
    expect(recentTally(HistoryView.OCCURRENCES, entries, "2026-02-26")).toEqual({
      label: "Last 12 times",
      tally: { done: 12, skipped: 0, missed: 0 }
    })
  })
})

describe("doneText", () => {
  it("says how many of those done or missed were done", () => {
    expect(doneText({ done: 26, skipped: 2, missed: 3 })).toBe("26 of 29 done")
    expect(doneText({ done: 0, skipped: 1, missed: 0 })).toBe("Nothing yet")
  })
})

describe("stepChoice", () => {
  const choosable = new Set(["2026-01-05", "2026-01-07", "2026-01-12", "2026-01-14"])
  const range = { first: "2026-01-05", last: "2026-01-18" }

  it("moves to the nearest day that can be chosen, a day or a week at a time", () => {
    expect(stepChoice(choosable, "2026-01-05", 1, range)).toBe("2026-01-07")
    expect(stepChoice(choosable, "2026-01-07", 7, range)).toBe("2026-01-14")
    expect(stepChoice(choosable, "2026-01-14", -1, range)).toBe("2026-01-12")
  })

  it("stays put with nothing further that way", () => {
    expect(stepChoice(choosable, "2026-01-14", 1, range)).toBe("2026-01-14")
    expect(stepChoice(choosable, "2026-01-05", -7, range)).toBe("2026-01-05")
  })
})
