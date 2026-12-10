import { expect, type Locator, type Page } from "@playwright/test"
import { commentCardTestIds } from "../../../src/tasks/comments/CommentCardTestIds.ts"
import { linkBarTestIds } from "../../../src/notes/LinkBarTestIds.ts"
import { linkFormTestIds } from "../../../src/notes/LinkFormTestIds.ts"
import { notesEditorTestIds } from "../../../src/notes/NotesEditorTestIds.ts"
import { notesToolbarTestIds } from "../../../src/notes/NotesToolbarTestIds.ts"
import { PageObject } from "../steps.ts"

/** On a task's page: links in its notes, made with the link box, and other tasks' refs, such as `H-2`, in its notes and comments. */
export class TaskLinks extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  /** Opens the link box where the cursor is in the notes, by ⌘K or the toolbar's button. */
  async openLinkForm(by: "keyboard" | "toolbar"): Promise<void> {
    if (by === "keyboard") await this.#page.keyboard.press("ControlOrMeta+k")
    else await this.#page.getByTestId(notesEditorTestIds.root).getByTestId(notesToolbarTestIds.link).click()
    await expect(this.#page.getByTestId(linkFormTestIds.form)).toBeVisible()
  }

  async expectLinkForm(text: string, address: string): Promise<void> {
    await expect(this.#page.getByTestId(linkFormTestIds.text)).toHaveValue(text)
    await expect(this.#page.getByTestId(linkFormTestIds.address)).toHaveValue(address)
  }

  /** Fills in the open link box and saves it, leaving the cursor in the notes after the link. */
  async fillLinkForm(text: string | undefined, address: string): Promise<void> {
    if (text !== undefined) await this.#page.getByTestId(linkFormTestIds.text).fill(text)
    await this.#page.getByTestId(linkFormTestIds.address).fill(address)
    await this.#page.getByTestId(linkFormTestIds.save).click()
    await expect(this.#page.getByTestId(linkFormTestIds.form)).toHaveCount(0)
    await expect(this.#page.getByTestId(notesEditorTestIds.editor)).toBeFocused()
  }

  /** Saves an address that can't be linked to, which keeps the box open and says why. */
  async fillLinkFormWrongly(address: string): Promise<void> {
    await this.#page.getByTestId(linkFormTestIds.address).fill(address)
    await this.#page.getByTestId(linkFormTestIds.save).click()
    await expect(this.#page.getByTestId(linkFormTestIds.problem)).toBeVisible()
  }

  async cancelLinkFormWithEscape(): Promise<void> {
    await this.#page.keyboard.press("Escape")
    await expect(this.#page.getByTestId(linkFormTestIds.form)).toHaveCount(0)
    await expect(this.#page.getByTestId(notesEditorTestIds.editor)).toBeFocused()
  }

  /** ⌥ or Alt-clicks a link in the formatted notes, which puts the cursor in it, to edit it, rather than following it. */
  async placeCursorInNotesLink(text: string): Promise<void> {
    await this.#notesLink(text).click({ modifiers: ["Alt"] })
    await expect(this.#page.getByTestId(linkBarTestIds.bar)).toBeVisible()
  }

  /** Clicks a link in the notes, which opens it in a new tab, leaving the notes as they were: not being written. */
  async followNotesLink(text: string, href: string): Promise<void> {
    await this.#opensInNewTab(href, () => this.#notesLink(text).click())
    await expect(this.#page.getByTestId(notesEditorTestIds.editor)).not.toBeFocused()
    await expect(this.#page.getByTestId(linkBarTestIds.bar)).toHaveCount(0)
  }

  /** Puts the cursor in a link with ⌥-click, then follows it with ⌥Enter. */
  async followNotesLinkByKeyboard(text: string, href: string): Promise<void> {
    await this.placeCursorInNotesLink(text)
    await this.#opensInNewTab(href, () => this.#page.keyboard.press("Alt+Enter"))
  }

  /** Drags from inside a link to the end of its line, which selects text including what's after it, and opens nothing. */
  async selectFromNotesLink(text: string, selected: string): Promise<void> {
    const opened: string[] = []
    this.#page.context().on("page", (page) => opened.push(page.url()))
    const box = (await this.#notesLink(text).boundingBox())!
    const editor = (await this.#page.getByTestId(notesEditorTestIds.editor).boundingBox())!
    await this.#page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await this.#page.mouse.down()
    await this.#page.mouse.move(editor.x + editor.width - 4, box.y + box.height / 2, { steps: 8 })
    await this.#page.mouse.up()
    await expect.poll(() => this.#page.evaluate(() => String(window.getSelection()))).toContain(selected)
    expect(opened).toEqual([])
  }

  #notesLink(text: string): Locator {
    return this.#page.getByTestId(notesEditorTestIds.editor).getByRole("link", { name: text })
  }

  /** Something done opens an address in a new tab, answered here rather than by the web. */
  async #opensInNewTab(href: string, act: () => Promise<void>): Promise<void> {
    await this.#page.context().route(href, (route) => route.fulfill({ body: "Elsewhere", contentType: "text/plain" }))
    const [opened] = await Promise.all([this.#page.waitForEvent("popup"), act()])
    await expect(opened).toHaveURL(href)
    await opened.close()
  }

  async expectNotesLink(text: string, href: string): Promise<void> {
    const link = this.#page.getByTestId(notesEditorTestIds.editor).getByRole("link", { name: text })
    await expect(link).toHaveAttribute("href", href)
  }

  /** A web page opens in a new tab; an app, such as VS Code, without one. */
  async expectLinkBar(href: string, inNewTab = true): Promise<void> {
    const open = this.#page.getByTestId(linkBarTestIds.open)
    await expect(open).toHaveText(href)
    await expect(open).toHaveAttribute("href", href)
    if (inNewTab) await expect(open).toHaveAttribute("target", "_blank")
    else await expect(open).not.toHaveAttribute("target")
  }

  async editLinkFromBar(): Promise<void> {
    await this.#page.getByTestId(linkBarTestIds.edit).click()
    await expect(this.#page.getByTestId(linkFormTestIds.form)).toBeVisible()
  }

  async removeLinkFromBar(): Promise<void> {
    await this.#page.getByTestId(linkBarTestIds.remove).click()
    await expect(this.#page.getByTestId(linkBarTestIds.bar)).toHaveCount(0)
  }

  /** Follows a task's ref in the notes with a click, as for any link. */
  async openRefInNotes(ref: string): Promise<void> {
    await this.#page.getByTestId(notesEditorTestIds.editor).locator(`a[data-task-ref="${ref}"]`).click()
  }

  /** Follows a task's ref in a comment, where a plain click does. */
  async openRefInComment(body: string, ref: string): Promise<void> {
    await this.#page
      .getByTestId(commentCardTestIds.comment)
      .filter({ hasText: body })
      .locator(`a[data-task-ref="${ref}"]`)
      .click()
  }
}
