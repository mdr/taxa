import { expect, type Page } from "@playwright/test"
import { syncNoticesTestIds } from "../../../src/app/SyncNoticesTestIds.ts"

/** What the page says about sending what's made on it. */
export class SyncNotices {
  readonly #page: Page

  constructor(page: Page) {
    this.#page = page
  }

  /** Says it's offline, and changes are kept: with how many are waiting, if any. */
  async expectOffline(waiting?: string): Promise<void> {
    const notice = this.#page.getByTestId(syncNoticesTestIds.offline)
    await expect(notice).toContainText("changes you make are kept on this device")
    if (waiting === undefined) await expect(notice).not.toContainText("to send")
    else await expect(notice).toContainText(waiting)
  }

  async expectOnline(): Promise<void> {
    await expect(this.#page.getByTestId(syncNoticesTestIds.offline)).toHaveCount(0)
  }

  /** A passing word, such as "2 changes sent". */
  async expectSays(text: string): Promise<void> {
    await expect(this.#page.getByTestId(syncNoticesTestIds.passing)).toHaveText(text)
  }

  /** What "Couldn't be sent" lists, as `what: why`. */
  async expectParked(entries: string[]): Promise<void> {
    const items = this.#page.getByTestId(syncNoticesTestIds.parkedItem)
    await expect(items).toHaveCount(entries.length)
    for (const [index, entry] of entries.entries()) {
      const item = items.nth(index)
      const [what, why] = entry.split(": ")
      await expect(item.getByTestId(syncNoticesTestIds.parkedWhat)).toHaveText(what!)
      if (why !== undefined) await expect(item.getByTestId(syncNoticesTestIds.parkedWhy)).toContainText(why)
    }
  }

  async discard(index = 0): Promise<void> {
    await this.#page.getByTestId(syncNoticesTestIds.discard).nth(index).click()
  }
}
