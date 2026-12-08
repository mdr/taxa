import { taxaApi } from "../api/taxa-api.ts"
import { appLocalDb, closeLocalDb, localDbOwner } from "../local/app-local-db.ts"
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
  save: (page, from) => storage.save(page, from),
  replace: async (saved, from) => {
    const written = await storage.replace(saved, from)
    if (!remembered()) void askToPersist()
    remember()
    return written
  }
})

const choose = async (): Promise<ReplicaStorage> => {
  try {
    await appLocalDb()
    return { ...watched(idbStorage(appLocalDb, closeLocalDb)), owner: localDbOwner() }
  } catch (error) {
    // A newer build's upgraded it: this page is out of date, and reloads for the new build, once.
    if (error instanceof DOMException && error.name === "VersionError" && reloadOnce())
      return new Promise(() => undefined)
    appLogger.warn(LOG_CODES.local.unavailable, "the copy is kept for this page only", { error: String(error) })
    return NO_STORAGE
  }
}

const RELOADED = "taxa.reloadedForNewerCopy"

/** Reloads, unless this tab's done so already for the same reason: false if it has. */
const reloadOnce = (): boolean => {
  try {
    if (sessionStorage.getItem(RELOADED) ?? undefined) return false
    sessionStorage.setItem(RELOADED, "1")
  } catch {
    return false
  }
  location.reload()
  return true
}

/** The page's one copy of what its person can see, kept on the device. */
export const appStore = new StoreService(taxaApi, appLogger, storage, appConnection, undefined, undefined, serverClock)

// Back online, as the browser sees it: what's waiting goes at once, not at the next retry.
/** Tries again: sending too, if being signed out or too old stopped it, as they may have signed in or updated since. */
const tryAgain = (): void => {
  appStore.resume()
  void appStore.pull()
}

globalThis.addEventListener("online", tryAgain)
// Back in view: caught up, with what other tabs queued, rather than waiting on the live stream, which iOS drops while it's hidden.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tryAgain()
})
