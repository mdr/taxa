import type { DomainPrefix } from "@taxa/shared/domains/domain"
import { formatEventRef } from "@taxa/shared/events/event-ref"
import { daysOf, WhenKind, type Event, type EventWhen } from "@taxa/shared/events/event"
import { normalWhen, type EventState } from "@taxa/shared/events/kind/event-fields"
import type { Actor } from "@taxa/shared/identity/actor"
import type { ActorIds } from "@taxa/shared/identity/actor-ids"
import { Deletion, type Held } from "@taxa/shared/kinds/operation"
import type { events } from "../database/schema.ts"

export type EventRow = typeof events.$inferSelect

/** The columns that hold what an event says. */
type EventValues = Pick<
  EventRow,
  "domainId" | "title" | "notes" | "place" | "when" | "firstDay" | "lastDay" | "startTime" | "firmness" | "source"
>

/** The columns that follow from a when: the days it touches, and when it starts. */
const whenColumns = (when: EventWhen): Pick<EventRow, "when" | "firstDay" | "lastDay" | "startTime"> => {
  const { first, last } = daysOf(when)
  return {
    when: normalWhen(when),
    firstDay: first,
    lastDay: last,
    startTime: when.kind === WhenKind.TIME ? when.start : null
  }
}

export const adderIdsOf = (row: EventRow): ActorIds => ({
  userId: row.userId,
  agentId: row.agentId ?? undefined,
  agentContext: row.agentContext ?? undefined
})

export const eventOf = (row: EventRow, prefix: DomainPrefix, actorOf: (ids: ActorIds) => Actor): Event => ({
  id: row.id,
  ref: formatEventRef(prefix, row.number),
  domainId: row.domainId,
  title: row.title,
  notes: row.notes,
  ...(row.place !== null && { place: row.place }),
  when: normalWhen(row.when),
  firmness: row.firmness,
  ...(row.source !== null && { source: row.source }),
  addedBy: actorOf(adderIdsOf(row)),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  ...(row.deletedAt !== null && { deletedAt: row.deletedAt.toISOString() }),
  version: row.version
})

/** An event as operations find it. */
export const heldOf = (row: EventRow): Held<EventState> => ({
  state: {
    domainId: row.domainId,
    title: row.title,
    notes: row.notes,
    place: row.place ?? undefined,
    when: normalWhen(row.when),
    firmness: row.firmness,
    source: row.source ?? undefined
  },
  version: row.version,
  deletedAt: row.deletedAt?.getTime(),
  uncreated: false,
  name: "that event"
})

/** The columns that hold a state, emptied where it has nothing. */
export const valuesOf = (state: EventState): EventValues => ({
  domainId: state.domainId,
  title: state.title,
  notes: state.notes,
  place: state.place ?? null,
  ...whenColumns(state.when),
  firmness: state.firmness,
  source: state.source ?? null
})

/** A record's deletion, as stored: when it was deleted, or nothing once restored. */
export const deletedAtFor = (deletion: Deletion, now: number): Date | null =>
  deletion === Deletion.RESTORE ? null : new Date(now)
