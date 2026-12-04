import { daysOf, WhenKind, type Event, type EventWhen, type Firmness } from "@taxa/shared/events/event"
import type { Actor } from "@taxa/shared/identity/actor"
import type { DomainId } from "@taxa/shared/ids"
import type { ActorIds } from "@taxa/shared/identity/actor-ids"
import type { events } from "../database/schema.ts"

export type EventRow = typeof events.$inferSelect

export type EventValues = Partial<Omit<EventRow, "id" | "userId" | "createdAt">>

/** A when with its fields in their usual order, as Postgres's jsonb keeps them in its own. */
const normalWhen = (when: EventWhen): EventWhen =>
  when.kind === WhenKind.TIME
    ? { kind: when.kind, date: when.date, start: when.start, ...(when.end !== undefined && { end: when.end }) }
    : { kind: when.kind, from: when.from, to: when.to }

/** The columns that follow from a when: the days it touches, and when it starts. */
export const whenColumns = (when: EventWhen): Pick<EventRow, "when" | "firstDay" | "lastDay" | "startTime"> => {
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

export const eventOf = (row: EventRow, actorOf: (ids: ActorIds) => Actor): Event => ({
  id: row.id,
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

/** What a person sets on an event, as its changes record it: absent when empty. */
export interface EventState {
  title: string
  notes: string
  place: string | undefined
  when: EventWhen
  firmness: Firmness
  source: string | undefined
  domainId: DomainId
}

export const stateOf = (row: EventRow): EventState => ({
  title: row.title,
  notes: row.notes,
  place: row.place ?? undefined,
  when: normalWhen(row.when),
  firmness: row.firmness,
  source: row.source ?? undefined,
  domainId: row.domainId
})

/** The columns that hold a state, emptied where it has nothing. */
export const valuesOf = (state: Partial<EventState>): EventValues => ({
  ...(state.title !== undefined && { title: state.title }),
  ...(state.notes !== undefined && { notes: state.notes }),
  ...("place" in state && { place: state.place ?? null }),
  ...(state.when !== undefined && whenColumns(state.when)),
  ...(state.firmness !== undefined && { firmness: state.firmness }),
  ...("source" in state && { source: state.source ?? null }),
  ...(state.domainId !== undefined && { domainId: state.domainId })
})

/** Whether two values are the same, however the keys of objects in them are ordered. */
export const sameValue = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false
  const aKeys = Object.keys(a).filter((key) => (a as Record<string, unknown>)[key] !== undefined)
  const bKeys = Object.keys(b).filter((key) => (b as Record<string, unknown>)[key] !== undefined)
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key) => sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  )
}

/** An event as it's restored: no longer deleted. */
export const RESTORED_EVENT: EventValues = { deletedAt: null }
