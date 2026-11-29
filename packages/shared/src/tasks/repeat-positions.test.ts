import { describe, expect, it } from "vite-plus/test"
import {
  firstOccurrence,
  MissedDays,
  nextOccurrence,
  OccurrenceOutcome,
  RepeatFrom,
  RepeatRequestSchema,
  RepeatSchema,
  repeatOf,
  repeatText,
  RepeatUnit,
  Weekday,
  WEEKDAYS,
  type Repeat,
  type RepeatRequest
} from "./repeat.ts"
import { repeatFromPhrase } from "./repeat-phrases.ts"

const DONE = OccurrenceOutcome.DONE
const WORKING_DAYS = WEEKDAYS.slice(0, 5)

const monthly = (
  request: Omit<RepeatRequest, "from" | "unit" | "every"> & { every?: number },
  starts: string
): Repeat => repeatOf({ every: 1, ...request, unit: RepeatUnit.MONTH, from: RepeatFrom.SCHEDULE }, starts)

/** The occurrences after `from`, each done on its day. */
const following = (repeat: Repeat, from: string, count: number): string[] => {
  const dates: string[] = []
  let scheduled = from
  for (let index = 0; index < count; index++) {
    scheduled = nextOccurrence(repeat, { scheduled, today: scheduled, outcome: DONE })
    dates.push(scheduled)
  }
  return dates
}

describe("monthly by position", () => {
  it("falls on the first Saturday, the 1st when that's a Saturday, the 7th when the 1st is a Sunday", () => {
    const firstSaturday = monthly({ weekdays: [Weekday.SATURDAY], position: 1 }, "2026-07-01")
    expect(firstOccurrence(firstSaturday, "2026-07-01")).toBe("2026-07-04")
    expect(following(firstSaturday, "2026-07-04", 5)).toEqual([
      "2026-08-01",
      "2026-09-05",
      "2026-10-03",
      "2026-11-07",
      "2026-12-05"
    ])
  })

  it("falls on the last Friday of long and short months, and the last Tuesday on 29 February", () => {
    const lastFriday = monthly({ weekdays: [Weekday.FRIDAY], position: -1 }, "2026-01-01")
    expect(following(lastFriday, "2026-01-30", 4)).toEqual(["2026-02-27", "2026-03-27", "2026-04-24", "2026-05-29"])
    const lastTuesday = monthly({ weekdays: [Weekday.TUESDAY], position: -1 }, "2028-01-01")
    expect(following(lastTuesday, "2028-01-25", 1)).toEqual(["2028-02-29"])
  })

  it("counts any of its weekdays: the last working day, the first weekend day, the second Tuesday", () => {
    const payday = monthly({ weekdays: WORKING_DAYS, position: -1 }, "2026-10-01")
    expect(following(payday, "2026-10-30", 3)).toEqual(["2026-11-30", "2026-12-31", "2027-01-29"])
    const weekend = monthly({ weekdays: [Weekday.SUNDAY, Weekday.SATURDAY], position: 1 }, "2026-11-01")
    expect(firstOccurrence(weekend, "2026-11-01")).toBe("2026-11-01")
    const secondTuesday = monthly({ weekdays: [Weekday.TUESDAY], position: 2 }, "2026-12-01")
    expect(firstOccurrence(secondTuesday, "2026-12-01")).toBe("2026-12-08")
  })

  it("keeps in step every few months, across the year's end, counting from the month it starts", () => {
    const quarterly = monthly({ every: 3, weekdays: [Weekday.FRIDAY], position: -1 }, "2026-11-01")
    expect(firstOccurrence(quarterly, "2026-11-01")).toBe("2026-11-27")
    expect(following(quarterly, "2026-11-27", 2)).toEqual(["2027-02-26", "2027-05-28"])
    // Starting after November's, the next in step is February's.
    expect(firstOccurrence(quarterly, "2026-11-28")).toBe("2027-02-26")
  })

  it("done late, carried over it's one occurrence; skipping, it moves on to the next", () => {
    const carried = monthly({ weekdays: [Weekday.SATURDAY], position: 1 }, "2026-11-01")
    expect(nextOccurrence(carried, { scheduled: "2026-11-07", today: "2026-12-09", outcome: DONE })).toBe("2027-01-02")
    const skipping = monthly({ weekdays: [Weekday.SATURDAY], position: 1, missed: MissedDays.SKIP }, "2026-11-01")
    expect(
      nextOccurrence(skipping, { scheduled: "2026-11-07", today: "2026-11-20", outcome: OccurrenceOutcome.SKIPPED })
    ).toBe("2026-12-05")
  })

  it("takes its days as given, not the start date's day of the month", () => {
    expect(monthly({ weekdays: [Weekday.FRIDAY, Weekday.MONDAY], position: 2 }, "2026-11-15")).toEqual({
      every: 1,
      unit: RepeatUnit.MONTH,
      from: RepeatFrom.SCHEDULE,
      weekdays: [Weekday.MONDAY, Weekday.FRIDAY],
      position: 2,
      missed: MissedDays.CARRY_OVER,
      starts: "2026-11-15"
    })
  })

  it("is only for monthly on a schedule, with weekdays and no day of the month", () => {
    const valid = (request: object): boolean =>
      RepeatRequestSchema.safeParse({ every: 1, unit: RepeatUnit.MONTH, from: RepeatFrom.SCHEDULE, ...request }).success
    expect(valid({ weekdays: [Weekday.SATURDAY], position: 1 })).toBe(true)
    expect(valid({ weekdays: [Weekday.SATURDAY], position: -1 })).toBe(true)
    expect(valid({ weekdays: [Weekday.SATURDAY], position: 5 })).toBe(false)
    expect(valid({ weekdays: [Weekday.SATURDAY], position: 0 })).toBe(false)
    expect(valid({ position: 1 })).toBe(false)
    expect(valid({ weekdays: [Weekday.SATURDAY] })).toBe(false)
    expect(valid({ weekdays: [Weekday.SATURDAY], position: 1, monthDay: 1 })).toBe(false)
    expect(valid({ weekdays: [Weekday.SATURDAY], position: 1, unit: RepeatUnit.WEEK })).toBe(false)
    expect(valid({ weekdays: [Weekday.SATURDAY], position: 1, from: RepeatFrom.COMPLETION })).toBe(false)
  })

  it("leaves a rule from before as it was", () => {
    const older = {
      every: 1,
      unit: "MONTH",
      from: "SCHEDULE",
      monthDay: 15,
      missed: "CARRY_OVER",
      starts: "2026-01-15"
    }
    expect(RepeatSchema.parse(older)).toEqual(older)
    expect(repeatText(RepeatSchema.parse(older))).toBe("Monthly on the 15th")
  })
})

describe("monthly by position, in words", () => {
  it("says which day", () => {
    expect(repeatText(monthly({ weekdays: [Weekday.SATURDAY], position: 1 }, "2026-11-01"))).toBe(
      "Monthly on the first Saturday"
    )
    expect(repeatText(monthly({ every: 3, weekdays: [Weekday.FRIDAY], position: -1 }, "2026-11-01"))).toBe(
      "Every 3 months on the last Friday"
    )
    expect(repeatText(monthly({ weekdays: WORKING_DAYS, position: -1 }, "2026-11-01"))).toBe(
      "Monthly on the last working day"
    )
    expect(repeatText(monthly({ weekdays: [Weekday.SATURDAY, Weekday.SUNDAY], position: 1 }, "2026-11-01"))).toBe(
      "Monthly on the first weekend day"
    )
    expect(repeatText(monthly({ weekdays: [Weekday.MONDAY, Weekday.FRIDAY], position: 2 }, "2026-11-01"))).toBe(
      "Monthly on the second Monday or Friday"
    )
    expect(repeatText(monthly({ monthDay: 31 }, "2026-11-01"))).toBe("Monthly on the last day")
  })

  it("understands it", () => {
    const month = { every: 1, unit: RepeatUnit.MONTH, from: RepeatFrom.SCHEDULE }
    expect(repeatFromPhrase("monthly on the first saturday")).toEqual({
      ...month,
      weekdays: [Weekday.SATURDAY],
      position: 1
    })
    expect(repeatFromPhrase("monthly on the 1st Saturday")).toMatchObject({ weekdays: [Weekday.SATURDAY], position: 1 })
    expect(repeatFromPhrase("every 3 months on the last friday")).toMatchObject({
      every: 3,
      weekdays: [Weekday.FRIDAY],
      position: -1
    })
    expect(repeatFromPhrase("monthly on the last working day")).toMatchObject({ weekdays: WORKING_DAYS, position: -1 })
    expect(repeatFromPhrase("every month on the first weekend day")).toMatchObject({
      weekdays: [Weekday.SATURDAY, Weekday.SUNDAY],
      position: 1
    })
    expect(repeatFromPhrase("monthly on the second monday or friday")).toMatchObject({
      weekdays: [Weekday.MONDAY, Weekday.FRIDAY],
      position: 2
    })
    expect(repeatFromPhrase("monthly on the last day")).toEqual({ ...month, monthDay: 31 })
    expect(repeatFromPhrase("monthly on the last day of the month")).toEqual({ ...month, monthDay: 31 })
    expect(repeatFromPhrase("monthly on the first tuesday of every month")).toMatchObject({ position: 1 })
  })

  it("turns down what it can't mean", () => {
    for (const phrase of [
      "monthly on the fifth saturday",
      "monthly on the first saturday and sunday",
      "monthly on the 1st and first saturday",
      "monthly on the first",
      "monthly on the last saturday or",
      "monthly on the first saturday of the year",
      "weekly on the first saturday"
    ])
      expect(repeatFromPhrase(phrase), phrase).toBeUndefined()
  })
})
