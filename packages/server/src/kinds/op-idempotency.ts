import { and, eq } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { KindName } from "@taxa/shared/kinds/kind"
import type { OpAnswer } from "@taxa/shared/kinds/operation"
import type { Instant } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { idempotencyKeys } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"

/** What's kept under an operation's id: `id` is the record's, which purging finds it by. */
interface Kept {
  id: string
  /** What it made or changed has been deleted for good, and the answer with it. */
  purged?: true
  kind: KindName
  type: string
  answer: OpAnswer<unknown>
}

interface Asked {
  key: string
  kind: KindName
  type: string
}

const LONGEST_KEY = 200

/** An operation's id as it's kept. */
export const keyOf = (id: string | undefined): string | undefined => id?.slice(0, LONGEST_KEY) || undefined

/**
 * Claims an operation's id, in the operation's own transaction, so the claim
 * and the change commit together or not at all. Undefined if it's new. If
 * it's been used, the answer kept then: a second request arriving while the
 * first is still under way waits here for it to finish.
 */
export const claimed = async (
  tx: Db,
  caller: Caller,
  { key, kind, type }: Asked,
  now: Instant
): Promise<OpAnswer<unknown> | undefined> => {
  const mine = and(eq(idempotencyKeys.userId, caller.user.id), eq(idempotencyKeys.key, key))
  const claim = await tx
    .insert(idempotencyKeys)
    .values({ userId: caller.user.id, key, createdAt: new Date(now), status: 200, body: {} })
    .onConflictDoNothing()
    .returning({ key: idempotencyKeys.key })
  if (claim.length > 0) return undefined
  const [seen] = await tx.select({ body: idempotencyKeys.body }).from(idempotencyKeys).where(mine)
  const kept = seen?.body as Partial<Kept> | undefined
  if (kept?.purged)
    throw new ProblemError(
      ProblemType.NOT_FOUND,
      "That change was made, and what it made or changed has since been deleted for good."
    )
  // Kept before answers said what they were for: the record alone.
  if (kept?.answer === undefined) return { record: kept, changed: false, changes: {}, replaced: [] }
  if (kept.kind !== kind || kept.type !== type)
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      "That Idempotency-Key has been used for a different change: send a new one with each change, and the same one only to retry it."
    )
  return kept.answer
}

/** Keeps an operation's answer under its id, for any retry. */
export const keep = async (
  tx: Db,
  caller: Caller,
  { key, kind, type }: Asked,
  kept: Omit<Kept, "kind" | "type">
): Promise<void> => {
  const body: Kept = { ...kept, kind, type }
  await tx
    .update(idempotencyKeys)
    .set({ body })
    .where(and(eq(idempotencyKeys.userId, caller.user.id), eq(idempotencyKeys.key, key)))
}

/**
 * The version an earlier operation of the caller's brought `record` to, by
 * the operation's id; undefined if it changed nothing, isn't known, or was
 * of another kind or record.
 */
export const versionMadeBy = async (
  tx: Db,
  caller: Caller,
  id: string,
  target: { kind: KindName; record: string }
): Promise<number | undefined> => {
  const key = keyOf(id)
  if (key === undefined) return undefined
  const [seen] = await tx
    .select({ body: idempotencyKeys.body })
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.userId, caller.user.id), eq(idempotencyKeys.key, key)))
  const kept = seen?.body as Partial<Kept> | undefined
  const answer = kept?.answer
  if (!answer?.changed || kept?.kind !== target.kind) return undefined
  const { version, id: record } = answer.record as { version?: unknown; id?: unknown }
  if (record !== target.record) return undefined
  return typeof version === "number" ? version : undefined
}
