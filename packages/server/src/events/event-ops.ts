import type { z } from "zod"
import type { CreateEventRequestSchema, Event } from "@taxa/shared/events/event"
import { EventOp } from "@taxa/shared/events/kind/event-operations"
import { eventId, uuidv7 } from "@taxa/shared/ids"
import type { CoreOp } from "@taxa/shared/kinds/kind"
import type { Instant } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Core } from "../kinds/apply-op.ts"
import { opDoor, type Asking } from "../kinds/op-door.ts"
import { EVENT_SERVER_KIND } from "./event-server-kind.ts"

/** One operation on an event; the event as it is afterwards. */
export const eventOp = (
  core: Core,
  caller: Caller,
  type: EventOp | CoreOp,
  record: string,
  request: unknown,
  now: Instant,
  asking: Asking
): Promise<Event> => opDoor(core, caller, EVENT_SERVER_KIND, type, record, request, now, asking)

/** A new event, with the id its maker chose or one made here. */
export const addEvent = (
  core: Core,
  caller: Caller,
  request: z.infer<typeof CreateEventRequestSchema>,
  now: Instant,
  asking: Asking
): Promise<Event> => eventOp(core, caller, EventOp.CREATE, request.id ?? eventId(uuidv7(now)), request, now, asking)
