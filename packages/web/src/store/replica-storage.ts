import type { IDBPDatabase } from "idb"
import type { LocalDb } from "../local/local-db.ts"
import { reopenedOnce } from "../local/reopened.ts"
import { dependsOn, type QueuedOp } from "./outbox/queued-op.ts"

/** A record as it's kept: its kind, its id, and its value as the server sent it. */
export interface StoredRecord {
  kind: string
  id: string
  value: unknown
}

/** The copy as it was last kept: every record, the feed it follows, and how far it's read. */
export interface Saved {
  records: StoredRecord[]
  feedId: string
  cursor: number
}

/** What a page of the feed changed: records kept and dropped, and the cursor after them, kept together. */
interface SavedPage {
  put: StoredRecord[]
  dropped: { kind: string; id: string }[]
  feedId: string
  cursor: number
}

/** Where the copy is kept between visits (docs/offline.md, "The database"). */
export interface ReplicaStorage {
  /** Whose copy this is, if it's anyone's in particular: their changes are sent as theirs alone. */
  readonly owner?: string
  load(): Promise<Saved | undefined>
  save(page: SavedPage): Promise<void>
  /** A whole new copy in place of the old: the first, or after the feed couldn't go on. The outbox stays. */
  replace(saved: Saved): Promise<void>
  /** The changes not yet answered, in order. */
  queued(): Promise<QueuedOp[]>
  /** Keeps a new change. */
  queue(op: QueuedOp): Promise<void>
  /** Keeps a change tried or parked, if it's still kept: false if another tab's sent or taken it back meanwhile. */
  requeue(op: QueuedOp): Promise<boolean>
  /** Whether a change is still kept: not sent or taken back by another tab. */
  has(id: string): Promise<boolean>
  /** Marks a change as being sent, in one step with finding it still kept: false if another tab's sent or taken it back. */
  claim(id: string): Promise<boolean>
  /** A change wasn't sent after all (the network failed before the server had it): it can be taken back again. */
  release(id: string): Promise<void>
  /**
   * Takes a change back, in one step with finding it can be: still kept,
   * not being sent, and nothing kept after it depending on it. Whether it was.
   */
  takeBack(op: QueuedOp): Promise<boolean>
  /** A change answered: the record as the server answered, kept as it leaves the outbox, together. */
  answered(id: string, record: StoredRecord | undefined): Promise<void>
}

/** Kept nowhere: each visit starts from a snapshot. For tests, and where the device's database won't open. */
export const NO_STORAGE: ReplicaStorage = {
  load: () => Promise.resolve(undefined),
  save: () => Promise.resolve(),
  replace: () => Promise.resolve(),
  queued: () => Promise.resolve([]),
  queue: () => Promise.resolve(),
  requeue: () => Promise.resolve(true),
  has: () => Promise.resolve(true),
  claim: () => Promise.resolve(true),
  release: () => Promise.resolve(),
  takeBack: () => Promise.resolve(true),
  answered: () => Promise.resolve()
}

const FEED_ID = "feedId"
const CURSOR = "cursor"

/**
 * The copy in the person's database. A page and its cursor are written in
 * one transaction, so a cursor never says more is kept than is (a crash
 * between would lose changes for good).
 */
/** Storage whose every call, failing as a lost connection does, closes the database (`reopen`) and runs once more. */
const retriedOnce = (storage: ReplicaStorage, reopen: () => void): ReplicaStorage => {
  const once = <A extends unknown[], R>(call: (...args: A) => Promise<R>): ((...args: A) => Promise<R>) =>
    reopenedOnce(call, reopen)
  return {
    load: once(() => storage.load()),
    save: once((saved: Parameters<ReplicaStorage["save"]>[0]) => storage.save(saved)),
    replace: once((saved: Parameters<ReplicaStorage["replace"]>[0]) => storage.replace(saved)),
    queued: once(() => storage.queued()),
    queue: once((op: QueuedOp) => storage.queue(op)),
    requeue: once((op: QueuedOp) => storage.requeue(op)),
    has: once((id: string) => storage.has(id)),
    claim: once((id: string) => storage.claim(id)),
    release: once((id: string) => storage.release(id)),
    takeBack: once((op: QueuedOp) => storage.takeBack(op)),
    answered: once((id: string, record: StoredRecord | undefined) => storage.answered(id, record))
  }
}

const versionOf = (value: unknown): number => (value as { version?: number } | undefined)?.version ?? 0

/** Whether a record arriving may replace what's kept: not if what's kept is newer, written meanwhile by another tab. */
export const replaces = (arriving: StoredRecord, kept: StoredRecord | undefined): boolean =>
  kept === undefined || versionOf(kept.value) <= versionOf(arriving.value)

/** Changes that exist nowhere else are written to disk before they're taken as kept, not just to the browser's cache. */
const STRICT = { durability: "strict" } as const

/** The person's database; `reopen` closes it so the next call opens it afresh. */
export const idbStorage = (
  database: () => Promise<IDBPDatabase<LocalDb>>,
  reopen: () => void = () => undefined
): ReplicaStorage => retriedOnce(rawIdbStorage(database), reopen)

const rawIdbStorage = (database: () => Promise<IDBPDatabase<LocalDb>>): ReplicaStorage => ({
  load: async () => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readonly")
    const [records, feedId, cursor] = await Promise.all([
      tx.objectStore("records").getAll(),
      tx.objectStore("meta").get(FEED_ID),
      tx.objectStore("meta").get(CURSOR),
      tx.done
    ])
    if (typeof feedId?.value !== "string" || typeof cursor?.value !== "number") return undefined
    return { records, feedId: feedId.value, cursor: cursor.value }
  },
  save: async ({ put, dropped, feedId, cursor }) => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readwrite")
    const records = tx.objectStore("records")
    const meta = tx.objectStore("meta")
    const kept = await Promise.all(put.map((record) => records.get([record.kind, record.id])))
    await Promise.all([
      ...put.filter((record, index) => replaces(record, kept[index])).map((record) => records.put(record)),
      ...dropped.map(({ kind, id }) => records.delete([kind, id])),
      meta.put({ name: FEED_ID, value: feedId }),
      meta.put({ name: CURSOR, value: cursor }),
      tx.done
    ])
  },
  replace: async ({ records: all, feedId, cursor }) => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readwrite")
    const records = tx.objectStore("records")
    const meta = tx.objectStore("meta")
    await records.clear()
    await Promise.all([
      ...all.map((record) => records.put(record)),
      meta.put({ name: FEED_ID, value: feedId }),
      meta.put({ name: CURSOR, value: cursor }),
      tx.done
    ])
  },
  queued: async () => (await (await database()).getAll("outbox")).sort((a, b) => a.seq - b.seq),
  queue: async (op) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    await Promise.all([tx.store.put(op), tx.done])
  },
  requeue: async (op) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const kept = await tx.store.get(op.id)
    // Claimed by a tab sending it stays claimed.
    if (kept) await tx.store.put(kept.claimed ? { ...op, claimed: true } : op)
    await tx.done
    return kept !== undefined
  },
  has: async (id) => (await (await database()).getKey("outbox", id)) !== undefined,
  claim: async (id) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const kept = await tx.store.get(id)
    if (kept) await tx.store.put({ ...kept, claimed: true })
    await tx.done
    return kept !== undefined
  },
  release: async (id) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const kept = await tx.store.get(id)
    if (kept?.claimed) {
      const { claimed: _, ...released } = kept
      await tx.store.put(released)
    }
    await tx.done
  },
  takeBack: async (op) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const all = await tx.store.getAll()
    const kept = all.find(({ id }) => id === op.id)
    const can = kept !== undefined && !kept.claimed && !all.some((later) => dependsOn(later, kept))
    if (can) await tx.store.delete(op.id)
    await tx.done
    return can
  },
  answered: async (id, record) => {
    const db = await database()
    const tx = db.transaction(["records", "outbox"], "readwrite", STRICT)
    const kept = record ? await tx.objectStore("records").get([record.kind, record.id]) : undefined
    await Promise.all([
      ...(record && replaces(record, kept) ? [tx.objectStore("records").put(record)] : []),
      tx.objectStore("outbox").delete(id),
      tx.done
    ])
  }
})
