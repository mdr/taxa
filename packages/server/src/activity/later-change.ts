import { and, desc, eq, gt } from "drizzle-orm"
import type { Actor } from "@taxa/shared/identity/actor"
import { actorText } from "@taxa/shared/identity/actor-text"
import type { Version } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { activity } from "../database/schema.ts"
import { actorsNamed } from "./actor-names.ts"
import { changeTo } from "./activity-store.ts"
import type { EntityId } from "./entity-id.ts"

/**
 * Who last changed a task or comment after a version, touching any of these
 * fields (or anything, if none are given): whose change undoing that version
 * would overwrite.
 */
export const laterChangeBy = async (
  db: Db,
  entityId: EntityId,
  version: Version,
  fields: readonly string[] = []
): Promise<Actor | undefined> => {
  const later = await db
    .select({
      userId: activity.userId,
      agentId: activity.agentId,
      agentContext: activity.agentContext,
      changes: activity.changes
    })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), gt(activity.version, version)))
    .orderBy(desc(activity.sequence))
  const found = later.find(({ changes }) => fields.length === 0 || fields.some((field) => field in changes))
  if (!found) return undefined
  const ids = {
    userId: found.userId,
    agentId: found.agentId ?? undefined,
    agentContext: found.agentContext ?? undefined
  }
  return (await actorsNamed(db, [ids]))(ids)
}

/** Who last changed a record after a version, other than the caller: whose change removing it would lose. */
export const laterChangeByOther = async (
  db: Db,
  entityId: EntityId,
  version: Version,
  caller: Caller
): Promise<Actor | undefined> => {
  const later = await db
    .select({ userId: activity.userId, agentId: activity.agentId, agentContext: activity.agentContext })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), gt(activity.version, version)))
    .orderBy(desc(activity.sequence))
  const found = later.find(
    ({ userId, agentId }) => userId !== caller.user.id || (agentId ?? undefined) !== caller.agent?.id
  )
  if (!found) return undefined
  const ids = {
    userId: found.userId,
    agentId: found.agentId ?? undefined,
    agentContext: found.agentContext ?? undefined
  }
  return (await actorsNamed(db, [ids]))(ids)
}

/**
 * Whether taking back a change redoes something: it does if that change undid
 * one, unless that one was itself an undo, and so on down the chain. Undo,
 * redo, undo, redo.
 */
export const isRedo = async (db: Db, entityId: EntityId, undoesVersion: Version | undefined): Promise<boolean> => {
  let redo = false
  for (let undoes = undoesVersion; undoes !== undefined; undoes = (await changeTo(db, entityId, undoes))?.undoesVersion)
    redo = !redo
  return redo
}

/** Whether a change was the caller's own: the same person, as themselves or as the same agent. */
const isCaller = (actor: Actor, caller: Caller): boolean =>
  actor.user.id === caller.user.id && actor.agent?.id === caller.agent?.id

/**
 * Why an undo, or a redo, can't be: what it would put back has been changed
 * since, by whom. The caller's own change they can undo first; someone else's
 * isn't theirs to.
 */
export const changedSinceText = (
  { redoing, what, by }: { redoing: boolean; what: string; by: Actor | undefined },
  caller: Caller
): string => {
  const verb = redoing ? "redo" : "undo"
  if (!by) return `Can't ${verb} that: ${what} changed since, and ${verb}ing it would overwrite that.`
  if (isCaller(by, caller)) return `Can't ${verb} that: you changed ${what} since. Undo that first.`
  return `Can't ${verb} that: ${actorText(by)} changed ${what} since, and ${verb}ing it would overwrite their change.`
}
