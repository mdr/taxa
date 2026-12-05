import { openDB, type DBSchema, type IDBPDatabase } from "idb"
import { realClock } from "@taxa/shared/clock"
import type { DraftStore } from "./drafts.ts"

/**
 * The device's database's layout. Raised with each change to its stores or
 * indexes, with a step in `upgrade` from the version before; never lowered
 * (docs/offline.md, "Migrations").
 */
const LOCAL_SCHEMA = 1

interface LocalDb extends DBSchema {
  /** Unsaved editor text, across a reload: the person's, kept until it's saved or thrown away. */
  drafts: { key: string; value: { key: string; text: string; keptAt: number } }
}

/** One database per person, so whoever signs in next never sees another's. */
export const openLocalDb = (userId: string): Promise<IDBPDatabase<LocalDb>> =>
  openDB<LocalDb>(`taxa-${userId}`, LOCAL_SCHEMA, {
    upgrade: (db, from) => {
      if (from < 1) db.createObjectStore("drafts", { keyPath: "key" })
    }
  })

/** Drafts in the person's database, opened when first needed. */
export const localDraftStore = (database: () => Promise<IDBPDatabase<LocalDb>>): DraftStore => ({
  get: async (key) => (await (await database()).get("drafts", key))?.text,
  put: async (key, text) => {
    await (await database()).put("drafts", { key, text, keptAt: realClock.now() })
  },
  delete: async (key) => {
    await (await database()).delete("drafts", key)
  }
})
