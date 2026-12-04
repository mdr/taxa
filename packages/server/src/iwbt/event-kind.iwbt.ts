import { eventId, uuidv7 } from "@taxa/shared/ids"
import { Firmness, WhenKind } from "@taxa/shared/events/event"
import { EventOp } from "@taxa/shared/events/kind/event-operations"
import { EVENT_SERVER_KIND } from "../events/event-server-kind.ts"
import { describeKind } from "../test-support/kind-kit/describe-kind.ts"

const MONDAY = Date.UTC(2026, 0, 5, 9, 0)

const TALK = {
  title: "Botany talk",
  domain: "H",
  when: { kind: WhenKind.TIME, date: "2026-01-08", start: "14:00" }
}

describeKind(EVENT_SERVER_KIND, {
  world: async (server) => {
    const member = await server.user("Matt")
    const home = await member.addDomain("Home", "H")
    const colleague = await server.user("Jo")
    await server.shareDomain(home.id, colleague)
    const outsider = await server.user("Sam")
    await outsider.addDomain("Sam's", "S")
    return { member, colleague, outsider }
  },
  newId: () => eventId(uuidv7(MONDAY)),
  create: { type: EventOp.CREATE, request: TALK },
  operations: [
    {
      type: EventOp.UPDATE,
      request: () => ({
        set: { firmness: Firmness.LOOSE, when: { kind: WhenKind.DAYS, from: "2026-01-08", to: "2026-01-09" } }
      })
    },
    {
      type: EventOp.UPDATE,
      name: "clearing the place",
      from: { ...TALK, place: "Room 4" },
      request: () => ({ clear: ["place"] })
    }
  ],
  clash: {
    type: EventOp.UPDATE,
    field: "title",
    ours: { set: { title: "Botany lecture" } },
    theirs: { set: { title: "Plant talk" } },
    elsewhere: { set: { place: "Room 4" } }
  }
})
