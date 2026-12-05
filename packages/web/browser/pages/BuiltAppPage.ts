import { expect, type Page } from "@playwright/test"
import { PageObject } from "./steps.ts"
import { AppProblemPage } from "./AppProblemPage.ts"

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

  async reload(): Promise<AppProblemPage> {
    await this.#page.reload()
    return new AppProblemPage(this.#page)
  }
}
