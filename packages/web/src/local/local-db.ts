import { openDB, type DBSchema, type IDBPDatabase } from "idb"
import { reopenedOnce } from "./reopened.ts"
import { realClock } from "@taxa/shared/clock"
import type { QueuedOp } from "../store/outbox/queued-op.ts"
import type { DraftStore } from "./drafts.ts"

/**
 * The device's database's layout. Raised with each change to its stores or
 * indexes, with a step in `upgrade` from the version before; never lowered
 * (docs/offline.md, "Migrations").
 */
const LOCAL_SCHEMA = 4

export interface LocalDb extends DBSchema {
  /** Unsaved editor text, across a reload: the person's, kept until it's saved or thrown away. */
  drafts: { key: string; value: { key: string; text: string; keptAt: number } }
  /** The copy of every record its person can see, each as the server sent it: safe to drop and fetch again. */
  records: { key: [string, string]; value: { kind: string; id: string; value: unknown } }
  /** Facts about the copy: the feed it follows, and where it's read to. */
  meta: { key: string; value: { name: string; value: unknown } }
  /** Changes made here that the server hasn't answered yet, in order: they exist nowhere else. */
  outbox: { key: string; value: QueuedOp }
}

/**
 * One database per person, so whoever signs in next never sees another's.
 * `blocking` is told when another tab needs it closed: to delete it, signing
 * out, or to upgrade it, for a newer build.
 */
export const openLocalDb = (userId: string, blocking: () => void = () => undefined): Promise<IDBPDatabase<LocalDb>> =>
  openDB<LocalDb>(`taxa-${userId}`, LOCAL_SCHEMA, {
    blocking,
    upgrade: (db, from) => {
      if (from < 1) db.createObjectStore("drafts", { keyPath: "key" })
      if (from < 2) {
        db.createObjectStore("records", { keyPath: ["kind", "id"] })
        db.createObjectStore("meta", { keyPath: "name" })
      }
      // Keyed by the change's own id, so two tabs queueing at once never overwrite each other's (unreleased before 4).
      if (from < 4) {
        if (from >= 3) db.deleteObjectStore("outbox")
        db.createObjectStore("outbox", { keyPath: "id" })
      }
    }
  })

/** Drafts in the person's database, opened when first needed. */
export const localDraftStore = (
  database: () => Promise<IDBPDatabase<LocalDb>>,
  reopen: () => void = () => undefined
): DraftStore => ({
  get: reopenedOnce(async (key: string) => (await (await database()).get("drafts", key))?.text, reopen),
  put: reopenedOnce(async (key: string, text: string) => {
    await (await database()).put("drafts", { key, text, keptAt: realClock.now() })
  }, reopen),
  delete: reopenedOnce(async (key: string) => {
    await (await database()).delete("drafts", key)
  }, reopen)
})
