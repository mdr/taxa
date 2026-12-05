import { z } from "zod"
import { KindName } from "../kinds/kind.ts"

/**
 * Where a browser follows changes: a stream of server-sent events. The first
 * is HELLO_EVENT, then a CHANGED_EVENT whenever something its person can see
 * has changed, so it can read the feed from where it was.
 */
export const CHANGES_STREAM_PATH = "/api/changes/stream"

/** Something its person can see has changed: the log's head after it. */
export const CHANGED_EVENT = "changed"

/** The stream is open: which build the server is, and where the log's head is. */
export const HELLO_EVENT = "hello"

/** What's changed since a point in the log: `GET /api/changes?since=N`. */
export const CHANGES_PATH = "/api/changes"

/** Everything its caller can see, page by page, to start from: `GET /api/changes/snapshot`. */
export const SNAPSHOT_PATH = "/api/changes/snapshot"

export enum FeedRecordType {
  /** The record as it is now, deleted or not: kept if its version is at least the one held. */
  PUT = "PUT",
  /** Out of the caller's sight, or gone for good: dropped. It may name something never held. */
  GONE = "GONE",
  /** The caller joined a domain (fetch its snapshot) or left it (drop what's scoped to it). */
  SCOPE = "SCOPE"
}

/** A kind's name: one a newer server has, that this build doesn't know, is passed on as it came, not refused. */
const FeedKindSchema = z.string()

const FeedRecordSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal(FeedRecordType.PUT), kind: FeedKindSchema, id: z.string(), value: z.unknown() }),
  z.object({ type: z.literal(FeedRecordType.GONE), kind: FeedKindSchema, id: z.string() }),
  z.object({ type: z.literal(FeedRecordType.SCOPE), domainId: z.string(), member: z.boolean() })
])

export type FeedRecord = z.infer<typeof FeedRecordSchema>

export const FeedPageSchema = z.object({
  /** Which log this is: a different one (a restored backup) means starting again. */
  feedId: z.string(),
  /** Where to read from next. */
  cursor: z.number().int(),
  /** There's more to read straight away. */
  more: z.boolean(),
  records: z.array(FeedRecordSchema)
})

export type FeedPage = z.infer<typeof FeedPageSchema>

/** The order a snapshot comes in, kind by kind. */
export const SNAPSHOT_KINDS: readonly KindName[] = [
  KindName.TASK,
  KindName.EVENT,
  KindName.COMMENT,
  KindName.DAY_PLAN,
  KindName.SESSION
]

export const SnapshotPageSchema = z.object({
  feedId: z.string(),
  /** The log's head when the first page was read: where to read the feed from once every page is in. */
  cursor: z.number().int(),
  records: z.array(FeedRecordSchema),
  /** The next page to ask for, if there is one. */
  next: z.object({ kind: z.enum(KindName), after: z.string().optional() }).optional()
})

export type SnapshotPage = z.infer<typeof SnapshotPageSchema>
