import { describe, expect, it } from "vite-plus/test"
import { EventRefSchema } from "@taxa/shared/events/event-ref"
import { Firmness, WhenKind, type Event, type EventWhen } from "@taxa/shared/events/event"
import { agentId, domainId, eventId, userId } from "@taxa/shared/ids"
import type { Task } from "@taxa/shared/tasks/task"
import { daysAhead, eventDetail, todaysEvents } from "./today-events.ts"

const TODAY = "2026-12-02"

const EVENT_ID = eventId("01900000-0000-7000-8000-000000000001")

const event = (title: string, when: EventWhen, fields: Partial<Event> = {}): Event => ({
  id: EVENT_ID,
  ref: EventRefSchema.parse("H-E1"),
  domainId: domainId("01900000-0000-7000-8000-000000000002"),
  title,
  notes: "",
  when,
  firmness: Firmness.FIRM,
  addedBy: { user: { id: userId("01900000-0000-7000-8000-000000000003"), name: "Matt" } },
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  version: 1,
  ...fields
})

const at = (date: string, start: string): EventWhen => ({ kind: WhenKind.TIME, date, start })
const days = (from: string, to = from): EventWhen => ({ kind: WhenKind.DAYS, from, to })

describe("today's events", () => {
  it("picks out those on today, including those of several days", () => {
    const events = [event("Trip", days("2026-12-01", "2026-12-03")), event("Talk", at("2026-12-02", "19:00"))]
    expect(todaysEvents([...events, event("Tomorrow", days("2026-12-03"))], TODAY)).toEqual(events)
  })

  it("says which day of several it is, where it is, and which agent added it", () => {
    expect(eventDetail(event("Trip", days("2026-12-01", "2026-12-03"), { place: "Edinburgh" }), TODAY)).toEqual({
      dayOf: "day 2 of 3",
      place: "Edinburgh"
    })
    expect(
      eventDetail(
        event("Parcel", at(TODAY, "10:00"), {
          addedBy: {
            user: { id: userId("01900000-0000-7000-8000-000000000003"), name: "Matt" },
            agent: { id: agentId("01900000-0000-7000-8000-000000000004"), name: "Claude Code" }
          }
        }),
        TODAY
      )
    ).toEqual({ addedBy: "added by Claude Code for Matt" })
    expect(eventDetail(event("Talk", at(TODAY, "19:00")), TODAY)).toEqual({})
  })

  it("brings the next six days in brief: events as they start, then what's due", () => {
    const due = [{ title: "Renew insurance", due: "2026-12-04" } as Task, { title: "Later", due: "2026-12-20" } as Task]
    expect(
      daysAhead(
        [
          event("Under way", days("2026-12-01", "2026-12-04")),
          event("Talk", at("2026-12-03", "19:00")),
          event("Weekend away", days("2026-12-05", "2026-12-06")),
          event("Too far", days("2026-12-09"))
        ],
        due,
        TODAY
      )
    ).toEqual([
      { date: "2026-12-03", weekday: "Thu", items: [{ text: "Talk 19:00", due: false, eventId: EVENT_ID }] },
      { date: "2026-12-04", weekday: "Fri", items: [{ text: "Renew insurance due", due: true, eventId: undefined }] },
      { date: "2026-12-05", weekday: "Sat", items: [{ text: "Weekend away", due: false, eventId: EVENT_ID }] }
    ])
  })
})
