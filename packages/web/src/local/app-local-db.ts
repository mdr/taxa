import { deleteDB, type IDBPDatabase } from "idb"
import { expectPerson, taxaApi } from "../api/taxa-api.ts"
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

/** Whose database this page uses: decided once, as the page starts, so its changes never go into someone else's. */
let pagePerson: string | undefined

const remember = (id: string): void => {
  try {
    localStorage.setItem(LAST_PERSON, id)
  } catch {
    // Not remembered; it's asked again next time.
  }
}

/**
 * Whose database to open: whoever was last signed in here, at once, without
 * waiting on the network, checked with the server meanwhile; or, the first
 * time, whoever the server says.
 */
const personId = async (): Promise<string> => {
  if (pagePerson !== undefined) return pagePerson
  const last = lastPerson()
  if (last !== undefined) {
    pagePerson = last
    expectPerson(last)
    void checkPerson(last)
    return last
  }
  const me = await taxaApi.me().catch(() => undefined)
  if (me === undefined) throw new Error("no one is known to be signed in")
  remember(me.user.id)
  pagePerson = me.user.id
  expectPerson(me.user.id)
  await forgetLapsed(me.user.id)
  return me.user.id
}

/**
 * Whether the person last here is still who's signed in. If someone else
 * is, `last`'s session lapsed: their copy's cleared, theirs alone, and the
 * page starts again as the one signed in.
 */
const checkPerson = async (last: string): Promise<void> => {
  const me = await taxaApi.me().catch(() => undefined)
  if (me === undefined) return
  if (me.user.id === last) {
    await forgetLapsed(last)
    return
  }
  closeLocalDb()
  await leftBehind(last)
  remember(me.user.id)
  // Not kept (storage full, say): forgotten instead, so the page starts afresh as whoever's signed in.
  if (lastPerson() !== me.user.id) forgetLast()
  // Neither: reloading would find the same and reload again. This page stays, its changes refused as the last person's.
  if (lastPerson() === last) return
  location.reload()
}

const forgetLast = (): void => {
  try {
    localStorage.removeItem(LAST_PERSON)
  } catch {
    // Nothing to forget.
  }
}

/** Whose database this page uses, once it's opened. */
export const localDbOwner = (): string | undefined => pagePerson

/** People whose session lapsed here while someone else signed in, and when: their unsent changes are kept for them. */
const LEFT = "taxa.leftBehind"
/** How long a lapsed person's unsent changes wait for them to sign in here again. */
const KEPT_FOR_DAYS = 30

const leftList = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(LEFT) ?? "{}") as Record<string, number>
  } catch {
    return {}
  }
}

const saveLeft = (left: Record<string, number>): void => {
  try {
    localStorage.setItem(LEFT, JSON.stringify(left))
  } catch {
    // Not remembered: their copy's kept till they're back, or the browser clears it.
  }
}

/**
 * Someone else signs in after `id`'s session lapsed: `id`'s copy of what
 * they could see is cleared at once; their unsent changes are kept, unseen,
 * for their next sign-in here (docs/offline.md, "A different person").
 */
const leftBehind = async (id: string): Promise<void> => {
  try {
    const database = await openLocalDb(id)
    const tx = database.transaction(["records", "meta"], "readwrite")
    await Promise.all([tx.objectStore("records").clear(), tx.objectStore("meta").clear(), tx.done])
    database.close()
    saveLeft({ ...leftList(), [id]: Date.now() })
  } catch {
    // Left as it was: it's theirs alone, and cleared next time.
  }
}

/** Deletes the copies of those who haven't been back for 30 days; `back`, signing in now, is back. */
const forgetLapsed = async (back: string): Promise<void> => {
  const left = leftList()
  const kept: Record<string, number> = {}
  for (const [id, at] of Object.entries(left)) {
    if (id === back) continue
    if (Date.now() - at < KEPT_FOR_DAYS * 86_400_000) kept[id] = at
    else await deleteDB(`taxa-${id}`).catch(() => undefined)
  }
  saveLeft(kept)
}

let opened: Promise<IDBPDatabase<LocalDb>> | undefined

/** The signed-in person's database on this device, opened once; it fails where it can't be opened (some private windows). */
export const appLocalDb = (): Promise<IDBPDatabase<LocalDb>> =>
  (opened ??= personId().then((id) => openLocalDb(id, makeWay)))

/** Closes the database, so the next use opens it afresh: when the page is hidden or frozen, or WebKit's lost the connection. */
export const closeLocalDb = (): void => {
  void opened?.then((database) => database.close()).catch(() => undefined)
  opened = undefined
}

/**
 * Another tab's signing out, deleting the copy, or a newer build's upgrading
 * it: this one closes it, so neither waits, and starts again, signed out or
 * on the newer build. What's being written is kept as drafts already.
 */
const makeWay = (): void => {
  closeLocalDb()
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
  forgetLast()
}
