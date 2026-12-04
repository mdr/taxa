import { expect, type Locator, type Page } from "@playwright/test"
import { PageObject } from "../steps.ts"
import { activityListTestIds } from "../../../src/tasks/detail/ActivityListTestIds.ts"
import { commentCardTestIds } from "../../../src/tasks/comments/CommentCardTestIds.ts"
import { commentComposerTestIds } from "../../../src/tasks/comments/CommentComposerTestIds.ts"
import { linkFormTestIds } from "../../../src/notes/LinkFormTestIds.ts"
import type { NotesFormat } from "../../../src/notes/notes-format.ts"
import { notesToolbarTestIds } from "../../../src/notes/NotesToolbarTestIds.ts"

/** A comment as the page shows it: who wrote it, and what it says. */
export interface ShownComment {
  author: string
  body: string
}

/** On a task's page: its comments, in its timeline, and the box for writing one. */
export class TaskComments extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  #comment(body: string): Locator {
    return this.#page.getByTestId(commentCardTestIds.comment).filter({ hasText: body })
  }

  /** The comment box's field: formatted, or Markdown, whichever is chosen. */
  get #box(): Locator {
    return this.#page.getByTestId(commentComposerTestIds.root).getByRole("textbox")
  }

  /** The field of the comment being edited: one is edited at a time. */
  get #edit(): Locator {
    return this.#page.getByTestId(commentCardTestIds.root).getByRole("textbox")
  }

  /** Types one as someone would, Markdown shortcuts and all, and posts it with the button. */
  async add(text: string): Promise<void> {
    await this.startWriting(text)
    await this.#page.getByTestId(commentComposerTestIds.post).click()
  }

  /** Writes one and posts it with Enter. */
  async addWithKeyboard(text: string): Promise<void> {
    await this.startWriting(text)
    await this.press("Enter")
  }

  /** Clicks into the comment box and types, without posting. */
  async startWriting(text: string): Promise<void> {
    await this.#box.click()
    await this.#page.keyboard.type(text)
  }

  /** Types where the cursor is, in the comment being written or edited. */
  async type(text: string): Promise<void> {
    await this.#page.keyboard.type(text)
  }

  /** Presses a key where the cursor is, written as the app names it: `Enter`, `Shift+Enter`, `mod+b`. */
  async press(key: string): Promise<void> {
    await this.#page.keyboard.press(key.replace("mod+", "ControlOrMeta+"))
  }

  /** Switches a format on or off with the comment box's toolbar. */
  async switchFormat(format: NotesFormat): Promise<void> {
    await this.#page
      .getByTestId(commentComposerTestIds.root)
      .locator(`[data-testid="${notesToolbarTestIds.button}"][data-value="${format}"]`)
      .click()
  }

  /** Adds a link where the cursor is in the comment box, with ⌘K. */
  async addLink(text: string, address: string): Promise<void> {
    await this.press("mod+k")
    await this.#page.getByTestId(linkFormTestIds.text).fill(text)
    await this.#page.getByTestId(linkFormTestIds.address).fill(address)
    await this.#page.getByTestId(linkFormTestIds.save).click()
    await expect(this.#box).toBeFocused()
  }

  /** Chooses to write comments as Markdown, or formatted. */
  async writeAsMarkdown(on: boolean): Promise<void> {
    const toggle = this.#page.getByTestId(commentComposerTestIds.markdownMode)
    await expect(toggle).toBeVisible()
    if ((await toggle.getAttribute("aria-pressed")) !== String(on)) await toggle.click()
    await expect(toggle).toHaveAttribute("aria-pressed", String(on))
  }

  /** The comments, oldest first. */
  async expectComments(comments: ShownComment[]): Promise<void> {
    await expect(this.#page.getByTestId(commentCardTestIds.author)).toHaveText(comments.map(({ author }) => author))
    await expect(this.#page.getByTestId(commentCardTestIds.body)).toHaveText(comments.map(({ body }) => body))
  }

  /** Changes and comments together, in the order the timeline shows them, each by what it says. */
  async expectTimeline(entries: string[]): Promise<void> {
    await expect(
      this.#page.locator(
        [activityListTestIds.text, commentCardTestIds.body].map((testId) => `[data-testid="${testId}"]`).join(", ")
      )
    ).toHaveText(entries)
  }

  /** The comment box is empty again, ready for the next, and can't be posted as it is. */
  async expectBoxEmpty(): Promise<void> {
    await expect(this.#page.getByTestId(commentComposerTestIds.editor)).toHaveText("")
    await expect(this.#page.getByTestId(commentComposerTestIds.post)).toBeDisabled()
  }

  /** The cursor's still in the comment box, to write the next. */
  async expectBoxFocused(): Promise<void> {
    await expect(this.#box).toBeFocused()
  }

  /** What's written in the comment box so far, unsent. */
  async expectBoxText(text: string): Promise<void> {
    await expect(this.#box).toHaveText(text)
  }

  /** Opens a comment for editing, the cursor at its end. */
  async startEditing(body: string): Promise<void> {
    const comment = this.#comment(body)
    await comment.hover()
    await comment.getByTestId(commentCardTestIds.edit).click()
    await expect(this.#edit).toBeFocused()
  }

  /** The comment being edited is shown as this Markdown. */
  async expectEditedMarkdown(markdown: string): Promise<void> {
    await expect(this.#page.getByTestId(commentCardTestIds.markdown)).toHaveValue(markdown)
  }

  async saveEdit(): Promise<void> {
    await this.#page.getByTestId(commentCardTestIds.save).click()
    await expect(this.#edit).toHaveCount(0)
  }

  /** Replaces what a comment says, and saves it. */
  async edit(body: string, edited: string): Promise<void> {
    await this.startEditing(body)
    await this.press("mod+a")
    await this.type(edited)
    await this.saveEdit()
  }

  /** Starts editing, then thinks better of it with Escape. */
  async abandonEdit(body: string, edited: string): Promise<void> {
    await this.startEditing(body)
    await this.press("mod+a")
    await this.type(edited)
    await this.press("Escape")
  }

  async expectEdited(body: string): Promise<void> {
    await expect(this.#comment(body).getByTestId(commentCardTestIds.edited)).toBeVisible()
  }

  async expectNotEdited(body: string): Promise<void> {
    await expect(this.#comment(body)).toBeVisible()
    await expect(this.#comment(body).getByTestId(commentCardTestIds.edited)).toHaveCount(0)
  }

  async delete(body: string): Promise<void> {
    const comment = this.#comment(body)
    await comment.hover()
    await comment.getByTestId(commentCardTestIds.delete).click()
  }

  /** Brings back the comment just deleted, from the notice offering it. */
  async undoDelete(): Promise<void> {
    await this.#page.getByTestId(commentComposerTestIds.restore).click()
  }
}
