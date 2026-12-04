import { and, eq, gt } from "drizzle-orm"
import type { FieldChange } from "@taxa/shared/activity/activity"
import type { FieldRule } from "@taxa/shared/kinds/kind"
import type { Replaced } from "@taxa/shared/kinds/operation"
import { replacedBy } from "@taxa/shared/kinds/replaced"
import type { Version } from "@taxa/shared/units"
import type { EntityId } from "../activity/entity-id.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { activity } from "../database/schema.ts"

/**
 * The fields where a change replaced what someone else had set since its
 * asker last saw the record, at version `seen`: someone else being another
 * person, or another agent. Read from the record's activity.
 */
export const replacedSince = async (
  tx: Db,
  caller: Caller,
  entityId: EntityId,
  seen: Version,
  fields: Record<string, FieldRule>,
  changes: Record<string, FieldChange>
): Promise<Replaced[]> => {
  const later = await tx
    .select({
      version: activity.version,
      changes: activity.changes,
      userId: activity.userId,
      agentId: activity.agentId
    })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), gt(activity.version, seen)))
  const theirs = later.filter(
    ({ userId, agentId }) => userId !== caller.user.id || (agentId ?? undefined) !== caller.agent?.id
  )
  return replacedBy(fields, changes, theirs)
}
