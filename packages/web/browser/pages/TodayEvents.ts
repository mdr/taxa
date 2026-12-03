import { expect, type Page } from "@playwright/test"
import { PageObject } from "./steps.ts"
import { todayEventsTestIds } from "../../src/events/TodayEventsTestIds.ts"
import { addEventTestIds } from "../../src/events/AddEventTestIds.ts"
import { AddEventDialog } from "./dialogs/AddEventDialog.ts"
import { EventPage } from "./EventPage.ts"

/** At the top of Today: the days ahead in brief, and what's happening today. */
export class TodayEvents extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  /** What's happening today, in order, each as `when | title | detail`, and whether it's firm or loose. */
  async expectHappening(events: string[]): Promise<void> {
    const shown = async (): Promise<string[]> =>
      Promise.all(
        (await this.#page.getByTestId(todayEventsTestIds.event).all()).map(async (event) => {
          const detail = event.getByTestId(todayEventsTestIds.detail)
          return [
            await event.getByTestId(todayEventsTestIds.when).innerText(),
            await event.getByTestId(todayEventsTestIds.title).innerText(),
            ...((await detail.count()) > 0 ? [await detail.innerText()] : []),
            (await event.getAttribute("data-firmness"))!.toLowerCase()
          ].join(" | ")
        })
      )
    await expect.poll(shown).toEqual(events)
  }

  async expectNothingHappening(): Promise<void> {
    await expect(this.#page.getByTestId(todayEventsTestIds.happening)).toHaveCount(0)
  }

  /** The days ahead in the strip, each as it reads: `Thu Botany talk 19:00 · Insurance due`. */
  async expectAhead(days: string[]): Promise<void> {
    await expect(this.#page.getByTestId(todayEventsTestIds.aheadDay)).toHaveText(days)
  }

  async expectNothingAhead(): Promise<void> {
    await expect(this.#page.getByTestId(todayEventsTestIds.ahead)).toHaveCount(0)
  }

  /** Follows the link to an event's page, from what's happening today or the days ahead, by what the link says. */
  async openEvent(text: string): Promise<EventPage> {
    await this.#page.getByTestId(todayEventsTestIds.link).filter({ hasText: text }).click()
    const event = new EventPage(this.#page)
    await event.expectShown()
    return event
  }

  /** Opens the dialog for a new event, from Today's header. */
  async addEvent(): Promise<AddEventDialog> {
    await this.#page.getByTestId(addEventTestIds.open).click()
    const dialog = new AddEventDialog(this.#page)
    await dialog.expectShown()
    return dialog
  }
}
