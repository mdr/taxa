import { and, asc, eq } from "drizzle-orm"
import type { DomainId } from "@taxa/shared/ids"
import type { Activity, ActivityType, FieldChange } from "@taxa/shared/activity/activity"
import type { Actor } from "@taxa/shared/identity/actor"
import type { Replaced } from "@taxa/shared/kinds/operation"
import type { Instant, Version } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { activity } from "../database/schema.ts"
import { actorsNamed } from "./actor-names.ts"
import type { EntityId } from "./entity-id.ts"

export interface ActivityRecord {
  type: ActivityType
  entityId: EntityId
  domainId: DomainId | undefined
  /** The version the change brought it to. */
  version: Version
  undoesVersion?: Version
  /** The fields where it replaced what someone else had set since its maker last looked. */
  replaced?: Replaced[]
  changes: Record<string, FieldChange>
}

export const recordActivity = async (db: Db, caller: Caller, at: Instant, record: ActivityRecord): Promise<void> => {
  await db.insert(activity).values({
    at: new Date(at),
    userId: caller.user.id,
    agentId: caller.agent?.id,
    agentContext: caller.agentContext,
    ...record
  })
}

/** What a change replaced, with whose each value was: left out when it replaced nothing. */
const replacedOf = (
  replaced: readonly Replaced[] | undefined,
  madeBy: (version: Version) => Actor | undefined
): Pick<Activity, "replaced"> =>
  replaced?.length ? { replaced: replaced.map((each) => ({ ...each, by: madeBy(each.version) })) } : {}

export const activityOf = async (db: Db, entityId: EntityId): Promise<Activity[]> => {
  const rows = await db.select().from(activity).where(eq(activity.entityId, entityId)).orderBy(asc(activity.sequence))
  const ids = rows.map((row) => ({
    userId: row.userId,
    agentId: row.agentId ?? undefined,
    agentContext: row.agentContext ?? undefined
  }))
  const actorOf = await actorsNamed(db, ids)
  const madeBy = new Map(rows.map((row, i) => [row.version, ids[i]!]))
  return rows.map((row, i) => ({
    sequence: row.sequence,
    at: row.at.toISOString(),
    actor: actorOf(ids[i]!),
    type: row.type,
    version: row.version,
    undoesVersion: row.undoesVersion ?? undefined,
    ...replacedOf(row.replaced ?? undefined, (version) => {
      const by = madeBy.get(version)
      return by && actorOf(by)
    }),
    changes: row.changes
  }))
}

/** The change that brought a task to `version`, if there was one: its type and what it changed. */
export const changeTo = async (
  db: Db,
  entityId: EntityId,
  version: Version
): Promise<(Pick<ActivityRecord, "type" | "changes"> & { undoesVersion: Version | undefined }) | undefined> => {
  const [row] = await db
    .select({ type: activity.type, changes: activity.changes, undoesVersion: activity.undoesVersion })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), eq(activity.version, version)))
  return row && { ...row, undoesVersion: row.undoesVersion ?? undefined }
}
