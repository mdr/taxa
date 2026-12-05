import type { EventState } from "@taxa/shared/events/kind/event-fields"
import { EVENT_KIND } from "@taxa/shared/events/kind/event-kind"
import { EventOp } from "@taxa/shared/events/kind/event-operations"
import type { Event } from "@taxa/shared/events/event"
import type { EventRef } from "@taxa/shared/events/event-ref"
import type { EventId } from "@taxa/shared/ids"
import { isOp } from "@taxa/shared/kinds/kind"
import { definedFields } from "@taxa/shared/objects"
import type { ClientKind, LocalContext } from "./client-kind.ts"
import { domainForNew, domainNamed, instantOf, isoOf } from "./local-names.ts"

/** An event's ref in its domain now: its number, kept when it moves, under the domain's prefix; pending till it has one. */
const refIn = (context: LocalContext, domainId: string, before: Event | undefined): EventRef => {
  const prefix = context.domains.find(({ id }) => id === domainId)?.prefix ?? "?"
  const number = before?.ref.split("-E")[1]
  return `${prefix}-E${number ?? "…"}` as EventRef
}

/** Events on the device: see `ClientKind`. */
export const EVENT_CLIENT_KIND: ClientKind<EventState, Event> = {
  kind: EVENT_KIND,
  idOf: ({ id }) => id,
  held: (event) => ({
    state: {
      domainId: event.domainId,
      title: event.title,
      notes: event.notes,
      place: event.place,
      when: event.when,
      firmness: event.firmness,
      source: event.source
    },
    version: event.version,
    deletedAt: instantOf(event.deletedAt),
    uncreated: false,
    name: "that event"
  }),
  shown: (id, before, { state, deletedAt, version, at }, context) =>
    definedFields({
      id: id as EventId,
      ref: refIn(context, state.domainId, before),
      domainId: state.domainId,
      title: state.title,
      notes: state.notes,
      place: state.place,
      when: state.when,
      firmness: state.firmness,
      source: state.source,
      addedBy: before?.addedBy ?? context.me.actor,
      createdAt: before?.createdAt ?? isoOf(at)!,
      updatedAt: isoOf(at)!,
      deletedAt: isoOf(deletedAt),
      version
    }) as Event,
  said: (type, request, id, context) => {
    if (isOp(type, EventOp.CREATE)) {
      const { domain, ...rest } = request as { domain?: string }
      return { ...rest, id, domain: domainForNew(context, domain) }
    }
    if (isOp(type, EventOp.UPDATE)) {
      const { set, ...rest } = request as { set?: { domain?: string } }
      if (set?.domain === undefined) return request
      return { ...rest, set: { ...set, domain: domainNamed(context, set.domain).id } }
    }
    return request
  },
  resolve: (type, request) => {
    if (isOp(type, EventOp.CREATE)) {
      const { id: _id, domain, ...rest } = request as { id?: string; domain: string }
      return { ...rest, domainId: domain }
    }
    if (isOp(type, EventOp.UPDATE)) {
      const { set, ...rest } = request as { set: { domain?: string } }
      const { domain, ...fields } = set
      return { ...rest, set: { ...fields, domainId: domain } }
    }
    return request
  }
}
