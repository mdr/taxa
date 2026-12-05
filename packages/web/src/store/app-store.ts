import { taxaApi } from "../api/taxa-api.ts"
import { appLocalDb, closeLocalDb } from "../local/app-local-db.ts"
import { serverClock } from "../api/server-clock.ts"
import { appLogger } from "../telemetry/app-telemetry.ts"
import { LOG_CODES } from "../telemetry/codes.ts"
import { idbStorage, NO_STORAGE, type ReplicaStorage } from "./replica-storage.ts"
import { appConnection } from "./connection.ts"
import { StoreService } from "./store-service.ts"

/** The person's database on this device, or, where it can't be opened, nowhere: each visit then starts from a snapshot. */
let chosen: Promise<ReplicaStorage> | undefined
const storage = (): Promise<ReplicaStorage> => (chosen ??= choose())

/** Set once a copy's been kept, so a copy found missing later is known to have been cleared by the browser. */
const KEPT_A_COPY = "taxa.keptCopy"

const remembered = (): boolean => {
  try {
    return localStorage.getItem(KEPT_A_COPY) === "yes"
  } catch {
    return false
  }
}

const remember = (): void => {
  try {
    localStorage.setItem(KEPT_A_COPY, "yes")
  } catch {
    // Not remembered: a cleared copy just goes unremarked.
  }
}

/** Asks the browser not to clear the copy to make room; Safari clears a site's data after weeks unused unless it's granted. */
const askToPersist = async (): Promise<void> => {
  const persisted = await navigator.storage.persist().catch(() => false)
  appLogger.info(
    LOG_CODES.local.persisted,
    persisted ? "the copy is kept until cleared" : "the browser may clear the copy",
    {
      persisted
    }
  )
}

/** The person's database, saying when a copy kept before has gone (the browser cleared it): it's fetched again either way. */
const watched = (storage: ReplicaStorage): ReplicaStorage => ({
  ...storage,
  load: async () => {
    const kept = await storage.load()
    if (!kept && remembered()) appLogger.warn(LOG_CODES.local.cleared, "the copy kept on this device was cleared")
    return kept
  },
  save: (page) => storage.save(page),
  replace: async (saved) => {
    await storage.replace(saved)
    if (!remembered()) void askToPersist()
    remember()
  }
})

const choose = async (): Promise<ReplicaStorage> => {
  try {
    await appLocalDb()
    return watched(idbStorage(appLocalDb, closeLocalDb))
  } catch (error) {
    appLogger.warn(LOG_CODES.local.unavailable, "the copy is kept for this page only", { error: String(error) })
    return NO_STORAGE
  }
}

/** The page's one copy of what its person can see, kept on the device. */
export const appStore = new StoreService(taxaApi, appLogger, storage, appConnection, undefined, undefined, serverClock)

// Back online, as the browser sees it: what's waiting goes at once, not at the next retry.
globalThis.addEventListener("online", () => void appStore.pull())
// Back in view: caught up, with what other tabs queued, rather than waiting on the live stream, which iOS drops while it's hidden.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void appStore.pull()
})
