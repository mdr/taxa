import { sql } from "drizzle-orm"
import type { AgentId, DomainId, UserId } from "@taxa/shared/ids"
import type { Instant, Version } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { changeLog } from "../database/schema.ts"

/** Who sees a record: a domain's members, perhaps narrowed to one of them, or one person alone. */
export interface Audience {
  domainId?: DomainId | undefined
  userId?: UserId | undefined
}

/** One record changed, as the change log keeps it: what and who for, never how. */
export interface ChangeRow {
  kind: string
  recordId: string
  version: Version
  fields: string[]
  domainId?: DomainId | undefined
  /** The domain it was seen in before, when that changed. */
  leftDomainId?: DomainId | undefined
  userId?: UserId | undefined
}

/** Someone joining or leaving a domain: the feed tells them to fetch it, or to drop it. */
export const MEMBERSHIP = "MEMBERSHIP"

/** Someone joined or left a domain, or it went: the feed tells them which by whether they're in it now. */
export const membership = (domainId: DomainId, userId: UserId, version: Version): ChangeRow => ({
  kind: MEMBERSHIP,
  recordId: domainId,
  version,
  fields: ["member"],
  userId
})

/** The change log's lock, which hands out sequences one committing transaction at a time. */
export const CHANGE_LOG_LOCK = 7_340_211

/** A record's change, for the log: where it's seen now, and where it was seen before if that's somewhere else. */
export const changeRow = (
  of: { kind: string; recordId: string; version: Version; fields: string[] },
  now: Audience,
  before: Audience | undefined
): ChangeRow => ({
  ...of,
  domainId: now.domainId,
  userId: now.userId,
  ...(before?.domainId !== undefined && before.domainId !== now.domainId && { leftDomainId: before.domainId })
})

/** Whether who sees it changed, so what's under it (a task's comments) is seen by others too. */
export const audienceChanged = (now: Audience, before: Audience | undefined): boolean =>
  before !== undefined && (before.domainId !== now.domainId || before.userId !== now.userId)

/**
 * Writes a transaction's rows just before it commits. The lock lasts until
 * commit, so sequences are handed out and committed in the same order, and
 * a reader at N never later finds a lower number appearing (docs/offline.md,
 * "One way to say something changed").
 */
export const writeChanges = async (
  tx: Db,
  rows: readonly ChangeRow[],
  { caller, now, opId }: { caller: Caller | undefined; now: Instant; opId?: string | undefined }
): Promise<void> => {
  if (rows.length === 0) return
  await tx.execute(sql`select pg_advisory_xact_lock(${CHANGE_LOG_LOCK})`)
  const at = new Date(now)
  await tx.insert(changeLog).values(
    rows.map((row) => ({
      at,
      kind: row.kind,
      recordId: row.recordId,
      version: row.version,
      fields: row.fields,
      domainId: row.domainId,
      leftDomainId: row.leftDomainId,
      userId: row.userId,
      actorUserId: caller?.user.id,
      actorAgentId: caller?.agent?.id satisfies AgentId | undefined,
      opId
    }))
  )
}
