import { expect, type Locator, type Page } from "@playwright/test"
import { dayActionsTestIds } from "../../src/tasks/history/DayActionsTestIds.ts"
import { historyOverviewTestIds } from "../../src/tasks/history/HistoryOverviewTestIds.ts"
import { taskHistoryPageTestIds } from "../../src/tasks/history/TaskHistoryPageTestIds.ts"
import { weekListTestIds } from "../../src/tasks/history/WeekListTestIds.ts"
import { expectAccessible } from "./accessibility.ts"
import { Keyboard } from "./Keyboard.ts"
import { PageObject } from "./steps.ts"
import { TaskDetailPage } from "./TaskDetailPage.ts"

/** All of a repeating task's history. */
export class TaskHistoryPage extends PageObject {
  readonly #page: Page
  readonly keyboard: Keyboard

  constructor(page: Page) {
    super()
    this.#page = page
    this.keyboard = new Keyboard(page)
  }

  get #chart(): Locator {
    return this.#page.getByRole("region", { name: "Every time it came round" })
  }

  /** A figure at the top, by its label: `Current streak`, `2 days`. */
  async expectFigure(label: string, value: string, detail?: string): Promise<void> {
    const figure = this.#page
      .getByTestId(historyOverviewTestIds.figures)
      .locator("div", { has: this.#page.getByText(label, { exact: true }) })
    await expect(figure.locator("dd").first()).toHaveText(value)
    if (detail !== undefined) await expect(figure.locator("dd").nth(1)).toHaveText(detail)
  }

  /** What each day or time drawn came to, oldest first: `Mon 5 Jan: done`. */
  async expectDays(marks: string[]): Promise<void> {
    await expect
      .poll(() =>
        this.#chart
          .locator("button[aria-label], [role=img][aria-label]")
          .evaluateAll((shown) => shown.map((mark) => mark.getAttribute("aria-label")))
      )
      .toEqual(marks)
  }

  /** Chooses a day or time drawn, by what it says: `Mon 5 Jan: done`. */
  async choose(mark: string): Promise<void> {
    await this.#chart.getByRole("button", { name: mark, exact: true }).click()
  }

  async expectChosen(day: string, detail: string): Promise<void> {
    const chosen = this.#page.getByTestId(historyOverviewTestIds.chosen)
    await expect(chosen.getByRole("heading")).toHaveText(day)
    await expect(chosen).toContainText(detail)
  }

  /** Marks the day chosen done: one gone by, recorded or corrected, or today's. */
  async markDone(): Promise<void> {
    await this.#page.getByTestId(dayActionsTestIds.done).click()
  }

  async markSkipped(): Promise<void> {
    await this.#page.getByTestId(dayActionsTestIds.skip).click()
  }

  /** Some times a week, its weeks, the latest first: `Week of Mon 5 Jan 3 of 3 Met`. */
  async expectWeeks(weeks: string[]): Promise<void> {
    await expect
      .poll(() =>
        this.#page
          .getByTestId(weekListTestIds.week)
          .evaluateAll((rows) => rows.map((row) => [...row.children].map((part) => part.textContent).join(" ")))
      )
      .toEqual(weeks)
  }

  async backToTask(): Promise<TaskDetailPage> {
    await this.#page.getByTestId(taskHistoryPageTestIds.task).click()
    return new TaskDetailPage(this.#page)
  }

  async expectAccessible(): Promise<void> {
    await expectAccessible(this.#page, "task history")
  }
}
