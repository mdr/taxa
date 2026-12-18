import { describe, expect, it } from "vite-plus/test"
import type { IsoDate } from "../../dates/plain-date.ts"
import { makeOccurrence } from "../../test-support/make-occurrence.ts"
import { makeTask } from "../../test-support/make-task.ts"
import { TaskStatus } from "../task.ts"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit, type Repeat } from "../repeat.ts"
import {
  currentStreak,
  daysLate,
  dueOf,
  historyOf,
  longestStreak,
  percentDone,
  shareDone,
  tallyByWeekday,
  tallyOf,
  type HistoryEntry
} from "./history.ts"

const { DONE, SKIPPED, MISSED } = OccurrenceOutcome

const daily: Repeat = { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE, starts: "2026-01-05" }

/** Entries a day apart from Monday 5 January, one per outcome. */
const days = (...outcomes: OccurrenceOutcome[]): HistoryEntry[] =>
  outcomes.map((outcome, i) => ({ date: `2026-01-${String(5 + i).padStart(2, "0")}`, outcome }))

describe("historyOf", () => {
  it("puts recorded occurrences oldest first, then the days missed that the next change will record", () => {
    const task = makeTask({ repeat: daily, scheduled: "2026-01-07" })
    const occurrences = [makeOccurrence("2026-01-06", { outcome: SKIPPED }), makeOccurrence("2026-01-05")]
    const history = historyOf(task, occurrences, "2026-01-09")
    expect(history.map(({ date, outcome }) => [date, outcome])).toEqual([
      ["2026-01-05", DONE],
      ["2026-01-06", SKIPPED],
      ["2026-01-07", MISSED],
      ["2026-01-08", MISSED]
    ])
    expect(history[0]!.occurrence).toBe(occurrences[1])
    expect(history[2]!.occurrence).toBeUndefined()
  })

  it("adds nothing for a task that's up to date", () => {
    const task = makeTask({ repeat: daily, scheduled: "2026-01-09" })
    expect(historyOf(task, [makeOccurrence("2026-01-08")], "2026-01-09")).toHaveLength(1)
  })
})

describe("tallyOf", () => {
  it("counts each outcome, from a date and before another if given", () => {
    const history = days(DONE, DONE, SKIPPED, MISSED, DONE)
    expect(tallyOf(history)).toEqual({ done: 3, skipped: 1, missed: 1 })
    expect(tallyOf(history, "2026-01-07")).toEqual({ done: 1, skipped: 1, missed: 1 })
    expect(tallyOf(history, "2026-01-06", "2026-01-08")).toEqual({ done: 1, skipped: 1, missed: 0 })
  })
})

describe("shareDone", () => {
  it("leaves skips out", () => {
    expect(shareDone({ done: 3, skipped: 5, missed: 1 })).toBe(0.75)
    expect(percentDone({ done: 2, skipped: 0, missed: 1 })).toBe("67%")
  })

  it("is undefined with nothing done or missed", () => {
    expect(shareDone({ done: 0, skipped: 2, missed: 0 })).toBeUndefined()
    expect(percentDone({ done: 0, skipped: 0, missed: 0 })).toBe("–")
  })
})

describe("streaks", () => {
  it("aren't broken by a skip, and are by a miss", () => {
    const history = days(DONE, MISSED, DONE, SKIPPED, DONE, DONE)
    expect(currentStreak(history)).toBe(3)
    expect(longestStreak(history)).toEqual({ done: 3, from: "2026-01-07", to: "2026-01-10" })
  })

  it("are none just after a miss, though the longest stays", () => {
    const history = days(DONE, DONE, MISSED)
    expect(currentStreak(history)).toBe(0)
    expect(longestStreak(history)).toEqual({ done: 2, from: "2026-01-05", to: "2026-01-06" })
  })

  it("take the latest of equals as the longest, and there's none if it's never been done", () => {
    expect(longestStreak(days(DONE, MISSED, DONE))).toEqual({ done: 1, from: "2026-01-07", to: "2026-01-07" })
    expect(longestStreak(days(SKIPPED, MISSED))).toBeUndefined()
    expect(currentStreak([])).toBe(0)
  })
})

describe("tallyByWeekday", () => {
  it("counts each day of the week, Monday first", () => {
    const byWeekday = tallyByWeekday(days(DONE, MISSED, DONE, DONE, DONE, SKIPPED, MISSED, DONE))
    expect(byWeekday[0]).toEqual({ done: 2, skipped: 0, missed: 0 })
    expect(byWeekday[1]).toEqual({ done: 0, skipped: 0, missed: 1 })
    expect(byWeekday[6]).toEqual({ done: 0, skipped: 0, missed: 1 })
  })
})

describe("daysLate", () => {
  const late = (date: IsoDate, on: IsoDate, outcome = DONE): number =>
    daysLate({ date, outcome, occurrence: makeOccurrence(date, { on, outcome }) })

  it("is how long after its date it was done", () => {
    expect(late("2026-01-05", "2026-01-07")).toBe(2)
    expect(late("2026-01-05", "2026-01-05")).toBe(0)
  })

  it("is nothing for one done early, or not done", () => {
    expect(late("2026-01-05", "2026-01-04")).toBe(0)
    expect(late("2026-01-05", "2026-01-07", SKIPPED)).toBe(0)
    expect(daysLate({ date: "2026-01-05", outcome: MISSED })).toBe(0)
  })
})

describe("dueOf", () => {
  it("is its date if that's today or before, or the latest it's come round for one that skips missed days", () => {
    expect(dueOf(makeTask({ repeat: daily, scheduled: "2026-01-09" }), "2026-01-09")).toBe("2026-01-09")
    expect(dueOf(makeTask({ repeat: daily, scheduled: "2026-01-07" }), "2026-01-09")).toBe("2026-01-09")
  })

  it("is none for one to come, under way, or that doesn't repeat", () => {
    expect(dueOf(makeTask({ repeat: daily, scheduled: "2026-01-10" }), "2026-01-09")).toBeUndefined()
    expect(
      dueOf(makeTask({ repeat: daily, scheduled: "2026-01-09", status: TaskStatus.IN_PROGRESS }), "2026-01-09")
    ).toBeUndefined()
    expect(dueOf(makeTask({ scheduled: "2026-01-09" }), "2026-01-09")).toBeUndefined()
  })
})
