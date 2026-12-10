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

  /** Where an event happening today is, linked out to this. */
  async expectPlaceLink(title: string, href: string): Promise<void> {
    const event = this.#page
      .getByTestId(todayEventsTestIds.event)
      .filter({ has: this.#page.getByTestId(todayEventsTestIds.title).getByText(title, { exact: true }) })
    await expect(event.getByTestId(todayEventsTestIds.place)).toHaveAttribute("href", href)
  }

  /** What's happening today, in order, each as `when | title | detail`, and whether it's firm or loose. */
  async expectHappening(events: string[]): Promise<void> {
    const shown = async (): Promise<string[]> =>
      this.#page.getByTestId(todayEventsTestIds.event).evaluateAll(
        (events, ids) =>
          events.map((event) => {
            const text = (id: string): string[] => {
              const found = event.querySelector<HTMLElement>(`[data-testid="${id}"]`)
              return found ? [found.innerText] : []
            }
            return [
              ...text(ids.when),
              ...text(ids.title),
              ...text(ids.detail),
              (event.getAttribute("data-firmness") ?? "").toLowerCase()
            ].join(" | ")
          }),
        todayEventsTestIds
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
