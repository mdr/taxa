import { describe, expect, it } from "vite-plus/test"
import type { IsoDate } from "../../dates/plain-date.ts"
import { OccurrenceOutcome } from "../repeat.ts"
import {
  isQuietThisWeek,
  nextForWeek,
  thisWeek,
  WeekOutcome,
  weekProgress,
  weeksMet,
  weeksOf,
  WeekState,
  weekText
} from "./weeks.ts"

interface Day {
  date: IsoDate
  outcome: OccurrenceOutcome
  target?: number | undefined
}

const done = (date: IsoDate, target?: number): Day => ({ date, outcome: OccurrenceOutcome.DONE, target })
const skipped = (date: IsoDate): Day => ({ date, outcome: OccurrenceOutcome.SKIPPED })

// Mon 4 Jan 2027 to Sun 10 Jan.
describe("weekProgress", () => {
  it("is open with days to spare, counting only this week's", () => {
    expect(weekProgress(3, [done("2027-01-03")], "2027-01-04")).toEqual({
      starts: "2027-01-04",
      target: 3,
      done: 0,
      daysLeft: 7,
      state: WeekState.OPEN
    })
  })

  it("rests till tomorrow once today's done or skipped", () => {
    expect(weekProgress(3, [done("2027-01-05")], "2027-01-05").state).toBe(WeekState.RESTING)
    expect(weekProgress(3, [skipped("2027-01-05")], "2027-01-05").state).toBe(WeekState.RESTING)
  })

  it("is tight with as many to go as days left, and out of reach with more", () => {
    expect(weekProgress(3, [done("2027-01-05")], "2027-01-09")).toMatchObject({
      done: 1,
      daysLeft: 2,
      state: WeekState.TIGHT
    })
    expect(weekProgress(3, [done("2027-01-05")], "2027-01-10").state).toBe(WeekState.OUT_OF_REACH)
  })

  it("is met once done as many times as it asks", () => {
    const week = [done("2027-01-04"), done("2027-01-05"), done("2027-01-06")]
    expect(weekProgress(3, week, "2027-01-06").state).toBe(WeekState.MET)
  })
})

describe("nextForWeek", () => {
  it("is today, tomorrow once today's recorded, or next Monday once met", () => {
    expect(nextForWeek(weekProgress(3, [], "2027-01-06"), "2027-01-06")).toBe("2027-01-06")
    expect(nextForWeek(weekProgress(3, [done("2027-01-06")], "2027-01-06"), "2027-01-06")).toBe("2027-01-07")
    expect(nextForWeek(weekProgress(1, [done("2027-01-06")], "2027-01-06"), "2027-01-06")).toBe("2027-01-11")
  })

  it("is Monday after a Sunday rested", () => {
    expect(nextForWeek(weekProgress(3, [skipped("2027-01-10")], "2027-01-10"), "2027-01-10")).toBe("2027-01-11")
  })
})

describe("weeksOf", () => {
  it("tallies each week, the latest first, each against the target it was done towards", () => {
    const occurrences = [
      done("2026-12-24", 2),
      done("2026-12-28", 2),
      done("2026-12-30", 2),
      done("2027-01-05", 3),
      skipped("2027-01-06")
    ]
    expect(weeksOf({ times: 3, starts: "2026-12-24" }, occurrences, "2027-01-06")).toEqual([
      { starts: "2027-01-04", done: 1, target: 3, outcome: WeekOutcome.GOING },
      { starts: "2026-12-28", done: 2, target: 2, outcome: WeekOutcome.MET },
      { starts: "2026-12-21", done: 1, target: 2, outcome: WeekOutcome.PART }
    ])
  })

  it("counts a week with none done as missed against what it asks now", () => {
    const weeks = weeksOf({ times: 3, starts: "2026-12-21" }, [], "2027-01-04")
    expect(weeks.map(({ outcome, target }) => [outcome, target])).toEqual([
      [WeekOutcome.GOING, 3],
      [WeekOutcome.MISSED, 3],
      [WeekOutcome.MISSED, 3]
    ])
  })
})

describe("weeksMet", () => {
  it("counts weeks met and missed, and those met running, leaving out this one and a part week", () => {
    const weeks = [
      { starts: "2027-01-04", done: 1, target: 3, outcome: WeekOutcome.GOING },
      { starts: "2026-12-28", done: 4, target: 3, outcome: WeekOutcome.MET },
      { starts: "2026-12-21", done: 3, target: 3, outcome: WeekOutcome.MET },
      { starts: "2026-12-14", done: 1, target: 3, outcome: WeekOutcome.MISSED },
      { starts: "2026-12-07", done: 2, target: 2, outcome: WeekOutcome.MET },
      { starts: "2026-11-30", done: 1, target: 2, outcome: WeekOutcome.PART }
    ]
    expect(weeksMet(weeks)).toEqual({ streak: 2, met: 3, counted: 4 })
  })
})

describe("weekText", () => {
  it("says how the week stands", () => {
    expect(weekText(weekProgress(3, [done("2027-01-05")], "2027-01-06"))).toBe("1 of 3 this week")
    expect(weekText(weekProgress(3, [done("2027-01-05")], "2027-01-09"))).toBe("1 of 3: 2 to go, 2 days left")
    expect(weekText(weekProgress(3, [done("2027-01-05"), done("2027-01-09")], "2027-01-10"))).toBe(
      "2 of 3: 1 to go, last day"
    )
    expect(weekText(weekProgress(3, [done("2027-01-05")], "2027-01-10"))).toBe("1 of 3: 3 is out of reach this week")
    expect(weekText(weekProgress(1, [done("2027-01-05")], "2027-01-06"))).toBe("1 of 1 this week: met")
  })
})

describe("thisWeek", () => {
  it("is only for a task repeating some times a week, and is quiet unless tight or met", () => {
    expect(thisWeek({ repeat: {} }, "2027-01-06")).toBeUndefined()
    const week = thisWeek({ repeat: { times: 3 }, recentOccurrences: [] }, "2027-01-06")
    expect(week).toMatchObject({ done: 0, state: WeekState.OPEN })
    expect(isQuietThisWeek(week)).toBe(true)
    expect(isQuietThisWeek(thisWeek({ repeat: { times: 3 } }, "2027-01-09"))).toBe(true)
    expect(isQuietThisWeek(thisWeek({ repeat: { times: 3 } }, "2027-01-08"))).toBe(false)
  })
})
