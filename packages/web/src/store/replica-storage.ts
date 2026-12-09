import type { IDBPDatabase, IDBPObjectStore } from "idb"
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

/** Which feed the kept copy follows and how far it's read: what a write expects to find, or it's left unwritten. */
export interface Position {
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
  /** Where the copy kept has read to, if there is one: for writing over a copy that can't itself be read. */
  position(): Promise<Position | undefined>
  /**
   * Keeps a page, if the copy kept is still at `from`, where this tab last
   * found it: false, writing nothing, if another tab's moved it since.
   */
  save(page: SavedPage, from: Position | undefined): Promise<boolean>
  /**
   * A whole new copy in place of the old (the first, or after the feed
   * couldn't go on), if what's kept is still at `from`, as with `save`. The outbox stays.
   */
  replace(saved: Saved, from: Position | undefined): Promise<boolean>
  /** The changes not yet answered, in order. */
  queued(): Promise<QueuedOp[]>
  /**
   * Keeps a new change, after every change kept so far, by any tab: its
   * place is the larger of the one it brings and one on from the last kept.
   * The place it's kept at.
   */
  queue(op: QueuedOp): Promise<number>
  /** Keeps a change tried or parked, if it's still kept: false if another tab's sent or taken it back meanwhile. */
  requeue(op: QueuedOp): Promise<boolean>
  /** Whether a change is still kept: not sent or taken back by another tab. */
  has(id: string): Promise<boolean>
  /**
   * Marks a change as being sent, in one step with finding it still kept and
   * first: not if another tab's sent or taken it back, nor while a change
   * kept before it, not set aside, is still to be answered.
   */
  claim(id: string): Promise<Claim>
  /**
   * Takes a change back, in one step with finding it can be: still kept,
   * not being sent, and nothing kept after it depending on it. Whether it was.
   */
  takeBack(op: QueuedOp): Promise<boolean>
  /**
   * A change answered: the record as the server answered, kept as it leaves
   * the outbox, together. Unless the change `made` it, only over one kept:
   * if it's not, another tab's read that it's gone.
   */
  answered(id: string, record: StoredRecord | undefined, options: { made: boolean }): Promise<void>
}

/** Whether a change could be marked as being sent. */
export enum Claim {
  CLAIMED = "CLAIMED",
  /** Sent or taken back by another tab. */
  GONE = "GONE",
  /** A change kept before it, perhaps by another tab, is still to be answered: that goes first. */
  BEHIND = "BEHIND"
}

/** Whether a change kept before another is still to be sent before it: not if it's been set aside. */
const before = (kept: QueuedOp, op: QueuedOp): boolean => kept.seq < op.seq && !kept.parked

/** Kept nowhere: each visit starts from a snapshot. For tests, and where the device's database won't open. */
export const NO_STORAGE: ReplicaStorage = {
  load: () => Promise.resolve(undefined),
  position: () => Promise.resolve(undefined),
  save: () => Promise.resolve(true),
  replace: () => Promise.resolve(true),
  queued: () => Promise.resolve([]),
  queue: (op) => Promise.resolve(op.seq),
  requeue: () => Promise.resolve(true),
  has: () => Promise.resolve(true),
  claim: () => Promise.resolve(Claim.CLAIMED),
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
    position: once(() => storage.position()),
    save: once((saved: Parameters<ReplicaStorage["save"]>[0], from: Position | undefined) => storage.save(saved, from)),
    replace: once((saved: Saved, from: Position | undefined) => storage.replace(saved, from)),
    queued: once(() => storage.queued()),
    queue: once((op: QueuedOp) => storage.queue(op)),
    requeue: once((op: QueuedOp) => storage.requeue(op)),
    has: once((id: string) => storage.has(id)),
    claim: once((id: string) => storage.claim(id)),
    takeBack: once((op: QueuedOp) => storage.takeBack(op)),
    answered: once((id: string, record: StoredRecord | undefined, options: { made: boolean }) =>
      storage.answered(id, record, options)
    )
  }
}

const versionOf = (value: unknown): number => (value as { version?: number } | undefined)?.version ?? 0

/** Whether a record arriving may replace what's kept: not if what's kept is newer, written meanwhile by another tab. */
export const replaces = (arriving: StoredRecord, kept: StoredRecord | undefined): boolean =>
  kept === undefined || versionOf(kept.value) <= versionOf(arriving.value)

/** Whether two positions are the same: both nowhere, or the same feed read as far. */
export const samePosition = (a: Position | undefined, b: Position | undefined): boolean =>
  a?.feedId === b?.feedId && a?.cursor === b?.cursor

/** Changes that exist nowhere else are written to disk before they're taken as kept, not just to the browser's cache. */
const STRICT = { durability: "strict" } as const

/** The person's database; `reopen` closes it so the next call opens it afresh. */
export const idbStorage = (
  database: () => Promise<IDBPDatabase<LocalDb>>,
  reopen: () => void = () => undefined
): ReplicaStorage => retriedOnce(rawIdbStorage(database), reopen)

/** Where the copy kept has read to, if it's anywhere. */
const positionIn = async (
  meta: Pick<IDBPObjectStore<LocalDb, ["meta"], "meta">, "get">
): Promise<Position | undefined> => {
  const [feedId, cursor] = await Promise.all([meta.get(FEED_ID), meta.get(CURSOR)])
  return typeof feedId?.value === "string" && typeof cursor?.value === "number"
    ? { feedId: feedId.value, cursor: cursor.value }
    : undefined
}

/** A write left undone: another tab's moved the copy on since this one read it. */
const unwritten = async (tx: { done: Promise<void> }): Promise<false> => {
  await tx.done
  return false
}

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
  position: async () => positionIn((await database()).transaction("meta").store),
  save: async ({ put, dropped, feedId, cursor }, from) => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readwrite")
    const records = tx.objectStore("records")
    const meta = tx.objectStore("meta")
    // Checked before anything's written, in the same transaction, so no other tab's write can come between.
    if (!samePosition(await positionIn(meta), from)) return await unwritten(tx)
    const kept = await Promise.all(put.map((record) => records.get([record.kind, record.id])))
    await Promise.all([
      ...put.filter((record, index) => replaces(record, kept[index])).map((record) => records.put(record)),
      ...dropped.map(({ kind, id }) => records.delete([kind, id])),
      meta.put({ name: FEED_ID, value: feedId }),
      meta.put({ name: CURSOR, value: cursor }),
      tx.done
    ])
    return true
  },
  replace: async ({ records: all, feedId, cursor }, from) => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readwrite")
    const records = tx.objectStore("records")
    const meta = tx.objectStore("meta")
    if (!samePosition(await positionIn(meta), from)) return await unwritten(tx)
    await records.clear()
    await Promise.all([
      ...all.map((record) => records.put(record)),
      meta.put({ name: FEED_ID, value: feedId }),
      meta.put({ name: CURSOR, value: cursor }),
      tx.done
    ])
    return true
  },
  queued: async () => (await (await database()).getAll("outbox")).sort((a, b) => a.seq - b.seq),
  queue: async (op) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const last = Math.max(0, ...(await tx.store.getAll()).map(({ seq }) => seq))
    const seq = Math.max(op.seq, last + 1)
    await Promise.all([tx.store.put({ ...op, seq }), tx.done])
    return seq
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
    const all = await tx.store.getAll()
    const kept = all.find((op) => op.id === id)
    const claim = !kept ? Claim.GONE : all.some((op) => before(op, kept)) ? Claim.BEHIND : Claim.CLAIMED
    if (kept && claim === Claim.CLAIMED) await tx.store.put({ ...kept, claimed: true })
    await tx.done
    return claim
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
  answered: async (id, record, { made }) => {
    const db = await database()
    const tx = db.transaction(["records", "outbox"], "readwrite", STRICT)
    const kept = record ? await tx.objectStore("records").get([record.kind, record.id]) : undefined
    await Promise.all([
      ...(record && (made || kept) && replaces(record, kept) ? [tx.objectStore("records").put(record)] : []),
      tx.objectStore("outbox").delete(id),
      tx.done
    ])
  }
})
