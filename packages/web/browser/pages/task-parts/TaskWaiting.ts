import { expect, type Page } from "@playwright/test"
import { PageObject } from "../steps.ts"
import { datePickerTestIds } from "../../../src/dates/DatePickerTestIds.ts"
import { waitingPanelTestIds } from "../../../src/tasks/detail/WaitingPanelTestIds.ts"

/** On a task's page: what it's waiting on, and when to follow it up. */
export class TaskWaiting extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  /** What it says it's waiting on (`` for nothing said), and when it'll follow up: `Mon 12 Jan`. */
  async expect(on: string, followUp: string): Promise<void> {
    await expect(this.#page.getByTestId(waitingPanelTestIds.on)).toHaveValue(on)
    await expect(this.#page.getByTestId(waitingPanelTestIds.followUp)).toContainText(`Follow up${followUp}`)
  }

  async expectNotWaiting(): Promise<void> {
    await expect(this.#page.getByTestId(waitingPanelTestIds.panel)).toHaveCount(0)
  }

  /** The keyboard's in what it's waiting on, as it is once it's just been made to wait. */
  async expectAskedOnWhat(): Promise<void> {
    await expect(this.#page.getByTestId(waitingPanelTestIds.on)).toBeFocused()
  }

  /** Says what it's waiting on, ending with Enter, or `` to say nothing. */
  async sayOn(on: string): Promise<void> {
    const input = this.#page.getByTestId(waitingPanelTestIds.on)
    await input.fill(on)
    await input.press("Enter")
  }

  /** Picks when to follow up from the quick choices: `In 3 months`. */
  async followUp(choice: string): Promise<void> {
    await this.#page.getByTestId(waitingPanelTestIds.followUp).click()
    await this.#page.getByTestId(datePickerTestIds.shortcut).filter({ hasText: choice }).click()
  }

  async stop(): Promise<void> {
    await this.#page.getByTestId(waitingPanelTestIds.stop).click()
  }
}
