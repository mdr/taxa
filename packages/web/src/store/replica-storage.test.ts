import type { IDBPDatabase } from "idb"
import { describe, expect, it } from "vite-plus/test"
import type { LocalDb } from "../local/local-db.ts"
import { idbStorage, replaces } from "./replica-storage.ts"

/** A database that's lost the first time it's used, as WebKit loses one when it suspends the app. */
const lostOnce = (): { database: () => Promise<IDBPDatabase<LocalDb>>; opened: () => number } => {
  let opened = 0
  return {
    database: () => {
      opened++
      if (opened === 1) return Promise.reject(new DOMException("The connection was lost.", "UnknownError"))
      return Promise.resolve({ getAll: () => Promise.resolve([]) } as unknown as IDBPDatabase<LocalDb>)
    },
    opened: () => opened
  }
}

describe("the copy on the device", () => {
  it("is reopened, and asked once more, when the browser's lost it", async () => {
    const { database, opened } = lostOnce()
    let reopened = 0
    const storage = idbStorage(database, () => reopened++)
    expect(await storage.queued()).toEqual([])
    expect([opened(), reopened]).toEqual([2, 1])
  })

  it("passes on any other failure as it is", async () => {
    const storage = idbStorage(() => Promise.reject(new DOMException("Full.", "QuotaExceededError")))
    await expect(storage.queued()).rejects.toMatchObject({ name: "QuotaExceededError" })
  })

  it("keeps a record arriving late from another tab only if it's no older than what's kept", () => {
    const at = (version: number): { kind: string; id: string; value: unknown } => ({
      kind: "TASK",
      id: "t",
      value: { version }
    })
    expect(replaces(at(3), at(4))).toBe(false)
    expect([replaces(at(4), at(4)), replaces(at(5), at(4)), replaces(at(1), undefined)]).toEqual([true, true, true])
  })
})
