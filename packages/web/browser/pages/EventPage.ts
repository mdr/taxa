import { expect, type Locator, type Page } from "@playwright/test"
import { PageObject } from "./steps.ts"
import { expectAccessible } from "./accessibility.ts"
import { eventMenuTestIds } from "../../src/events/page/EventMenuTestIds.ts"
import { eventPageTestIds } from "../../src/events/page/EventPageTestIds.ts"
import { eventPropertiesTestIds } from "../../src/events/page/EventPropertiesTestIds.ts"
import { eventTimelineTestIds } from "../../src/events/page/EventTimelineTestIds.ts"
import { EVENT_CONFLICT_NOTICE } from "../../src/events/page/event-page-service.ts"
import { placePropertyTestIds } from "../../src/events/page/PlacePropertyTestIds.ts"
import { propertyFormTestIds } from "../../src/events/page/PropertyFormTestIds.ts"
import { whenPropertyTestIds } from "../../src/events/page/WhenPropertyTestIds.ts"
import { whenFieldsTestIds } from "../../src/events/form/WhenFieldsTestIds.ts"
import { notesEditorTestIds } from "../../src/notes/NotesEditorTestIds.ts"
import { titleFieldTestIds } from "../../src/tasks/detail/TitleFieldTestIds.ts"
import { optionListTestIds } from "../../src/ui/OptionListTestIds.ts"

/** When to move an event to: `at` a time (`19:00`, or `19:00-20:30`), or whole days, through `until` if more than one. */
export interface MovedWhen {
  /** `YYYY-MM-DD`: its day, or its first; as it is if left out. */
  date?: string
  at?: string
  until?: string
}

/** Everything about one event, editable. */
export class EventPage extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  #id(id: string): Locator {
    return this.#page.getByTestId(id)
  }

  async expectShown(): Promise<void> {
    await expect(this.#id(eventPageTestIds.page)).toBeVisible()
  }

  /** There's no such event, or none this person can see. */
  async expectNotFound(): Promise<void> {
    await expect(this.#id(eventPageTestIds.error)).toContainText("There's no event")
  }

  async rename(title: string): Promise<void> {
    const input = this.#id(titleFieldTestIds.title)
    await input.fill(title)
    await input.press("Enter")
  }

  async expectTitle(title: string): Promise<void> {
    await expect(this.#id(titleFieldTestIds.title)).toHaveValue(title)
  }

  /** When it is, as the page says it: `Thu 8 Jan, 19:00–20:30`. */
  async expectWhen(text: string): Promise<void> {
    await expect(this.#id(whenPropertyTestIds.when)).toHaveText(text)
  }

  /** Opens when it is and fills it in, without saving. */
  async fillWhen(when: MovedWhen): Promise<void> {
    const kind = this.#id(whenFieldsTestIds.kind)
    const chip = this.#id(whenPropertyTestIds.when)
    // Either the page has loaded closed, or it is open: wait for one before deciding.
    await expect(kind.or(chip).first()).toBeVisible()
    if ((await kind.count()) === 0) await chip.click()
    await this.#id(whenFieldsTestIds.kind)
      .filter({ hasText: when.at === undefined ? "Whole days" : "At a time" })
      .click()
    if (when.date !== undefined) await this.#id(whenFieldsTestIds.date).fill(when.date)
    if (when.at !== undefined) {
      const [start, end] = when.at.split("-")
      await this.#id(whenFieldsTestIds.start).fill(start!)
      await this.#id(whenFieldsTestIds.end).fill(end ?? "")
    }
    if (when.until !== undefined) await this.#id(whenFieldsTestIds.until).fill(when.until)
  }

  /** Moves it: to another day or time, or to whole days. */
  async move(when: MovedWhen): Promise<void> {
    await this.fillWhen(when)
    await this.#id(propertyFormTestIds.save).click()
    await expect(this.#id(propertyFormTestIds.save)).toHaveCount(0)
  }

  /** When it is can't be saved as it's filled in, saying why. */
  async expectWhenRefused(problem: string): Promise<void> {
    await expect(this.#id(propertyFormTestIds.problem)).toHaveText(problem)
    await expect(this.#id(propertyFormTestIds.save)).toBeDisabled()
  }

  /** Whether it's `Firm` or `Might happen`. */
  async expectFirmness(text: string): Promise<void> {
    await expect(this.#id(eventPropertiesTestIds.firmness)).toHaveText(text)
  }

  /** Presses the button that makes it the other: `Make firm`, or `Might happen`. */
  async toggleFirmness(button: string): Promise<void> {
    const toggle = this.#id(eventPropertiesTestIds.toggleFirmness)
    await expect(toggle).toHaveText(button)
    await toggle.click()
  }

  async setPlace(place: string): Promise<void> {
    await this.#id(placePropertyTestIds.place).click()
    await this.#id(placePropertyTestIds.typed).fill(place)
    await this.#id(placePropertyTestIds.typed).press("Enter")
    await expect(this.#id(placePropertyTestIds.typed)).toHaveCount(0)
  }

  async clearPlace(): Promise<void> {
    await this.#id(placePropertyTestIds.place).click()
    await this.#id(propertyFormTestIds.clear).click()
  }

  /** Where it is, as its chip says; `Where` if nowhere's set. */
  async expectPlace(place: string): Promise<void> {
    await expect(this.#id(placePropertyTestIds.place)).toHaveText(place)
  }

  /** The link out beside the place, as its text and where it goes, opening in a new tab; or none. */
  async expectPlaceLink(link: { text: string; href: string } | undefined): Promise<void> {
    const out = this.#id(placePropertyTestIds.link)
    if (link === undefined) {
      await expect(out).toHaveCount(0)
      return
    }
    await expect(out).toHaveText(link.text)
    await expect(out).toHaveAttribute("href", link.href)
    await expect(out).toHaveAttribute("target", "_blank")
  }

  /** Moves it to another domain, by name. */
  async moveToDomain(name: string): Promise<void> {
    await this.#id(eventPropertiesTestIds.domain).click()
    await this.#id(optionListTestIds.option).filter({ hasText: name }).click()
  }

  async expectDomain(name: string): Promise<void> {
    await expect(this.#id(eventPropertiesTestIds.domain)).toHaveAccessibleName(name)
  }

  /** With only one domain, there's none to choose. */
  async expectNoDomainChoice(): Promise<void> {
    await expect(this.#id(eventPropertiesTestIds.domain)).toHaveCount(0)
  }

  /** Where it came from, as whoever added it said. */
  async expectSource(source: string): Promise<void> {
    await expect(this.#id(eventPropertiesTestIds.source)).toHaveText(source)
  }

  async expectAddedBy(who: string): Promise<void> {
    await expect(this.#id(eventPropertiesTestIds.addedBy)).toHaveText(who)
  }

  /** Types into the formatted notes, as someone would, Markdown shortcuts and all, then leaves them. */
  async typeNotes(text: string): Promise<void> {
    await this.#id(notesEditorTestIds.editor).click()
    await this.#page.keyboard.type(text)
    await this.#page.keyboard.press("Escape")
  }

  /** The notes have a heading, formatted as one. */
  async expectNotesHeading(text: string): Promise<void> {
    await expect(this.#id(notesEditorTestIds.editor).getByRole("heading", { name: text })).toBeVisible()
  }

  /** Every change in the timeline, oldest first, without times. */
  async expectTimeline(entries: string[]): Promise<void> {
    await expect(this.#id(eventTimelineTestIds.text)).toHaveText(entries)
  }

  /** The changes the timeline offers to undo, by what each says. */
  async expectUndoable(entries: string[]): Promise<void> {
    await expect(
      this.#id(eventTimelineTestIds.entry)
        .filter({ has: this.#id(eventTimelineTestIds.undo) })
        .getByTestId(eventTimelineTestIds.text)
    ).toHaveText(entries)
  }

  /** Undoes a change from the timeline, by what it says. */
  async undoFromTimeline(entry: string): Promise<void> {
    await this.#id(eventTimelineTestIds.entry).filter({ hasText: entry }).getByTestId(eventTimelineTestIds.undo).click()
  }

  /** Why the last change didn't happen. */
  async expectProblem(problem: string): Promise<void> {
    await expect(this.#id(eventPageTestIds.problem)).toHaveText(problem)
  }

  async expectNoProblem(): Promise<void> {
    await expect(this.#id(eventPageTestIds.problem)).toHaveCount(0)
  }

  async expectConflictNotice(): Promise<void> {
    await this.expectProblem(EVENT_CONFLICT_NOTICE)
  }

  async delete(): Promise<void> {
    await this.#id(eventMenuTestIds.open).click()
    await this.#page.locator(`[data-testid="${optionListTestIds.option}"][data-value="DELETE"]`).click()
    await this.expectDeleted()
  }

  async expectDeleted(): Promise<void> {
    await expect(this.#id(eventPageTestIds.deleted)).toBeVisible()
  }

  async restore(): Promise<void> {
    await this.#id(eventPageTestIds.restore).click()
    await expect(this.#id(eventPageTestIds.deleted)).toHaveCount(0)
  }

  /** Back to Today, by the link at the top. */
  async backToToday(): Promise<void> {
    await this.#page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Today" }).click()
  }

  async expectAccessible(): Promise<void> {
    await expectAccessible(this.#page, "event page")
  }

  /** Checks the page with each of its popovers open: when, where, and the menu. */
  async expectAccessibleWithPopovers(): Promise<void> {
    const popovers = [
      [whenPropertyTestIds.when, "when"],
      [placePropertyTestIds.place, "where"],
      [eventMenuTestIds.open, "the menu"]
    ]
    for (const [testId, name] of popovers) {
      await this.#id(testId!).click()
      await expect(this.#page.getByRole("dialog")).toBeVisible()
      await expectAccessible(this.#page, `event page with ${name} open`)
      await this.#page.keyboard.press("Escape")
      await expect(this.#page.getByRole("dialog")).toHaveCount(0)
    }
  }
}
