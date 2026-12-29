import { expect, type Locator, type Page } from "@playwright/test"
import { PageObject } from "./steps.ts"
import { expectAccessible } from "./accessibility.ts"
import { Keyboard } from "./Keyboard.ts"
import { Sidebar } from "./Sidebar.ts"
import { TaskDetailPage } from "./TaskDetailPage.ts"
import { TaskRowMenu } from "./TaskRowMenu.ts"
import { DayPlanPage } from "./DayPlanPage.ts"
import { TodayAttention } from "./TodayAttention.ts"
import { TodayEvents } from "./TodayEvents.ts"
import { FollowOnDialog } from "./dialogs/FollowOnDialog.ts"
import { quickCaptureTestIds } from "../../src/tasks/list/QuickCaptureTestIds.ts"
import { taskListPageTestIds } from "../../src/tasks/list/TaskListPageTestIds.ts"
import { deadlinesComingUpTestIds } from "../../src/deadlines/DeadlinesComingUpTestIds.ts"
import { groupedTasksTestIds } from "../../src/tasks/list/view/GroupedTasksTestIds.ts"
import { ListControls } from "./task-parts/ListControls.ts"
import { taskRowTestIds } from "../../src/tasks/list/row/TaskRowTestIds.ts"
import { UndoNotice } from "./UndoNotice.ts"
import { BulkSelection } from "./BulkSelection.ts"
import { undoToastTestIds } from "../../src/tasks/list/UndoToastTestIds.ts"
import { optionListTestIds } from "../../src/ui/OptionListTestIds.ts"
import { tagChipTestIds } from "../../src/tags/TagChipTestIds.ts"
import { tagRenameTestIds } from "../../src/tags/TagRenameTestIds.ts"
import { tagSuggestionListTestIds } from "../../src/tags/TagSuggestionListTestIds.ts"

/** The Inbox, or a domain's tasks. */
export class TaskListPage extends PageObject {
  readonly #page: Page
  readonly sidebar: Sidebar
  readonly keyboard: Keyboard
  readonly undoNotice: UndoNotice
  /** Choosing tasks to change together. */
  readonly bulk: BulkSelection
  /** The Filter and View buttons, the chips and the tag bar. */
  readonly controls: ListControls
  /** On Today: what might want planning for it. */
  readonly attention: TodayAttention
  /** On Today: deadlines overdue or due within the week. */
  readonly deadlines: TodayAttention
  /** On Today: the days ahead, and what's happening today. */
  readonly events: TodayEvents

  constructor(page: Page) {
    super()
    this.#page = page
    this.sidebar = new Sidebar(page)
    this.attention = new TodayAttention(page)
    this.deadlines = new TodayAttention(page, deadlinesComingUpTestIds)
    this.events = new TodayEvents(page)
    this.keyboard = new Keyboard(page)
    this.undoNotice = new UndoNotice(page)
    this.bulk = new BulkSelection(page)
    this.controls = new ListControls(page)
  }

  #row(title: string): Locator {
    return this.#page
      .getByTestId(taskRowTestIds.row)
      .filter({ has: this.#page.getByTestId(taskRowTestIds.title).getByText(title, { exact: true }) })
  }

  /** Each row in a list as `ref title`, with ✓ before the ticked ones. */
  async #expectRows(list: Locator, tasks: string[]): Promise<void> {
    const rows = list.getByTestId(taskRowTestIds.row)
    await expect(rows).toHaveCount(tasks.length)
    await expect
      .poll(() =>
        rows.evaluateAll(
          (elements, ids) =>
            elements.map((row) => {
              const text = (id: string): string => row.querySelector(`[data-testid="${id}"]`)?.textContent ?? ""
              const ticked = row.querySelector<HTMLInputElement>(`[data-testid="${ids.done}"]`)?.checked
              return `${ticked ? "✓ " : ""}${text(ids.ref)} ${text(ids.title)}`
            }),
          taskRowTestIds
        )
      )
      .toEqual(tasks)
  }

  /** The keyboard is on this task's row. */
  async expectHighlighted(title: string): Promise<void> {
    await expect(this.#row(title)).toHaveAttribute("data-highlighted", "true")
    await expect(this.#row(title).getByTestId(taskRowTestIds.title)).toBeFocused()
  }

  async expectHeading(heading: string): Promise<void> {
    await expect(this.#page.getByTestId(taskListPageTestIds.heading)).toHaveText(heading)
  }

  /** The list has come: its tasks, or word that there are none, or why not. */
  async expectLoaded(): Promise<void> {
    await expect(
      this.#page
        .getByTestId(taskListPageTestIds.tasks)
        .or(this.#page.getByTestId(taskListPageTestIds.empty))
        .or(this.#page.getByTestId(taskListPageTestIds.error))
    ).toBeVisible()
  }

  async capture(title: string): Promise<void> {
    const input = this.#page.getByTestId(quickCaptureTestIds.title)
    await input.fill(title)
    await input.press("Enter")
    await expect(input).toHaveValue("")
  }

  /** With more than one domain, chooses which a task goes in before adding it, by prefix. */
  async captureInto(title: string, prefix: string): Promise<void> {
    await this.#page.getByTestId(quickCaptureTestIds.filing).click()
    await this.#page.locator(`[data-testid="${optionListTestIds.option}"][data-value="${prefix}"]`).click()
    await this.capture(title)
  }

  /** The tasks listed, in order, as `ref title`, with ✓ before any ticked off. */
  async expectTasks(tasks: string[]): Promise<void> {
    if (tasks.length === 0) {
      await expect(this.#page.getByTestId(taskListPageTestIds.empty)).toBeVisible()
      await expect(this.#page.getByTestId(taskListPageTestIds.tasks)).toHaveCount(0)
      return
    }
    await this.#expectRows(this.#page.getByTestId(taskListPageTestIds.tasks), tasks)
  }

  async expectTaskCount(count: number): Promise<void> {
    await expect(this.#page.getByTestId(taskListPageTestIds.tasks).getByTestId(taskRowTestIds.row)).toHaveCount(count)
  }

  /** A list shown in groups, as Deadlines is: each group's name, with its tasks as `ref title`. */
  async expectGroups(groups: [string, string[]][]): Promise<void> {
    const shown = this.#page.getByTestId(groupedTasksTestIds.group)
    await expect
      .poll(() => shown.evaluateAll((elements) => elements.map((group) => group.dataset["group"])))
      .toEqual(groups.map(([name]) => name))
    for (const [name, tasks] of groups)
      await this.#expectRows(
        this.#page.locator(`[data-testid="${groupedTasksTestIds.group}"][data-group="${name}"]`),
        tasks
      )
  }

  /**
   * What the row says beside and under its title, as it reads: priority, checklist, when and due, tags, then the
   * waiting reason, with a space between. The ref and the tags the phone folds away are counted once, as shown.
   */
  async expectHighlights(title: string, highlights: string): Promise<void> {
    const row = this.#row(title)
    await expect
      .poll(() =>
        row.evaluate((element, ids) => {
          const shown = (id: string): Element | undefined =>
            [...element.querySelectorAll(`[data-testid="${id}"]`)].find((found) => found.checkVisibility())
          const text = (id: string): string => shown(id)?.textContent.trim() ?? ""
          const tags = [...((shown(ids.tags) ?? shown(ids.tagsInline))?.querySelectorAll("a") ?? [])]
          return [
            text(ids.priority),
            text(ids.checklist),
            [...(shown(ids.when)?.children ?? [])]
              .map((part) => part.textContent.trim())
              .filter(Boolean)
              .join(" "),
            tags.map((tag) => tag.textContent).join(" "),
            text(ids.note)
          ]
            .filter(Boolean)
            .join(" ")
        }, taskRowTestIds)
      )
      .toBe(highlights)
  }

  /** What the circle says of its task's status, in words, for assistive technology: nothing for open. */
  async expectStatus(title: string, status: string): Promise<void> {
    await expect(this.#row(title).getByTestId(taskRowTestIds.status)).toHaveText(status)
  }

  /** The row repeats, its icon naming the rule. */
  async expectRepeats(title: string, rule: string): Promise<void> {
    await expect(this.#row(title).getByTestId(taskRowTestIds.repeat)).toHaveAccessibleName(`Repeats: ${rule}`)
  }

  /** On a desktop, the ref, the checklist and the when are level with the title's first line, and the title takes no more than two. */
  async expectBesideTitle(title: string): Promise<void> {
    const row = this.#row(title)
    const top = async (id: string): Promise<number> => (await row.getByTestId(id).first().boundingBox())?.y ?? NaN
    await expect(row.getByTestId(taskRowTestIds.title).first()).toBeVisible()
    for (const id of [taskRowTestIds.ref, taskRowTestIds.checklist]) {
      await expect(row.getByTestId(id).first()).toBeVisible()
      await expect
        .poll(async () => Math.abs((await top(id)) - (await top(taskRowTestIds.title))), {
          message: `${id} level with the title`
        })
        .toBeLessThan(8)
    }
    await expect
      .poll(
        () =>
          row.getByTestId(taskRowTestIds.title).evaluate((element) => {
            const range = document.createRange()
            range.selectNodeContents(element)
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
          }),
        { message: "lines of title" }
      )
      .toBeLessThanOrEqual(2)
  }

  /** On a desktop, each kind of thing sits in its own column: these rows' refs, checklists and whens line up. */
  async expectColumns(titles: string[]): Promise<void> {
    for (const id of [taskRowTestIds.ref, taskRowTestIds.title, taskRowTestIds.checklist, taskRowTestIds.when]) {
      await expect
        .poll(
          async () => {
            const lefts: number[] = []
            for (const title of titles) {
              const part = this.#row(title).getByTestId(id).first()
              if ((await part.count()) > 0) lefts.push(Math.round((await part.boundingBox())?.x ?? 0))
            }
            return new Set(lefts).size
          },
          { message: `${id} in one column` }
        )
        .toBe(1)
    }
  }

  /** The list is no wider than the page's cap, however wide the window. */
  async expectCappedWidth(maxWidth: number): Promise<void> {
    const tasks = this.#page.getByTestId(taskListPageTestIds.tasks)
    await expect(tasks).toBeVisible()
    await expect.poll(async () => (await tasks.boundingBox())?.width ?? Infinity).toBeLessThanOrEqual(maxWidth)
  }

  /** On a phone, the ref sits in the line under the title, with its other details, not in a column. */
  async expectRefUnderTitle(title: string): Promise<void> {
    const row = this.#row(title)
    await expect(row.getByTestId(taskRowTestIds.ref)).toBeHidden()
    await expect
      .poll(
        async () => {
          const [name, ref] = await Promise.all([
            row.getByTestId(taskRowTestIds.title).boundingBox(),
            row.getByTestId(taskRowTestIds.refInline).boundingBox()
          ])
          return name && ref ? ref.y >= name.y + name.height - 1 : false
        },
        { message: "ref under the title" }
      )
      .toBe(true)
  }

  /** The tick circle, and the row's menu, are at least 44px square for a finger. */
  async expectTouchTargets(title: string): Promise<void> {
    const row = this.#row(title)
    for (const id of [taskRowTestIds.done, taskRowTestIds.title]) {
      const target = row.getByTestId(id)
      await expect(target).toBeVisible()
      await expect
        .poll(async () => (await target.boundingBox())?.height ?? 0, { message: `${id} height` })
        .toBeGreaterThanOrEqual(44)
      if (id === taskRowTestIds.done)
        await expect
          .poll(async () => (await target.boundingBox())?.width ?? 0, { message: `${id} width` })
          .toBeGreaterThanOrEqual(44)
    }
  }

  /** Nothing on the page is wider than the window, to scroll it sideways. */
  async expectFitsWidth(): Promise<void> {
    await expect
      .poll(() => this.#page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
      .toBeLessThanOrEqual(0)
  }

  /** Types in the capture box without adding it yet, as a # brings up tags to pick. */
  async typeCapture(text: string): Promise<void> {
    await this.#page.getByTestId(quickCaptureTestIds.title).fill(text)
  }

  /** What capture offers for the tag after the #, each as its text, the one Enter picks marked `>`. */
  async expectTagsOffered(suggestions: string[]): Promise<void> {
    const offered = this.#page.getByTestId(tagSuggestionListTestIds.suggestion)
    if (suggestions.length === 0) return expect(offered).toHaveCount(0)
    await expect(offered).toHaveText(suggestions.map((text) => text.replace(/^> /, "")))
    const picked = suggestions.findIndex((text) => text.startsWith("> "))
    await expect(offered.nth(picked)).toHaveAttribute("aria-selected", "true")
  }

  /** Presses a key in the capture box. */
  async pressInCapture(key: string): Promise<void> {
    await this.#page.getByTestId(quickCaptureTestIds.title).press(key)
  }

  /** What's in the capture box: its text, and the tags picked for it. */
  async expectCapture(title: string, tags: string[]): Promise<void> {
    await expect(this.#page.getByTestId(quickCaptureTestIds.title)).toHaveValue(title)
    await expect(this.#page.getByTestId(quickCaptureTestIds.form).getByTestId(tagChipTestIds.chip)).toHaveText(tags)
  }

  /** On a tag's list: renames it everywhere. */
  async renameTag(to: string): Promise<void> {
    await this.#page.getByTestId(tagRenameTestIds.open).click()
    const input = this.#page.getByTestId(tagRenameTestIds.input)
    await input.fill(to)
    await input.press("Enter")
    await this.expectHeading(to)
  }

  /** Tries to capture, and is told why not; what was typed stays to fix. */
  async captureExpectingProblem(title: string, problem: string): Promise<void> {
    const input = this.#page.getByTestId(quickCaptureTestIds.title)
    await input.fill(title)
    await input.press("Enter")
    await expect(this.#page.getByTestId(quickCaptureTestIds.error)).toContainText(problem)
    await expect(input).toHaveValue(title)
  }

  /** Tabs from the capture box to the task's tick box, and ticks it with Space. */
  async completeWithKeyboard(title: string): Promise<void> {
    const box = this.#row(title).getByTestId(taskRowTestIds.done)
    await this.#page.getByTestId(quickCaptureTestIds.title).focus()
    for (let step = 0; step < 20 && !(await box.evaluate((element) => element === document.activeElement)); step++) {
      await this.#page.keyboard.press("Tab")
    }
    await expect(box).toBeFocused()
    await this.#page.keyboard.press("Space")
  }

  /** The task shows its problem, from the server refusing a change. */
  async expectRowProblem(title: string, problem: string): Promise<void> {
    await expect(this.#row(title).getByTestId(taskRowTestIds.problem)).toContainText(problem)
  }

  /** What a row says of when it's for: `Today`, or some times a week, `1 of 3 this week`. */
  async expectWhen(title: string, says: string): Promise<void> {
    await expect(this.#row(title).first().getByTestId(taskRowTestIds.when)).toContainText(says)
  }

  /** A repeating task's next, before it comes round: its box can't be ticked, and says why. */
  async expectNotYet(title: string, says: string): Promise<void> {
    const row = this.#row(title).first()
    await expect(row.getByTestId(taskRowTestIds.done)).toBeDisabled()
    await expect(row.getByTestId(taskRowTestIds.status)).toHaveText(says)
  }

  /** Ticks it off. */
  async complete(title: string): Promise<void> {
    await this.#row(title).first().getByTestId(taskRowTestIds.done).check()
  }

  /** Unticks it. */
  async reopen(title: string): Promise<void> {
    await this.#row(title).first().getByTestId(taskRowTestIds.done).uncheck()
  }

  async expectUndoOffered(title: string): Promise<void> {
    await expect(this.#page.getByTestId(undoToastTestIds.toast)).toContainText(title)
  }

  /** The Undo offer goes by itself after a few seconds. */
  async expectUndoGoesAway(): Promise<void> {
    await expect(this.#page.getByTestId(undoToastTestIds.toast)).toHaveCount(0, { timeout: 10_000 })
  }

  /** From the offer to undo ticking one off, adds a task that follows on from it. */
  async addFollowOnFromUndo(): Promise<FollowOnDialog> {
    await this.#page.getByTestId(undoToastTestIds.followOn).click()
    const dialog = new FollowOnDialog(this.#page)
    await dialog.expectShown()
    return dialog
  }

  async undo(): Promise<void> {
    await this.#page.getByTestId(undoToastTestIds.undo).click()
  }

  /** Types into the list's search box. */
  async search(text: string): Promise<void> {
    await this.#page.getByTestId(taskListPageTestIds.search).fill(text)
  }

  /** Goes to the search box with `/`, and types there. */
  async searchFromKeyboard(text: string): Promise<void> {
    await this.#page.keyboard.press("/")
    const box = this.#page.getByTestId(taskListPageTestIds.search)
    await expect(box).toBeFocused()
    await this.#page.keyboard.type(text)
  }

  /** Escape, in the search box: it empties, and the whole list shows again. */
  async clearSearchWithEscape(): Promise<void> {
    const box = this.#page.getByTestId(taskListPageTestIds.search)
    await box.press("Escape")
    await expect(box).toHaveValue("")
    await expect(box).not.toBeFocused()
  }

  /** What the list says when a search finds nothing still to do. */
  async expectNoMatches(text: string): Promise<void> {
    await expect(this.#page.getByTestId(taskListPageTestIds.noMatches)).toHaveText(text)
  }

  /** Opens the done and cancelled tasks. */
  async showFinished(): Promise<void> {
    await this.#page.getByTestId(taskListPageTestIds.showCompleted).click()
  }

  /** The finished tasks shown, done and cancelled, as `ref title`, ✓ before each still ticked. */
  async expectFinished(tasks: string[]): Promise<void> {
    await this.#expectRows(this.#page.getByTestId(taskListPageTestIds.completed), tasks)
  }

  /** Opens the tasks hidden until later, the line saying how many: `2 hidden until later`. */
  async showHidden(count: string): Promise<void> {
    const toggle = this.#page.getByTestId(taskListPageTestIds.showHidden)
    await expect(toggle).toHaveText(count)
    await toggle.click()
  }

  /** The hidden tasks shown, as `ref title`, soonest back first. */
  async expectHidden(tasks: string[]): Promise<void> {
    await this.#expectRows(this.#page.getByTestId(taskListPageTestIds.hidden), tasks)
  }

  async expectNothingHidden(): Promise<void> {
    await expect(this.#page.getByTestId(taskListPageTestIds.showHidden)).toHaveCount(0)
  }

  /** Shows what a search finds beyond the list. */
  async showElsewhere(count: string): Promise<void> {
    const toggle = this.#page.getByTestId(taskListPageTestIds.showElsewhere)
    await expect(toggle).toHaveText(count)
    await toggle.click()
  }

  /** What a search finds beyond the list, as `ref title`, in any order. */
  async expectElsewhere(tasks: string[]): Promise<void> {
    const list = this.#page.getByTestId(taskListPageTestIds.elsewhere)
    await expect
      .poll(async () =>
        (
          await list
            .getByTestId(taskRowTestIds.row)
            .evaluateAll(
              (rows, ids) =>
                rows.map(
                  (row) =>
                    `${row.querySelector(`[data-testid="${ids.ref}"]`)?.textContent ?? ""} ${row.querySelector(`[data-testid="${ids.title}"]`)?.textContent ?? ""}`
                ),
              taskRowTestIds
            )
        ).sort()
      )
      .toEqual([...tasks].sort())
  }

  /** A search finds nothing beyond the list. */
  async expectNothingElsewhere(): Promise<void> {
    await expect(this.#page.getByTestId(taskListPageTestIds.showElsewhere)).toHaveCount(0)
  }

  /** Files a task from the Inbox list, sorted out, with its File button. */
  async file(title: string): Promise<void> {
    await this.#row(title).getByTestId(taskRowTestIds.file).click()
  }

  /** Whether the Inbox list's task has its File button: none, elsewhere. */
  async expectFileButton(title: string, shown: boolean): Promise<void> {
    await expect(this.#row(title).getByTestId(taskRowTestIds.file)).toHaveCount(shown ? 1 : 0)
  }

  /** Whether the capture box offers a choice of domain: only with more than one. */
  async expectDomainPicker(shown: boolean): Promise<void> {
    await expect(this.#page.getByTestId(quickCaptureTestIds.filing)).toHaveCount(shown ? 1 : 0)
  }

  /** Opens the ⋯ menu on a task's row. */
  /** From Today, to choosing today's tasks and their order. */
  async planToday(): Promise<DayPlanPage> {
    await this.#page.getByTestId(taskListPageTestIds.planToday).click()
    const plan = new DayPlanPage(this.#page)
    await plan.expectShown()
    return plan
  }

  async openMenu(title: string): Promise<TaskRowMenu> {
    const row = this.#row(title)
    await row.hover()
    await row.getByTestId(taskRowTestIds.menu).click()
    await expect(row.getByTestId(taskRowTestIds.menu)).toHaveAttribute("aria-expanded", "true")
    return new TaskRowMenu(this.#page, row)
  }

  async openTask(title: string): Promise<TaskDetailPage> {
    await this.#row(title).getByTestId(taskRowTestIds.title).click()
    return new TaskDetailPage(this.#page)
  }

  async expectAccessible(): Promise<void> {
    await expectAccessible(this.#page, "task list")
  }
}
