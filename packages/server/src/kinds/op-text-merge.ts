import { asc, and, eq, gt } from "drizzle-orm"
import type { FieldChange } from "@taxa/shared/activity/activity"
import { MergeRule, type FieldRule } from "@taxa/shared/kinds/kind"
import type { Outcome } from "@taxa/shared/kinds/operation"
import { mergeText } from "@taxa/shared/kinds/text-merge"
import type { Version } from "@taxa/shared/units"
import type { EntityId } from "../activity/entity-id.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { activity } from "../database/schema.ts"

/** An outcome with its text merged, and the text fields merged without overlap: those replaced nothing. */
export interface TextMerged<State> {
  outcome: Outcome<State>
  clean: ReadonlySet<string>
}

const isText = (value: unknown): value is string => typeof value === "string"

/** Sets the whole of a text field, rather than adding to its end, which needs no merge. */
const setsWhole = ({ from, to }: FieldChange): boolean =>
  isText(to) && !(isText(from) ? to.startsWith(from) : from === undefined)

/**
 * Text fields an operation sets whole, merged three ways (docs/offline.md,
 * "Text"): the field as its asker last saw it, read from the first change
 * to it by someone else since version `seen`; as it is now; and as the
 * operation has it.
 * Their changes and ours to different blocks are both kept.
 */
export const mergedText = async <State extends object>(
  tx: Db,
  caller: Caller,
  entityId: EntityId,
  seen: Version,
  fields: Record<string, FieldRule>,
  outcome: Outcome<State>
): Promise<TextMerged<State>> => {
  const text = Object.entries(outcome.changes).filter(
    ([field, change]) => fields[field]?.rule === MergeRule.TEXT && setsWhole(change)
  )
  if (text.length === 0) return { outcome, clean: new Set() }
  const later = await tx
    .select({ changes: activity.changes, userId: activity.userId, agentId: activity.agentId })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), gt(activity.version, seen)))
    .orderBy(asc(activity.version))
  const state: Record<string, unknown> = { ...(outcome.state as Record<string, unknown>) }
  let changes = { ...outcome.changes }
  const clean = new Set<string>()
  for (const [field, ours] of text) {
    // Only someone else's: the asker's own were made on what they'd seen.
    const first = later.find(
      (entry) =>
        entry.changes[field] !== undefined &&
        (entry.userId !== caller.user.id || (entry.agentId ?? undefined) !== caller.agent?.id)
    )?.changes[field]
    if (!first) continue
    const base = isText(first.from) ? first.from : ""
    const now = isText(ours.from) ? ours.from : ""
    const merged = mergeText(base, now, ours.to as string)
    if (!merged.overlapped) clean.add(field)
    state[field] = merged.text
    changes =
      merged.text === now
        ? Object.fromEntries(Object.entries(changes).filter(([key]) => key !== field))
        : { ...changes, [field]: { ...ours, to: merged.text } }
  }
  return { outcome: { ...outcome, state: state as State, changes }, clean }
}
