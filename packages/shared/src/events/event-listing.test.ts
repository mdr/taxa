import { describe, expect, it } from "vite-plus/test"
import { domainId, eventId, userId } from "../ids.ts"
import { EventRefSchema } from "./event-ref.ts"
import { Firmness, WhenKind, type Event, type EventWhen } from "./event.ts"
import { eventsTouching } from "./event-listing.ts"

const HOME = domainId("01900000-0000-7000-8000-000000000002")
const WORK = domainId("01900000-0000-7000-8000-000000000004")

const event = (number: number, title: string, when: EventWhen, fields: Partial<Event> = {}): Event => ({
  id: eventId(`01900000-0000-7000-8000-00000000010${number}`),
  ref: EventRefSchema.parse(`H-E${number}`),
  domainId: HOME,
  title,
  notes: "",
  when,
  firmness: Firmness.FIRM,
  addedBy: { user: { id: userId("01900000-0000-7000-8000-000000000003"), name: "Matt" } },
  createdAt: `2026-01-0${number}T09:00:00.000Z`,
  updatedAt: "2026-01-05T09:00:00.000Z",
  version: 1,
  ...fields
})

const at = (date: string, start: string): EventWhen => ({ kind: WhenKind.TIME, date, start })
const days = (from: string, to = from): EventWhen => ({ kind: WhenKind.DAYS, from, to })

describe("eventsTouching", () => {
  const all = [
    event(1, "Choir", at("2026-01-06", "19:30")),
    event(2, "Delivery window", at("2026-01-06", "10:00")),
    event(3, "Trip to Leeds", days("2026-01-04", "2026-01-06")),
    event(4, "Bin day", days("2026-01-06")),
    event(5, "Optician", at("2026-01-09", "09:00")),
    event(6, "Cancelled talk", at("2026-01-06", "18:00"), { deletedAt: "2026-01-05T10:00:00.000Z" }),
    event(7, "Standup", at("2026-01-06", "09:00"), { domainId: WORK })
  ]

  it("finds the live events touching any of the days, by first day, whole days first, then by time", () => {
    expect(eventsTouching(all, { from: "2026-01-06", to: "2026-01-07" }).map(({ title }) => title)).toEqual([
      "Trip to Leeds",
      "Bin day",
      "Standup",
      "Delivery window",
      "Choir"
    ])
  })

  it("keeps to one domain when asked", () => {
    expect(
      eventsTouching(all, { from: "2026-01-06", to: "2026-01-06", domainId: WORK }).map(({ title }) => title)
    ).toEqual(["Standup"])
  })
})
