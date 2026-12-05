import { expect, type Page } from "@playwright/test"
import { PageObject } from "../steps.ts"
import { AppProblemPage } from "../AppProblemPage.ts"
import { syncNoticesTestIds } from "../../../src/app/SyncNoticesTestIds.ts"

/** The built app, served with its service worker from the test's server. */
export class BuiltAppPage extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  /** Opens the app, and loads it again once its service worker is ready: a page is looked after from its next load. */
  async openLookedAfter(url: string): Promise<void> {
    await this.#page.goto(url)
    await this.#page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await this.#page.reload()
    await expect
      .poll(() => this.#page.evaluate(() => Boolean(navigator.serviceWorker.controller)), "looked after by the worker")
      .toBe(true)
  }

  async expectTaskShown(title: string): Promise<void> {
    await expect(this.#page.getByText(title).first()).toBeVisible()
  }

  /** Waits until the device has kept a copy to open from: the records, how far the feed's read, and the domains. */
  async expectCopyKept(): Promise<void> {
    await expect
      .poll(
        () =>
          this.#page.evaluate(async () => {
            const [found] = (await indexedDB.databases()).filter(({ name }) => name?.startsWith("taxa-"))
            if (!found?.name) return []
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
              const opening = indexedDB.open(found.name ?? "")
              opening.onsuccess = () => resolve(opening.result)
              opening.onerror = () => reject(new Error("couldn't open the database"))
            })
            const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
              const reading = db.transaction("meta").objectStore("meta").getAllKeys()
              reading.onsuccess = () => resolve(reading.result)
              reading.onerror = () => reject(new Error("couldn't read the database"))
            })
            db.close()
            return keys.map(String).sort()
          }),
        "a copy kept on the device"
      )
      .toEqual(expect.arrayContaining(["answer:domains", "cursor", "feedId"]))
  }

  /** Says it's offline, showing what was last kept. */
  async expectOffline(): Promise<void> {
    await expect(this.#page.getByTestId(syncNoticesTestIds.offline)).toBeVisible()
  }

  async reload(): Promise<AppProblemPage> {
    await this.#page.reload()
    return new AppProblemPage(this.#page)
  }
}
