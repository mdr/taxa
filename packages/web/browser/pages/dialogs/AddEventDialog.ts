import { expect, type Locator, type Page } from "@playwright/test"
import { PageObject } from "../steps.ts"
import { expectAccessible } from "../accessibility.ts"
import { whenFieldsTestIds } from "../../../src/events/form/WhenFieldsTestIds.ts"
import { addEventTestIds } from "../../../src/events/AddEventTestIds.ts"

/** What a new event is, as the dialog is filled in; any left out stays as it opens. */
export interface NewEvent {
  title: string
  /** `YYYY-MM-DD`: its day, or its first. */
  date?: string
  /** `19:00`, or `19:00-20:30`; or whole days, through `until` if more than one. */
  at?: string
  until?: string
  mightHappen?: boolean
  domain?: string
  place?: string
  notes?: string
}

/** Writing a new event, open. */
export class AddEventDialog extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  #id(id: string): Locator {
    return this.#page.getByTestId(id)
  }

  async expectShown(): Promise<void> {
    await expect(this.#id(addEventTestIds.dialog)).toBeVisible()
  }

  /** Fills it in, without adding it. */
  async fill(event: NewEvent): Promise<void> {
    await this.#id(addEventTestIds.title).fill(event.title)
    await this.#id(whenFieldsTestIds.kind)
      .filter({ hasText: event.at === undefined ? "Whole days" : "At a time" })
      .click()
    if (event.date !== undefined) await this.#id(whenFieldsTestIds.date).fill(event.date)
    if (event.at !== undefined) {
      const [start, end] = event.at.split("-")
      await this.#id(whenFieldsTestIds.start).fill(start!)
      if (end !== undefined) await this.#id(whenFieldsTestIds.end).fill(end)
    }
    if (event.until !== undefined) await this.#id(whenFieldsTestIds.until).fill(event.until)
    if (event.mightHappen) await this.#id(addEventTestIds.firmness).filter({ hasText: "Might happen" }).click()
    if (event.domain !== undefined) await this.#id(addEventTestIds.domain).filter({ hasText: event.domain }).click()
    if (event.place !== undefined) await this.#id(addEventTestIds.place).fill(event.place)
    if (event.notes !== undefined) await this.#id(addEventTestIds.notes).fill(event.notes)
  }

  /** Fills it in and adds it. */
  async add(event: NewEvent): Promise<void> {
    await this.fill(event)
    await this.#id(addEventTestIds.add).click()
    await expect(this.#id(addEventTestIds.dialog)).toHaveCount(0)
  }

  /** It can't be added as it is, saying why. */
  async expectRefused(problem: string): Promise<void> {
    await expect(this.#id(addEventTestIds.problem)).toHaveText(problem)
    await expect(this.#id(addEventTestIds.add)).toBeDisabled()
  }

  async cancel(): Promise<void> {
    await this.#id(addEventTestIds.cancel).click()
    await expect(this.#id(addEventTestIds.dialog)).toHaveCount(0)
  }

  async expectAccessible(): Promise<void> {
    await expectAccessible(this.#page, "add event dialog")
  }
}
