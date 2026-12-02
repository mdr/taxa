import { describe, expect, it } from "vite-plus/test"
import { Firmness, WhenKind } from "./event.ts"
import { eventChangePhrases, timeOfDayText, whenText } from "./event-text.ts"

const TODAY = "2026-12-02"
const context = { today: TODAY, domainName: (id: string): string | undefined => (id === "w" ? "Work" : undefined) }

describe("event text", () => {
  it("says when an event is", () => {
    expect(whenText({ kind: WhenKind.TIME, date: "2026-12-03", start: "19:00", end: "20:30" }, TODAY)).toBe(
      "Thu 3 Dec, 19:00–20:30"
    )
    expect(whenText({ kind: WhenKind.TIME, date: "2026-12-03", start: "19:00" }, TODAY)).toBe("Thu 3 Dec, 19:00")
    expect(whenText({ kind: WhenKind.DAYS, from: "2026-12-03", to: "2026-12-03" }, TODAY)).toBe("Thu 3 Dec")
    expect(whenText({ kind: WhenKind.DAYS, from: "2026-12-30", to: "2027-01-01" }, TODAY)).toBe(
      "Wed 30 Dec – Fri 1 Jan 2027"
    )
    expect(timeOfDayText({ kind: WhenKind.TIME, date: "2026-12-03", start: "10:00", end: "14:00" })).toBe("10:00–14:00")
    expect(timeOfDayText({ kind: WhenKind.DAYS, from: "2026-12-03", to: "2026-12-04" })).toBe("all day")
  })

  it("says what a change to an event did", () => {
    expect(
      eventChangePhrases(
        {
          title: { from: "Talk", to: "Botany talk" },
          when: { to: { kind: WhenKind.TIME, date: "2026-12-03", start: "19:00" } },
          firmness: { from: Firmness.FIRM, to: Firmness.LOOSE },
          place: { from: "Hall" },
          domainId: { to: "w" },
          notes: { to: "Zoom" }
        },
        context
      )
    ).toEqual([
      "renamed it “Botany talk”",
      "moved it to Thu 3 Dec, 19:00",
      "marked it as might happen",
      "took out the place",
      "moved it to Work",
      "changed the notes"
    ])
    expect(eventChangePhrases({ firmness: { to: Firmness.FIRM }, unknown: { to: 1 } }, context)).toEqual([
      "made it firm"
    ])
  })
})
