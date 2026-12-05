import { taxaApi } from "../api/taxa-api.ts"
import { appLogger } from "../telemetry/app-telemetry.ts"
import { LOG_CODES } from "../telemetry/codes.ts"
import { Drafts, memoryDraftStore, type DraftStore } from "./drafts.ts"
import { localDraftStore, openLocalDb } from "./local-db.ts"

const LAST_PERSON = "taxa.lastPerson"

/** Whoever was last signed in on this device, if anyone. */
const lastPerson = (): string | undefined => {
  try {
    return localStorage.getItem(LAST_PERSON) ?? undefined
  } catch {
    return undefined
  }
}

/** Who's signed in: asked of the server, or, without one, whoever was last. */
const personId = async (): Promise<string> => {
  const me = await taxaApi.me().catch(() => undefined)
  if (me === undefined) {
    const last = lastPerson()
    if (last === undefined) throw new Error("no one is known to be signed in")
    return last
  }
  try {
    localStorage.setItem(LAST_PERSON, me.user.id)
  } catch {
    // Not remembered; it's asked again next time.
  }
  return me.user.id
}

/** The device's database, or, where it can't be opened (some private windows), this page's memory. */
const draftStore = (): DraftStore & { open: () => Promise<unknown> } => {
  const memory = memoryDraftStore()
  let chosen: Promise<DraftStore> | undefined
  const store = (): Promise<DraftStore> =>
    (chosen ??= personId()
      .then((id) => openLocalDb(id))
      .then((db) => localDraftStore(() => Promise.resolve(db)))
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
