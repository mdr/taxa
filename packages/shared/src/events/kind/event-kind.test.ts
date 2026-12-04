import { describe, expect, it } from "vite-plus/test"
import { ActivityType } from "../../activity/activity.ts"
import { domainId, userId } from "../../ids.ts"
import type { Held, OpContext } from "../../kinds/operation.ts"
import { reverted, RevertType } from "../../kinds/revert.ts"
import { ClearableEventField, Firmness, WhenKind } from "../event.ts"
import type { EventState } from "./event-fields.ts"
import { EVENT_KIND } from "./event-kind.ts"
import { EVENT_OPERATIONS, EventOp } from "./event-operations.ts"

const HOME = domainId("0190a1b2-0000-7000-8000-00000000000a")

const CONTEXT: OpContext = {
  newId: () => "0190a1b2-0000-7000-8000-0000000000ff",
  actor: { userId: userId("0190a1b2-0000-7000-8000-000000000001"), agentId: undefined, agentContext: undefined },
  today: "2026-01-05",
  now: Date.UTC(2026, 0, 5, 9)
}

const TALK: EventState = {
  domainId: HOME,
  title: "Botany talk",
  notes: "",
  place: "Village Hall",
  when: { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00", end: "20:30" },
  firmness: Firmness.FIRM,
  source: undefined
}

const held = (state: EventState): Held<EventState> => ({
  state,
  version: 2,
  deletedAt: undefined,
  uncreated: false,
  name: "that event"
})

/** As the activity log hands changes back: through JSON, as Postgres keeps them, its keys in any order. */
const logged = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const update = EVENT_OPERATIONS[EventOp.UPDATE]
const moved = update.apply(
  held(TALK),
  {
    set: {
      title: "Talk on winter twigs",
      when: { kind: WhenKind.DAYS, from: "2026-01-09", to: "2026-01-09" },
      firmness: Firmness.LOOSE,
      domainId: undefined
    },
    clear: [ClearableEventField.PLACE]
  },
  CONTEXT
)

describe("an event's changes", () => {
  it("are taken back field by field, a cleared place put back", () => {
    const change = logged({ type: ActivityType.EVENT_CHANGED, changes: moved.changes })
    const undone = reverted(EVENT_KIND, held(moved.state), change, CONTEXT)
    expect(undone).toMatchObject({ type: RevertType.REVERTED, outcome: { state: TALK } })
  })

  it("aren't taken back over something changed since, whatever order its when's keys come back in", () => {
    const later = { ...moved.state, title: "Twigs, again" }
    const change = logged({ type: ActivityType.EVENT_CHANGED, changes: moved.changes })
    expect(reverted(EVENT_KIND, held(later), change, CONTEXT)).toEqual({
      type: RevertType.CHANGED_SINCE,
      fields: ["title"]
    })
    const when: EventState["when"] = { to: "2026-01-09", from: "2026-01-09", kind: WhenKind.DAYS }
    const reordered = { ...moved.state, when }
    expect(reverted(EVENT_KIND, held(reordered), change, CONTEXT).type).toBe(RevertType.REVERTED)
  })
})
