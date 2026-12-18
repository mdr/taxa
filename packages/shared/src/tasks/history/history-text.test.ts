import { describe, expect, it } from "vite-plus/test"
import { RepeatFrom, RepeatUnit, type Repeat } from "../repeat.ts"
import { streakText } from "./history-text.ts"

const repeat = (fields: Partial<Repeat>): Repeat => ({
  every: 1,
  unit: RepeatUnit.DAY,
  from: RepeatFrom.SCHEDULE,
  starts: "2026-01-05",
  ...fields
})

describe("streakText", () => {
  it("counts days for a task done every day", () => {
    expect(streakText(5, repeat({}))).toBe("5 days")
    expect(streakText(1, repeat({}))).toBe("1 day")
  })

  it("counts times in a row for any other", () => {
    expect(streakText(3, repeat({ unit: RepeatUnit.WEEK }))).toBe("3 in a row")
    expect(streakText(3, repeat({ every: 2 }))).toBe("3 in a row")
    expect(streakText(3, repeat({ from: RepeatFrom.COMPLETION }))).toBe("3 in a row")
  })
})
