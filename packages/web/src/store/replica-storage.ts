import type { IDBPDatabase } from "idb"
import type { LocalDb } from "../local/local-db.ts"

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
  /** A whole new copy in place of the old: the first, or after the feed couldn't go on. */
  replace(saved: Saved): Promise<void>
}

/** Kept nowhere: each visit starts from a snapshot. For tests, and where the device's database won't open. */
export const NO_STORAGE: ReplicaStorage = {
  load: () => Promise.resolve(undefined),
  save: () => Promise.resolve(),
  replace: () => Promise.resolve()
}

const FEED_ID = "feedId"
const CURSOR = "cursor"

/**
 * The copy in the person's database. A page and its cursor are written in
 * one transaction, so a cursor never says more is kept than is (a crash
 * between would lose changes for good).
 */
export const idbStorage = (database: () => Promise<IDBPDatabase<LocalDb>>): ReplicaStorage => ({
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
  }
})
