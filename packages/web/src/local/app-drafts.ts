import { appLogger } from "../telemetry/app-telemetry.ts"
import { LOG_CODES } from "../telemetry/codes.ts"
import { Drafts, memoryDraftStore, type DraftStore } from "./drafts.ts"
import { appLocalDb, closeLocalDb } from "./app-local-db.ts"
import { localDraftStore } from "./local-db.ts"

/** The device's database, or, where it can't be opened (some private windows), this page's memory. */
const draftStore = (): DraftStore & { open: () => Promise<unknown> } => {
  const memory = memoryDraftStore()
  let chosen: Promise<DraftStore> | undefined
  const store = (): Promise<DraftStore> =>
    // Opened each time it's needed: it's closed as the page hides or freezes, and opened afresh after.
    (chosen ??= appLocalDb()
      .then(() => localDraftStore(appLocalDb, closeLocalDb))
      .catch((error: unknown) => {
        appLogger.warn(LOG_CODES.local.unavailable, "drafts are kept for this page only", { error: String(error) })
        return memory
      }))
  return {
    open: store,
    get: async (key) => (await store()).get(key),
    put: async (key, text) => (await store()).put(key, text),
    delete: async (key) => (await store()).delete(key)
  }
}

const store = draftStore()

/** Opens the device's database as the app starts, so the first keystrokes aren't waiting on it. */
export const openDrafts = (): void => void store.open()

export const appDrafts = new Drafts(store)
