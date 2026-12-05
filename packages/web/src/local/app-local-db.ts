import { deleteDB, type IDBPDatabase } from "idb"
import { taxaApi } from "../api/taxa-api.ts"
import { openLocalDb, type LocalDb } from "./local-db.ts"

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

let opened: Promise<IDBPDatabase<LocalDb>> | undefined

/** The signed-in person's database on this device, opened once; it fails where it can't be opened (some private windows). */
export const appLocalDb = (): Promise<IDBPDatabase<LocalDb>> =>
  (opened ??= personId().then((id) => openLocalDb(id, makeWay)))

/**
 * Another tab's signing out, deleting the copy, or a newer build's upgrading
 * it: this one closes it, so neither waits, and starts again, signed out or
 * on the newer build. What's being written is kept as drafts already.
 */
const makeWay = (): void => {
  void opened?.then((database) => database.close())
  opened = undefined
  location.reload()
}

/** Deletes the signed-in person's database on this device, as signing out does, and who was last here. */
export const forgetLocalDb = async (): Promise<void> => {
  const last = lastPerson()
  ;(await opened?.catch(() => undefined))?.close()
  opened = undefined
  // A tab that can't be asked to close it (an older build's) delays the deleting, not signing out: it's done once that tab closes.
  if (last !== undefined)
    await new Promise<void>((resolve) => void deleteDB(`taxa-${last}`, { blocked: () => resolve() }).then(resolve))
  try {
    localStorage.removeItem(LAST_PERSON)
  } catch {
    // Nothing to forget.
  }
}
