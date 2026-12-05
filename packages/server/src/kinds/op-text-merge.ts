import { asc, and, eq, gt } from "drizzle-orm"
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

/** What a text merge needs to know of the operation. */
export interface MergeAsked {
  /** Its record, where the activity log has it: what was seen is read from there, if the sender didn't say. */
  entityId: EntityId | undefined
  caller: Caller
  /** What it asks: only text it sets whole is merged, not text it adds to. */
  request: unknown
  /** The version its sender last saw. */
  seen: Version | undefined
  /** Each text field as its sender had it when they changed it, if they said. */
  base: Readonly<Record<string, string>> | undefined
}

const isText = (value: unknown): value is string => typeof value === "string"

/** Whether the request sets the whole of a text field (`set.notes`, a comment's `body`), rather than adding to it. */
const setsWhole = (request: unknown, field: string): boolean => {
  const asked = request as ({ set?: Record<string, unknown> } & Record<string, unknown>) | undefined
  return isText(asked?.set?.[field]) || isText(asked?.[field])
}

/** Without the sender's base: the field before the first change to it by someone else since `seen`. */
const basesFromActivity = async (
  tx: Db,
  { entityId, caller, seen }: MergeAsked,
  fields: readonly string[]
): Promise<Record<string, string>> => {
  if (seen === undefined || entityId === undefined || fields.length === 0) return {}
  const later = await tx
    .select({ changes: activity.changes, userId: activity.userId, agentId: activity.agentId })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), gt(activity.version, seen)))
    .orderBy(asc(activity.version))
  const bases: Record<string, string> = {}
  for (const field of fields) {
    // Only someone else's: the asker's own were made on what they'd seen.
    const first = later.find(
      (entry) =>
        entry.changes[field] !== undefined &&
        (entry.userId !== caller.user.id || (entry.agentId ?? undefined) !== caller.agent?.id)
    )?.changes[field]
    if (first) bases[field] = isText(first.from) ? first.from : ""
  }
  return bases
}

/**
 * Text fields an operation changes, merged three ways (docs/offline.md,
 * "Text"): the field as its sender had it when they changed it; as it is
 * now; and as the operation has it. Changes on each side to different
 * blocks are both kept. The sender says what it had (`base`), as the web app
 * does; for those that don't, it's read from the first change by someone
 * else since the version they last saw, and only whole sets are merged.
 */
export const mergedText = async <State extends object>(
  tx: Db,
  asked: MergeAsked,
  fields: Record<string, FieldRule>,
  outcome: Outcome<State>
): Promise<TextMerged<State>> => {
  const text = Object.entries(outcome.changes).filter(
    ([field, change]) => fields[field]?.rule === MergeRule.TEXT && isText(change.to) && setsWhole(asked.request, field)
  )
  if (text.length === 0) return { outcome, clean: new Set() }
  // What the sender didn't say it started from, field by field, from the log.
  const read = await basesFromActivity(
    tx,
    asked,
    text.map(([field]) => field).filter((field) => asked.base?.[field] === undefined)
  )
  const state: Record<string, unknown> = { ...(outcome.state as Record<string, unknown>) }
  let changes = { ...outcome.changes }
  const clean = new Set<string>()
  for (const [field, ours] of text) {
    const base = asked.base?.[field] ?? read[field]
    const now = isText(ours.from) ? ours.from : ""
    if (base === undefined || base === now) continue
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
