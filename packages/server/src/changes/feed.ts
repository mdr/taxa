import { and, asc, eq, gt, inArray, isNull, max, or } from "drizzle-orm"
import {
  SNAPSHOT_KINDS,
  FeedRecordType,
  type FeedPage,
  type FeedRecord,
  type SnapshotPage
} from "@taxa/shared/api/changes"
import { ProblemType } from "@taxa/shared/api/problem"
import type { DomainId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { changeLog, domainMembers, domains, serverMeta } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { MEMBERSHIP } from "./change-log.ts"
import { FEED_KINDS } from "./feed-kinds.ts"

/** Rows read for one page of the feed. */
const FEED_LIMIT = 1000

/** Records in one page of a snapshot. */
const SNAPSHOT_LIMIT = 500

/** Read as one snapshot of the database: a page's records and its cursor agree. */
const CONSISTENT = { isolationLevel: "repeatable read" } as const

const tooOld = (message: string): ProblemError => new ProblemError(ProblemType.CURSOR_TOO_OLD, message)

/** The feed's id, made when the log was. */
const feedIdOf = async (tx: Db): Promise<string> => {
  const [row] = await tx.select({ value: serverMeta.value }).from(serverMeta).where(eq(serverMeta.key, "feed_id"))
  if (!row) throw new Error("the server has no feed id: its migrations haven't run")
  return row.value
}

/** The last sequence written, or 0 before any. */
export const headOf = async (tx: Db): Promise<number> => {
  const [row] = await tx.select({ head: max(changeLog.sequence) }).from(changeLog)
  return row?.head ?? 0
}

const isKindName = (kind: string): kind is KindName => Object.values<string>(KindName).includes(kind)

/** Whether they're in the domain now: it's still there, and they're one of its members. */
const memberOf = async (tx: Db, caller: Caller, domainId: string): Promise<boolean> =>
  (
    await tx
      .select({ id: domains.id })
      .from(domains)
      .innerJoin(domainMembers, eq(domainMembers.domainId, domains.id))
      .where(
        and(eq(domains.id, domainId as DomainId), eq(domainMembers.userId, caller.user.id), isNull(domains.deletedAt))
      )
  ).length > 0

/** What one record's changes come to for the caller: as it is now, or gone. */
const recordFor = async (tx: Db, caller: Caller, kind: string, id: string): Promise<FeedRecord | undefined> => {
  if (kind === MEMBERSHIP) return { type: FeedRecordType.SCOPE, domainId: id, member: await memberOf(tx, caller, id) }
  if (!isKindName(kind)) return undefined
  const value = await FEED_KINDS[kind].read(tx, caller, id)
  return value === undefined ? { type: FeedRecordType.GONE, kind, id } : { type: FeedRecordType.PUT, kind, id, value }
}

/**
 * What's changed for the caller since `since`: each record changed, once, as
 * it is now (docs/offline.md, section 4). Refuses with CURSOR_TOO_OLD when
 * it can't go on from there: another feed, or a log that's fallen behind
 * the caller, as it does when a backup's restored.
 */
export const readFeed = (
  db: Db,
  caller: Caller,
  { since, feedId }: { since: number; feedId?: string | undefined }
): Promise<FeedPage> =>
  db.transaction(async (tx) => {
    const id = await feedIdOf(tx)
    const head = await headOf(tx)
    if (feedId !== undefined && feedId !== id)
      throw tooOld("That's another server's feed: start again from a snapshot.")
    if (since > head) throw tooOld(`The feed is at ${head}, behind ${since}: start again from a snapshot.`)
    const mine = tx
      .select({ domainId: domainMembers.domainId })
      .from(domainMembers)
      .where(eq(domainMembers.userId, caller.user.id))
    const rows = await tx
      .select({ sequence: changeLog.sequence, kind: changeLog.kind, recordId: changeLog.recordId })
      .from(changeLog)
      .where(
        and(
          gt(changeLog.sequence, since),
          or(
            inArray(changeLog.domainId, mine),
            inArray(changeLog.leftDomainId, mine),
            eq(changeLog.userId, caller.user.id)
          )
        )
      )
      .orderBy(asc(changeLog.sequence))
      .limit(FEED_LIMIT)
    // Each record once, where it last changed.
    const changed = new Map(rows.map(({ kind, recordId }) => [`${kind}/${recordId}`, { kind, recordId }]))
    const records: FeedRecord[] = []
    for (const { kind, recordId } of changed.values()) {
      const record = await recordFor(tx, caller, kind, recordId)
      if (record) records.push(record)
    }
    const more = rows.length === FEED_LIMIT
    return { feedId: id, cursor: more ? rows.at(-1)!.sequence : head, more, records }
  }, CONSISTENT)

/** The kind after this one in a snapshot, if any. */
const kindAfter = (kind: KindName): KindName | undefined => SNAPSHOT_KINDS[SNAPSHOT_KINDS.indexOf(kind) + 1]

/**
 * A page of everything the caller can see, or of one domain's, kind by kind
 * and by id. The client reads every page, keeps the first page's cursor, and
 * reads the feed from there: anything changed meanwhile comes again.
 */
export const readSnapshot = (
  db: Db,
  caller: Caller,
  { kind, after, domainId }: { kind: KindName; after: string | undefined; domainId: DomainId | undefined }
): Promise<SnapshotPage> =>
  db.transaction(async (tx) => {
    const page = await FEED_KINDS[kind].page(tx, caller, { after, limit: SNAPSHOT_LIMIT, domainId })
    const records = page.map(({ id, value }): FeedRecord => ({ type: FeedRecordType.PUT, kind, id, value }))
    const last = page.at(-1)
    const following = kindAfter(kind)
    const next =
      page.length === SNAPSHOT_LIMIT && last ? { kind, after: last.id } : following ? { kind: following } : undefined
    return { feedId: await feedIdOf(tx), cursor: await headOf(tx), records, ...(next && { next }) }
  }, CONSISTENT)
