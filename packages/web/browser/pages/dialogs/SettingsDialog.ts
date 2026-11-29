import { expect, type Page } from "@playwright/test"
import { PageObject } from "../steps.ts"
import { expectAccessible } from "../accessibility.ts"
import { settingsDialogTestIds } from "../../../src/settings/SettingsDialogTestIds.ts"

/** The page's background colour in each theme, as the browser gives it. */
const BACKGROUND = { light: "rgb(251, 250, 248)", dark: "rgb(25, 25, 23)" }

/** Settings: how Taxa looks, its keys, and the account. */
export class SettingsDialog extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  async expectOpen(): Promise<void> {
    await expect(this.#page.getByTestId(settingsDialogTestIds.dialog)).toBeVisible()
  }

  async expectClosed(): Promise<void> {
    await expect(this.#page.getByTestId(settingsDialogTestIds.dialog)).toHaveCount(0)
  }

  /** Chooses `System`, `Light` or `Dark`. */
  async chooseTheme(label: string): Promise<void> {
    // The radio is hidden behind its label, which is what's clicked.
    await this.#page
      .locator("label")
      .filter({ has: this.#page.getByRole("radio", { name: label }) })
      .click()
  }

  async expectThemeChosen(label: string): Promise<void> {
    await expect(this.#page.getByRole("radio", { name: label })).toBeChecked()
  }

  /** The page as drawn: light or dark, whichever chose it. */
  async expectLooks(look: "light" | "dark"): Promise<void> {
    await expect
      .poll(() => this.#page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(BACKGROUND[look])
  }

  /** The system, or the browser, as set light or dark. */
  async systemIs(look: "light" | "dark"): Promise<void> {
    await this.#page.emulateMedia({ colorScheme: look })
  }

  /** Loads the page afresh, as on coming back to Taxa another time. */
  async reload(): Promise<void> {
    await this.#page.reload()
  }

  async expectSingleKeys(on: boolean): Promise<void> {
    await expect(this.#page.getByTestId(settingsDialogTestIds.singleKeys)).toBeChecked({ checked: on })
  }

  async setSingleKeys(on: boolean): Promise<void> {
    await this.#page.getByTestId(settingsDialogTestIds.singleKeys).setChecked(on)
  }

  async close(): Promise<void> {
    await this.#page.getByTestId(settingsDialogTestIds.close).click()
  }

  async expectAccessible(): Promise<void> {
    await expectAccessible(this.#page, "settings")
  }
}
