import { and, eq } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Event } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import { actorsNamed } from "../activity/actor-names.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { domainMembers, events } from "../database/schema.ts"
import { domainsOf, findDomain } from "../domains/domain-store.ts"
import { ProblemError } from "../http/problem-error.ts"
import { adderIdsOf, eventOf, type EventRow } from "./event-rows.ts"

export const eventsOf = async (db: Db, rows: readonly EventRow[]): Promise<Event[]> => {
  const actorOf = await actorsNamed(db, rows.map(adderIdsOf))
  return rows.map((row) => eventOf(row, actorOf))
}

export const eventFrom = async (db: Db, row: EventRow): Promise<Event> => (await eventsOf(db, [row]))[0]!

const NOT_FOUND = (id: string): ProblemError =>
  new ProblemError(ProblemType.NOT_FOUND, `There's no event ${id} that you can see.`)

/**
 * An event, deleted or not, in one of the viewer's domains, or any if there's
 * no viewer; locked for changing when `lock` is set.
 */
export const findEvent = async (db: Db, viewer: Caller | undefined, id: EventId, lock = false): Promise<EventRow> => {
  const query = db.select().from(events).where(eq(events.id, id))
  const [row] = lock ? await query.for("update") : await query
  if (!row) throw NOT_FOUND(id)
  if (!viewer) return row
  const [member] = await db
    .select()
    .from(domainMembers)
    .where(and(eq(domainMembers.domainId, row.domainId), eq(domainMembers.userId, viewer.user.id)))
  if (!member) throw NOT_FOUND(id)
  return row
}

export const eventIdExists = async (db: Db, id: EventId): Promise<boolean> =>
  (await db.select({ id: events.id }).from(events).where(eq(events.id, id))).length > 0

/** Which of the caller's domains an event goes in: the one named, or their only one. */
export const domainForNewEvent = async (
  db: Db,
  caller: Caller,
  name: string | undefined
): Promise<EventRow["domainId"]> => {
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
