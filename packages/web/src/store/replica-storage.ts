import type { IDBPDatabase } from "idb"
import type { LocalDb } from "../local/local-db.ts"
import type { QueuedOp } from "./outbox/queued-op.ts"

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
  load(): Promise<Saved | undefined>
  save(page: SavedPage): Promise<void>
  /** A whole new copy in place of the old: the first, or after the feed couldn't go on. The outbox stays. */
  replace(saved: Saved): Promise<void>
  /** The changes not yet answered, in order. */
  queued(): Promise<QueuedOp[]>
  /** Keeps a change, new or changed (tried, parked). */
  queue(op: QueuedOp): Promise<void>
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
  answered: () => Promise.resolve()
}

const FEED_ID = "feedId"
const CURSOR = "cursor"

/**
 * The copy in the person's database. A page and its cursor are written in
 * one transaction, so a cursor never says more is kept than is (a crash
 * between would lose changes for good).
 */
/** Errors WebKit gives a transaction it aborted, or a connection it lost, as it suspends the app: reopened and run once more. */
const LOST = new Set(["AbortError", "InvalidStateError", "UnknownError"])

const lost = (error: unknown): boolean => error instanceof DOMException && LOST.has(error.name)

/** Storage whose every call, failing as a lost connection does, closes the database (`reopen`) and runs once more. */
const retriedOnce = (storage: ReplicaStorage, reopen: () => void): ReplicaStorage => {
  const once =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        return await call(...args)
      } catch (error) {
        if (!lost(error)) throw error
        reopen()
        return await call(...args)
      }
    }
  return {
    load: once(() => storage.load()),
    save: once((saved: Parameters<ReplicaStorage["save"]>[0]) => storage.save(saved)),
    replace: once((saved: Parameters<ReplicaStorage["replace"]>[0]) => storage.replace(saved)),
    queued: once(() => storage.queued()),
    queue: once((op: QueuedOp) => storage.queue(op)),
    answered: once((id: string, record: StoredRecord | undefined) => storage.answered(id, record))
  }
}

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
    await Promise.all([
      ...put.map((record) => records.put(record)),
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
  answered: async (id, record) => {
    const db = await database()
    const tx = db.transaction(["records", "outbox"], "readwrite", STRICT)
    await Promise.all([
      ...(record ? [tx.objectStore("records").put(record)] : []),
      tx.objectStore("outbox").delete(id),
      tx.done
    ])
  }
})
