import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm"
import type { z } from "zod"
import { ActivityType, type Activity, type FieldChange } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { addDays, dateIn } from "@taxa/shared/dates/plain-date"
import {
  Firmness,
  type CreateEventRequestSchema,
  type Event,
  type ListEventsQuerySchema,
  type UpdateEventRequestSchema
} from "@taxa/shared/events/event"
import { eventId as newEventId, uuidv7, type EventId } from "@taxa/shared/ids"
import type { Instant, Version } from "@taxa/shared/units"
import { activityOf, recordActivity } from "../activity/activity-store.ts"
import { actorsNamed } from "../activity/actor-names.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { domainMembers, events } from "../database/schema.ts"
import { domainsOf, findDomain } from "../domains/domain-store.ts"
import { ProblemError } from "../http/problem-error.ts"
import { callerFields } from "../telemetry/change-fields.ts"
import { LOG_CODES, type ServerLogCode, type ServerLogger } from "../telemetry/log.ts"
import {
  adderIdsOf,
  eventOf,
  sameValue,
  stateOf,
  valuesOf,
  whenColumns,
  type EventRow,
  type EventState,
  type EventValues,
  RESTORED_EVENT
} from "./event-rows.ts"

/** How many days a list covers when it isn't told: today and the six after. */
const DEFAULT_DAYS = 7

const eventsOf = async (db: Db, rows: readonly EventRow[]): Promise<Event[]> => {
  const actorOf = await actorsNamed(db, rows.map(adderIdsOf))
  return rows.map((row) => eventOf(row, actorOf))
}

const eventFrom = async (db: Db, row: EventRow): Promise<Event> => (await eventsOf(db, [row]))[0]!

const NOT_FOUND = (id: string): ProblemError =>
  new ProblemError(ProblemType.NOT_FOUND, `There's no event ${id} that you can see.`)

/** An event in one of the caller's domains, deleted or not; locked for changing when `lock` is set. */
const findEvent = async (db: Db, caller: Caller, id: EventId, lock = false): Promise<EventRow> => {
  const query = db.select().from(events).where(eq(events.id, id))
  const [row] = lock ? await query.for("update") : await query
  if (!row) throw NOT_FOUND(id)
  const [member] = await db
    .select()
    .from(domainMembers)
    .where(and(eq(domainMembers.domainId, row.domainId), eq(domainMembers.userId, caller.user.id)))
  if (!member) throw NOT_FOUND(id)
  return row
}

/**
 * The events touching any day from `from` to `to` in the domains the caller
 * can see: whole days first on each day, then by when they start.
 */
export const listEvents = async (
  db: Db,
  caller: Caller,
  query: z.infer<typeof ListEventsQuerySchema>,
  now: Instant
): Promise<Event[]> => {
  const from = query.from ?? dateIn(caller.user.timeZone, now)
  const to = query.to ?? addDays(from, DEFAULT_DAYS - 1)
  const domainIds =
    query.domain === undefined
      ? (await domainsOf(db, caller.user.id)).map(({ id }) => id)
      : [(await findDomain(db, caller.user.id, query.domain)).id]
  if (domainIds.length === 0) return []
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        inArray(events.domainId, domainIds),
        isNull(events.deletedAt),
        lte(events.firstDay, to),
        gte(events.lastDay, from)
      )
    )
    .orderBy(asc(events.firstDay), sql`${events.startTime} asc nulls first`, asc(events.createdAt), asc(events.id))
  return eventsOf(db, rows)
}

/** An event, deleted or not, so one deleted can be looked at and restored. */
export const getEvent = async (db: Db, caller: Caller, id: EventId): Promise<Event> =>
  eventFrom(db, await findEvent(db, caller, id))

/** Which of the caller's domains an event goes in: the one named, or their only one. */
const domainFor = async (db: Db, caller: Caller, name: string | undefined): Promise<EventRow["domainId"]> => {
  if (name !== undefined) return (await findDomain(db, caller.user.id, name)).id
  const theirs = await domainsOf(db, caller.user.id)
  if (theirs.length === 1) return theirs[0]!.id
  throw new ProblemError(
    ProblemType.INVALID_REQUEST,
    theirs.length === 0
      ? "You have no domain to put it in yet."
      : `Say which domain it's in: ${theirs.map(({ prefix }) => prefix).join(", ")}.`
  )
}

/** An event's log line: who, which event, its domain and version; never what it says. */
const logEvent = (log: ServerLogger, code: ServerLogCode, caller: Caller, event: Event): void =>
  log.info(code, "an event changed", {
    ...callerFields(caller),
    eventId: event.id,
    domainId: event.domainId,
    version: event.version
  })

/** What a state says, as the activity log records a new event's fields. */
const fieldChangesTo = (state: EventState): Record<string, FieldChange> =>
  Object.fromEntries(
    (Object.keys(state) as (keyof EventState)[])
      .filter((field) => state[field] !== undefined)
      .map((field) => [field, { to: state[field] }])
  )

export const addEvent = async (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  request: z.infer<typeof CreateEventRequestSchema>,
  now: Instant
): Promise<Event> => {
  const event = await db.transaction(async (tx) => {
    const id = request.id ?? newEventId(uuidv7(now))
    if ((await tx.select({ id: events.id }).from(events).where(eq(events.id, id))).length > 0)
      throw new ProblemError(ProblemType.INVALID_REQUEST, `An event with id ${id} already exists.`)
    const state: EventState = {
      title: request.title,
      notes: request.notes ?? "",
      place: request.place,
      when: request.when,
      firmness: request.firmness ?? Firmness.FIRM,
      source: request.source,
      domainId: await domainFor(tx, caller, request.domain)
    }
    const at = new Date(now)
    const [row] = await tx
      .insert(events)
      .values({
        id,
        title: state.title,
        notes: state.notes,
        place: state.place,
        ...whenColumns(state.when),
        firmness: state.firmness,
        source: state.source,
        domainId: state.domainId,
        userId: caller.user.id,
        agentId: caller.agent?.id,
        agentContext: caller.agentContext,
        createdAt: at,
        updatedAt: at,
        version: 1
      })
      .returning()
    await recordActivity(tx, caller, now, {
      type: ActivityType.EVENT_ADDED,
      entityId: id,
      domainId: state.domainId,
      version: 1,
      changes: fieldChangesTo(state)
    })
    return eventFrom(tx, row!)
  })
  logEvent(log, LOG_CODES.event.added, caller, event)
  return event
}

/** What a change sets, and what it changed: nothing, if it changes nothing. An undo also says which change it undoes. */
export interface Applied {
  values: EventValues
  changes: Record<string, FieldChange>
  type?: ActivityType
  undoesVersion?: Version
}

const UNCHANGED: Applied = { values: {}, changes: {} }

interface EventChange {
  type: ActivityType
  code: ServerLogCode
  apply: (row: EventRow, tx: Db) => Applied | Promise<Applied>
}

/**
 * Changes one event in a transaction: locks it, refuses if the caller can't
 * see it or `ifMatch` isn't its version, and when anything changed, saves it
 * with its version one up and records and logs the change.
 */
export const changeEvent = async (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  id: EventId,
  ifMatch: number | undefined,
  now: Instant,
  { type: changeType, code, apply }: EventChange
): Promise<Event> => {
  const { event, changed } = await db.transaction(async (tx) => {
    const row = await findEvent(tx, caller, id, true)
    if (ifMatch !== undefined && ifMatch !== row.version)
      throw new ProblemError(
        ProblemType.VERSION_CONFLICT,
        `That event has changed since version ${ifMatch}: it's at version ${row.version} now.`,
        await eventFrom(tx, row)
      )
    const { values, changes, type = changeType, undoesVersion } = await apply(row, tx)
    if (Object.keys(changes).length === 0) return { event: await eventFrom(tx, row), changed: false }
    const [saved] = await tx
      .update(events)
      .set({ ...values, updatedAt: new Date(now), version: row.version + 1 })
      .where(eq(events.id, id))
      .returning()
    await recordActivity(tx, caller, now, {
      type,
      entityId: id,
      domainId: saved!.domainId,
      version: row.version + 1,
      ...(undoesVersion !== undefined && { undoesVersion }),
      changes
    })
    return { event: await eventFrom(tx, saved!), changed: true }
  })
  if (changed) logEvent(log, code, caller, event)
  return event
}

/** The fields that differ between two states, as changes from one to the other, and the values that make it so. */
export const difference = (from: EventState, to: EventState): Applied => {
  const changed = (Object.keys(to) as (keyof EventState)[]).filter((field) => !sameValue(from[field], to[field]))
  return {
    values: valuesOf(Object.fromEntries(changed.map((field) => [field, to[field]]))),
    changes: Object.fromEntries(changed.map((field) => [field, { from: from[field], to: to[field] }]))
  }
}

export const updateEvent = (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  id: EventId,
  { set, clear }: z.infer<typeof UpdateEventRequestSchema>,
  ifMatch: number | undefined,
  now: Instant
): Promise<Event> =>
  changeEvent(db, log, caller, id, ifMatch, now, {
    type: ActivityType.EVENT_CHANGED,
    code: LOG_CODES.event.changed,
    apply: async (row, tx) => {
      if (row.deletedAt) throw new ProblemError(ProblemType.INVALID_REQUEST, "That event is deleted: restore it first.")
      const { domain, ...fields } = set
      const before = stateOf(row)
      const after: EventState = {
        ...before,
        ...fields,
        ...(domain !== undefined && { domainId: (await findDomain(tx, caller.user.id, domain)).id }),
        ...Object.fromEntries(clear.map((field) => [field, undefined]))
      }
      return difference(before, after)
    }
  })

export const deletion = (row: EventRow, now: Instant): Applied =>
  row.deletedAt
    ? UNCHANGED
    : {
        values: { deletedAt: new Date(now) },
        changes: { deletedAt: { to: new Date(now).toISOString() } },
        type: ActivityType.EVENT_DELETED
      }

export const restoration = (row: EventRow): Applied =>
  row.deletedAt
    ? {
        values: RESTORED_EVENT,
        changes: { deletedAt: { from: row.deletedAt.toISOString() } },
        type: ActivityType.EVENT_RESTORED
      }
    : UNCHANGED

/** Deleting an event: kept, so it can be restored. */
export const deleteEvent = (
  db: Db,
  log: ServerLogger,
  caller: Caller,
  id: EventId,
  ifMatch: number | undefined,
  now: Instant
): Promise<Event> =>
  changeEvent(db, log, caller, id, ifMatch, now, {
    type: ActivityType.EVENT_DELETED,
    code: LOG_CODES.event.deleted,
    apply: (row) => deletion(row, now)
  })

export const restoreEvent = (db: Db, log: ServerLogger, caller: Caller, id: EventId, now: Instant): Promise<Event> =>
  changeEvent(db, log, caller, id, undefined, now, {
    type: ActivityType.EVENT_RESTORED,
    code: LOG_CODES.event.restored,
    apply: restoration
  })

/** Every change to an event, oldest first, deleted or not. */
export const eventActivity = async (db: Db, caller: Caller, id: EventId): Promise<Activity[]> => {
  await findEvent(db, caller, id)
  return activityOf(db, id)
}
