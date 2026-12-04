import { expect, type Locator, type Page } from "@playwright/test"
import { PageObject } from "../steps.ts"
import { listControlsTestIds } from "../../../src/tasks/list/view/ListControlsTestIds.ts"

/** The list's Filter and View buttons and their menus, the chips for what it's filtered by, and the tag bar. */
export class ListControls extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  #menu(name: string): Locator {
    return this.#page.getByRole("dialog", { name })
  }

  async #open(button: string, name: string): Promise<Locator> {
    const trigger = this.#page.getByTestId(button)
    await expect(trigger).toBeVisible()
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click()
    await expect(this.#menu(name)).toBeVisible()
    return this.#menu(name)
  }

  async #close(name: string): Promise<void> {
    await this.#page.keyboard.press("Escape")
    await expect(this.#menu(name)).toHaveCount(0)
  }

  /** Opens the Filter menu, and leaves it open. */
  async openFilter(): Promise<void> {
    await this.#open(listControlsTestIds.filter, "Filter")
  }

  /** Opens the View menu, and leaves it open. */
  async openView(): Promise<void> {
    await this.#open(listControlsTestIds.view, "View")
  }

  /** Closes whichever menu is open, with Escape. */
  async closeMenu(): Promise<void> {
    await this.#page.keyboard.press("Escape")
    await expect(this.#page.getByRole("dialog")).toHaveCount(0)
  }

  /** In the Filter menu, ticks a choice (`status`, `when`, `due`, `tag` or `more`: `Waiting`, `Someday`…), then closes it. */
  async filterBy(group: string, choice: string): Promise<void> {
    const menu = await this.#open(listControlsTestIds.filter, "Filter")
    await menu
      .locator(`[data-testid="${listControlsTestIds.filterOption}"][data-group="${group}"][data-value="${choice}"]`)
      .check()
    await this.#close("Filter")
  }

  /** In the View menu, chooses how to group the list: `None`, `Status`, `When`, `Tag`, or on Deadlines `Due date`. */
  async groupBy(choice: string): Promise<void> {
    await this.#choose("group", choice)
  }

  /** In the View menu, chooses what to sort the list by: `Title`, `Ref`, `Due date`, `Recently changed`. */
  async sortBy(choice: string): Promise<void> {
    await this.#choose("sort", choice)
  }

  async #choose(group: string, choice: string): Promise<void> {
    const menu = await this.#open(listControlsTestIds.view, "View")
    await menu
      .locator(`[data-testid="${listControlsTestIds.viewOption}"][data-group="${group}"][data-value="${choice}"]`)
      .check()
    await this.#close("View")
  }

  /** The Filter button says how many things it filters by: none, says nothing. */
  async expectFilterCount(count: number): Promise<void> {
    const button = this.#page.getByTestId(listControlsTestIds.filter)
    await (count === 0 ? expect(button).toHaveText("Filter") : expect(button).toHaveText(`Filter${count}`))
  }

  /** The chips for what the list is filtered by, in order: `Waiting`, `#Life Admin`. */
  async expectChips(labels: string[]): Promise<void> {
    const chips = this.#page.getByTestId(listControlsTestIds.chip)
    if (labels.length === 0) return expect(chips).toHaveCount(0)
    await expect(chips).toHaveText(labels)
  }

  /** Takes one filter off, with its chip's ✕. */
  async removeChip(label: string): Promise<void> {
    await this.#page
      .locator(`[data-testid="${listControlsTestIds.chip}"][data-value="${label}"]`)
      .getByTestId(listControlsTestIds.chipRemove)
      .click()
  }

  /** Takes every filter off, with the chips' Clear all. */
  async clearAll(): Promise<void> {
    await this.#page.getByTestId(listControlsTestIds.clearAll).click()
  }

  /** On a domain's list: the tags it offers, each as `Life Admin 19`, with how many tasks have it. */
  async expectTagBar(tags: string[]): Promise<void> {
    const bar = this.#page.getByTestId(listControlsTestIds.tagBar)
    if (tags.length === 0) return expect(bar).toHaveCount(0)
    await expect(bar.getByTestId(listControlsTestIds.tag)).toHaveText(tags)
  }

  /** Taps a tag in the tag bar to narrow the list to it, or again to stop. */
  async toggleTag(name: string): Promise<void> {
    await this.#page.locator(`[data-testid="${listControlsTestIds.tag}"][data-value="${name}"]`).click()
  }

  async expectTagPressed(name: string, pressed: boolean): Promise<void> {
    await expect(
      this.#page.locator(`[data-testid="${listControlsTestIds.tag}"][data-value="${name}"]`)
    ).toHaveAttribute("aria-pressed", String(pressed))
  }

  /** What the list says when the filter leaves nothing. */
  async expectFilteredOut(): Promise<void> {
    await expect(this.#page.getByTestId(listControlsTestIds.filteredOut)).toBeVisible()
  }

  /** The address's search: what a link to this view carries, as `status=waiting`; none, as "". */
  async expectAddressSearch(search: string): Promise<void> {
    await expect.poll(() => new URL(this.#page.url()).search).toBe(search === "" ? "" : `?${search}`)
  }

  async reload(): Promise<void> {
    await this.#page.reload()
  }
}
