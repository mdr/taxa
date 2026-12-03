import { Firmness, WhenKind } from "@taxa/shared/events/event"
import { describe, expect, it } from "vite-plus/test"
import { drafted, newDraft, whenDraftOf, whenDrafted } from "./event-draft.ts"

const draft = { ...newDraft("2026-01-05", undefined), title: "Botany talk" }

describe("drafted", () => {
  it("makes an event at a time, with or without an end", () => {
    expect(drafted({ ...draft, start: "19:00", end: "20:30" })).toEqual({
      request: {
        title: "Botany talk",
        when: { kind: WhenKind.TIME, date: "2026-01-05", start: "19:00", end: "20:30" },
        firmness: Firmness.FIRM
      }
    })
    expect(drafted({ ...draft, start: "19:00" })).toEqual({
      request: {
        title: "Botany talk",
        when: { kind: WhenKind.TIME, date: "2026-01-05", start: "19:00" },
        firmness: Firmness.FIRM
      }
    })
  })

  it("makes one of whole days, a single day if there's no last", () => {
    expect(drafted({ ...draft, kind: WhenKind.DAYS, until: "2026-01-07" })).toMatchObject({
      request: { when: { kind: WhenKind.DAYS, from: "2026-01-05", to: "2026-01-07" } }
    })
    expect(drafted({ ...draft, kind: WhenKind.DAYS })).toMatchObject({
      request: { when: { kind: WhenKind.DAYS, from: "2026-01-05", to: "2026-01-05" } }
    })
  })

  it("trims what's written and leaves out what isn't", () => {
    expect(
      drafted({ ...draft, title: " Parcel ", start: "10:00", place: " ", notes: " Sign for it ", domain: "d1" })
    ).toEqual({
      request: {
        title: "Parcel",
        when: { kind: WhenKind.TIME, date: "2026-01-05", start: "10:00" },
        firmness: Firmness.FIRM,
        domain: "d1",
        notes: "Sign for it"
      }
    })
  })

  it("isn't ready without a title, a day or a start", () => {
    expect(drafted({ ...draft, title: " ", start: "19:00" })).toEqual({ problem: undefined })
    expect(drafted({ ...draft, start: "" })).toEqual({ problem: undefined })
    expect(drafted({ ...draft, date: "", start: "19:00" })).toEqual({ problem: undefined })
  })

  it("says why when it ends before it starts", () => {
    expect(drafted({ ...draft, start: "19:00", end: "18:00" })).toEqual({
      problem: "It should end after it starts, on the same day."
    })
    expect(drafted({ ...draft, kind: WhenKind.DAYS, until: "2026-01-04" })).toEqual({
      problem: "The last day should be on or after the first."
    })
  })
})

describe("whenDraftOf", () => {
  it("fills a form with a when, which makes the same when again", () => {
    const whens = [
      { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00", end: "20:30" },
      { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00" },
      { kind: WhenKind.DAYS, from: "2026-01-08", to: "2026-01-08" },
      { kind: WhenKind.DAYS, from: "2026-01-08", to: "2026-01-10" }
    ] as const
    for (const when of whens) expect(whenDrafted(whenDraftOf(when))).toEqual(when)
  })

  it("leaves the last day empty for a single day, and the end for a time without one", () => {
    expect(whenDraftOf({ kind: WhenKind.DAYS, from: "2026-01-08", to: "2026-01-08" }).until).toBe("")
    expect(whenDraftOf({ kind: WhenKind.TIME, date: "2026-01-08", start: "19:00" }).end).toBe("")
  })
})
