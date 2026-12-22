import { describe, expect, it } from "vite-plus/test"
import { timeZone } from "@taxa/shared/dates/plain-date"
import { agentId } from "@taxa/shared/ids"
import { addDays } from "@taxa/shared/dates/plain-date"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { makeOccurrence } from "@taxa/shared/test-support/make-occurrence"
import { DayMark } from "./history-layout.ts"
import { entryDetail, historyFigures, lateText, markLabel, shareText, shortDate, shortMonth } from "./history-text.ts"

const LONDON = timeZone("Europe/London")
const today = "2026-01-16"

describe("markLabel", () => {
  it("says the day and what became of it", () => {
    expect(markLabel("2026-01-09", DayMark.DONE, today)).toBe("Fri 9 Jan: done")
    expect(markLabel("2026-01-10", DayMark.NOT_DUE, today)).toBe("Sat 10 Jan: not due")
  })
})

describe("dates and lateness, short", () => {
  it("says them in a few characters", () => {
    expect(shortDate("2026-01-09")).toBe("9 Jan")
    expect(shortMonth("2026-12-01")).toBe("Dec")
    expect(lateText(1)).toBe("+1 day")
    expect(lateText(3)).toBe("+3 days")
  })
})

describe("entryDetail", () => {
  it("says when and by whom it was done, and how late", () => {
    const done = makeOccurrence("2026-01-09", { at: "2026-01-09T07:52:00.000Z" })
    expect(entryDetail({ date: done.date, outcome: done.outcome, occurrence: done }, today, LONDON)).toBe(
      "Done on Fri 9 Jan at 07:52, by Matt"
    )
    const late = makeOccurrence("2026-01-05", { on: "2026-01-07", at: "2026-01-07T18:00:00.000Z" })
    late.by = { ...late.by, agent: { id: agentId("0190a1b2-0000-7000-b000-000000000001"), name: "Claude Code" } }
    expect(entryDetail({ date: late.date, outcome: late.outcome, occurrence: late }, today, LONDON)).toBe(
      "Done on Wed 7 Jan at 18:00, by Claude Code for Matt, 2 days late"
    )
  })

  it("says when it was recorded, if on a later day than it was done", () => {
    const backdated = makeOccurrence("2026-01-09", { at: "2026-01-11T08:12:00.000Z" })
    expect(
      entryDetail({ date: backdated.date, outcome: backdated.outcome, occurrence: backdated }, today, LONDON)
    ).toBe("Done on Fri 9 Jan, recorded Sun 11 Jan at 08:12, by Matt")
  })

  it("says when it was skipped or recorded as missed, or that a missed day isn't recorded yet", () => {
    const skipped = makeOccurrence("2026-01-06", { outcome: OccurrenceOutcome.SKIPPED, at: "2026-01-06T09:30:00.000Z" })
    expect(entryDetail({ date: skipped.date, outcome: skipped.outcome, occurrence: skipped }, today, LONDON)).toBe(
      "Skipped on Tue 6 Jan at 09:30, by Matt"
    )
    const missed = makeOccurrence("2026-01-07", { outcome: OccurrenceOutcome.MISSED, on: "2026-01-08" })
    expect(entryDetail({ date: missed.date, outcome: missed.outcome, occurrence: missed }, today, LONDON)).toBe(
      "Recorded as missed on Thu 8 Jan, with Matt's next change"
    )
    expect(entryDetail({ date: "2026-01-15", outcome: OccurrenceOutcome.MISSED }, today, LONDON)).toBe(
      "It's recorded as missed when it next changes"
    )
  })
})

describe("shareText", () => {
  it("says the share done, and how many were skipped", () => {
    expect(shareText({ done: 9, skipped: 1, missed: 1 })).toBe("90% · 1 skipped")
    expect(shareText({ done: 1, skipped: 0, missed: 1 })).toBe("50%")
  })
})

describe("historyFigures", () => {
  it("gives its streaks, and the share done lately and since it began", () => {
    const daily = { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE, starts: "2025-12-01" }
    const outcomes = [
      OccurrenceOutcome.DONE,
      OccurrenceOutcome.MISSED,
      OccurrenceOutcome.DONE,
      OccurrenceOutcome.SKIPPED
    ]
    const entries = outcomes.map((outcome, i) => ({ date: addDays("2025-12-01", i * 12), outcome }))
    expect(historyFigures(entries, daily, today)).toEqual([
      { label: "Current streak", value: "1 day", detail: "Skipping doesn't break it" },
      { label: "Longest streak", value: "1 day", detail: "Thu 25 Dec 2025 to Thu 25 Dec 2025" },
      { label: "Last 30 days", value: "100%", detail: "1 of 1 done, 1 skipped" },
      { label: "Last 90 days", value: "67%", detail: "2 of 3 done, 1 skipped" },
      { label: "Since Mon 1 Dec 2025", value: "67%", detail: "2 of 3 done, 1 skipped" }
    ])
  })

  it("says there's no streak yet, with nothing", () => {
    expect(
      historyFigures([], undefined, today)
        .slice(0, 2)
        .map(({ value }) => value)
    ).toEqual(["0 in a row", "None yet"])
  })
})
