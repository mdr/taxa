import { and, asc, gte, inArray, isNull, lte, sql } from "drizzle-orm"
import type { z } from "zod"
import type { Activity } from "@taxa/shared/activity/activity"
import { addDays, dateIn } from "@taxa/shared/dates/plain-date"
import type { Event, ListEventsQuerySchema } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import type { Instant } from "@taxa/shared/units"
import { activityOf } from "../activity/activity-store.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { events } from "../database/schema.ts"
import { domainsOf, findDomain } from "../domains/domain-store.ts"
import { eventFrom, eventsOf, findEvent } from "./event-store.ts"

/** How many days a list covers when it isn't told: today and the six after. */
const DEFAULT_DAYS = 7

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

/** Every change to an event, oldest first, deleted or not. */
export const eventActivity = async (db: Db, caller: Caller, id: EventId): Promise<Activity[]> => {
  await findEvent(db, caller, id)
  return activityOf(db, id)
}
