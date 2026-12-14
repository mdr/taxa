import { describe, expect, it } from "vite-plus/test"
import { EventRefSchema } from "@taxa/shared/events/event-ref"
import { Firmness, WhenKind, type Event } from "@taxa/shared/events/event"
import { timeZone } from "@taxa/shared/dates/plain-date"
import { domainId, eventId, userId } from "@taxa/shared/ids"
import { eventCard } from "./event-format.ts"
import { ColorChoice, styleFor } from "./style.ts"

const talk: Event = {
  id: eventId("01900000-0000-7000-8000-000000000001"),
  ref: EventRefSchema.parse("H-E1"),
  domainId: domainId("01900000-0000-7000-8000-000000000002"),
  title: "Botany talk",
  notes: "",
  when: { kind: WhenKind.TIME, date: "2026-12-03", start: "19:00" },
  place: "Royal Botanic Garden, Edinburgh",
  firmness: Firmness.FIRM,
  addedBy: { user: { id: userId("01900000-0000-7000-8000-000000000003"), name: "Matt" } },
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  version: 1
}

const URL = "https://taxa.example.com/events/H-E1"
const LONDON = timeZone("Europe/London")

describe("eventCard", () => {
  it("links to the event in the web app, under its title", () => {
    expect(eventCard(talk, URL, "Home", "2026-12-02", LONDON)).toMatch(
      /^H-E1 {2}Botany talk\nhttps:\/\/taxa\.example\.com\/events\/H-E1\n/
    )
  })

  it("says where an event is plainly, and as a link to Google Maps where the terminal can open one", () => {
    expect(eventCard(talk, URL, "Home", "2026-12-02", LONDON)).toContain("\nWhere: Royal Botanic Garden, Edinburgh\n")
    const styled = eventCard(talk, URL, "Home", "2026-12-02", LONDON, styleFor(ColorChoice.ALWAYS, {}, { columns: 80 }))
    expect(styled).toContain(
      "\u001B]8;;https://www.google.com/maps/search/?api=1&query=Royal%20Botanic%20Garden%2C%20Edinburgh\u001B\\"
    )
  })
})
