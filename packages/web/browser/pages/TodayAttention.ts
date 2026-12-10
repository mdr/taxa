import { expect, type Locator, type Page } from "@playwright/test"
import { PageObject } from "./steps.ts"
import { DayPlanPage } from "./DayPlanPage.ts"
import { todayAttentionTestIds } from "../../src/days/TodayAttentionTestIds.ts"
import { datePickerTestIds } from "../../src/dates/DatePickerTestIds.ts"
import { optionListTestIds } from "../../src/ui/OptionListTestIds.ts"

/** Each box's test ids: the same parts, named for it; only Today's has answers for tasks back from hiding. */
type AttentionBoxTestIds = Record<Exclude<keyof typeof todayAttentionTestIds, "answers">, string> & {
  answers?: string
}

/** A box below Today of tasks it offers: what might want attention, or deadlines coming up. */
export class TodayAttention extends PageObject {
  readonly #page: Page
  readonly #ids: AttentionBoxTestIds

  constructor(page: Page, ids: AttentionBoxTestIds = todayAttentionTestIds) {
    super()
    this.#page = page
    this.#ids = ids
  }

  #item(title: string): Locator {
    return this.#page.getByTestId(this.#ids.item).filter({
      has: this.#page.getByTestId(this.#ids.title).getByText(title, { exact: true })
    })
  }

  /** Each task it offers, in order, as `title: reason`. */
  async expectOffered(items: string[]): Promise<void> {
    const offered = async (): Promise<string[]> =>
      this.#page.getByTestId(this.#ids.item).evaluateAll(
        (rows, ids) =>
          rows.map((row) => {
            const text = (id: string): string => row.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.innerText
            return `${text(ids.title)}: ${text(ids.reason)}`
          }),
        { title: this.#ids.title, reason: this.#ids.reason }
      )
    await expect.poll(offered).toEqual(items)
  }

  async expectNothingOffered(): Promise<void> {
    await expect(this.#page.getByTestId(this.#ids.box)).toHaveCount(0)
  }

  /** Plans one for today with its + Today. */
  async planForToday(title: string): Promise<void> {
    await this.#item(title).getByTestId(this.#ids.add).click()
  }

  /** Answers a task back from hiding from its ⋯: `Soon`, `Keep in Someday`, `Drop`. */
  async answer(title: string, choice: string): Promise<void> {
    await this.#item(title).getByTestId(this.#ids.answers!).click()
    await this.#page.getByTestId(optionListTestIds.option).filter({ hasText: choice }).click()
  }

  /** Hides a task back from hiding again, for as long as a quick choice says: `In a month`. */
  async hideAgain(title: string, choice: string): Promise<void> {
    await this.answer(title, "Hide again…")
    await this.#page.getByTestId(datePickerTestIds.shortcut).filter({ hasText: choice }).click()
  }

  /** Follows its link to the rest, which says this. */
  async openMore(text: string): Promise<void> {
    const link = this.#page.getByTestId(this.#ids.more)
    await expect(link).toHaveText(text)
    await link.click()
  }

  async reviewAll(count: number): Promise<DayPlanPage> {
    await this.openMore(`Review all ${count}`)
    const plan = new DayPlanPage(this.#page)
    await plan.expectShown()
    return plan
  }
}
