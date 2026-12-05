import { eq } from "drizzle-orm"
import type { Event } from "@taxa/shared/events/event"
import type { EventState } from "@taxa/shared/events/kind/event-fields"
import { EVENT_KIND } from "@taxa/shared/events/kind/event-kind"
import { EVENT_OPERATIONS, EventOp } from "@taxa/shared/events/kind/event-operations"
import { eventId, type EventId } from "@taxa/shared/ids"
import { events } from "../database/schema.ts"
import { findDomain } from "../domains/domain-store.ts"
import { bound, type ServerKind } from "../kinds/server-kind.ts"
import { LOG_CODES } from "../telemetry/log.ts"
import { deletedAtFor, heldOf, valuesOf } from "./event-rows.ts"
import { domainForNewEvent, eventFrom, eventIdExists, findEvent } from "./event-store.ts"

export type EventServerKind = ServerKind<EventState, Event, EventId>

/** Events as the server keeps them: in `events`, seen through their domain's members. */
export const EVENT_SERVER_KIND: EventServerKind = {
  kind: EVENT_KIND,
  operations: {
    [EventOp.CREATE]: bound({
      operation: EVENT_OPERATIONS.CREATE,
      code: LOG_CODES.event.added,
      resolve: async ({ tx, caller }, { id: _id, domain, ...request }) => ({
        ...request,
        domainId: await domainForNewEvent(tx, caller, domain)
      })
    }),
    [EventOp.UPDATE]: bound({
      operation: EVENT_OPERATIONS.UPDATE,
      code: LOG_CODES.event.changed,
      resolve: async ({ tx, caller }, { set: { domain, ...set }, ...request }) => ({
        ...request,
        set: { ...set, domainId: domain === undefined ? undefined : (await findDomain(tx, caller.user.id, domain)).id }
      })
    })
  },
  codes: { deleted: LOG_CODES.event.deleted, restored: LOG_CODES.event.restored, undone: LOG_CODES.event.undone },
  idOf: eventId,
  entityOf: (id) => id,
  domainOf: (_tx, { domainId }) => Promise.resolve(domainId),
  audience: (_tx, { domainId }) => Promise.resolve({ domainId }),
  find: async (tx, viewer, record) => {
    const row = await findEvent(tx, viewer, record, true)
    return { id: row.id, held: heldOf(row) }
  },
  exists: eventIdExists,
  insert: async (tx, id, state, { caller, now, madeAt }) => {
    const at = new Date(now)
    const made = new Date(madeAt)
    await tx.insert(events).values({
      id,
      ...valuesOf(state),
      userId: caller.user.id,
      agentId: caller.agent?.id,
      agentContext: caller.agentContext,
      createdAt: made,
      updatedAt: at,
      version: 1
    })
  },
  save: async (tx, id, { outcome: { state, deletion }, version, now }) => {
    await tx
      .update(events)
      .set({
        ...valuesOf(state),
        ...(deletion && { deletedAt: deletedAtFor(deletion, now) }),
        updatedAt: new Date(now),
        version
      })
      .where(eq(events.id, id))
  },
  shown: async (tx, id) => eventFrom(tx, await findEvent(tx, undefined, id)),
  logged: (event) => ({
    name: "an event",
    fields: { eventId: event.id, domainId: event.domainId, version: event.version }
  }),
  effects: () => Promise.resolve(),
  refusesByRecord: true,
  refuseUndo: () => Promise.resolve()
}
