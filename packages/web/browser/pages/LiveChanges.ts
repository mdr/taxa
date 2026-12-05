import { CHANGES_PATH } from "@taxa/shared/api/changes"
import { expect, type Page } from "@playwright/test"
import { expectHolds } from "./holds.ts"
import { PageObject } from "./steps.ts"
import { taskRowTestIds } from "../../src/tasks/list/row/TaskRowTestIds.ts"

/** What's kept on an element to tell it's the very one shown before. */
const KEPT = "taxaKept"

/**
 * What a page does as others change what it shows: what it points out, what
 * it moves, and what it leaves alone.
 */
export class LiveChanges extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  /** Does something, and waits for the page to read what changed because of it. */
  async refreshedBy(action: () => Promise<unknown>): Promise<void> {
    const refreshed = this.#page.waitForResponse(
      // The page's copy reads the feed on from where it was.
      (response) => response.request().method() === "GET" && new URL(response.url()).pathname === CHANGES_PATH
    )
    await action()
    await refreshed
  }

  #row(title: string): ReturnType<Page["getByTestId"]> {
    return this.#page
      .getByTestId(taskRowTestIds.row)
      .filter({ has: this.#page.getByTestId(taskRowTestIds.title).getByText(title, { exact: true }) })
  }

  /** A task's row is pointed out as changed elsewhere, for a moment. */
  async expectRowPointedOut(title: string): Promise<void> {
    await expect(this.#row(title)).toHaveAttribute("data-remote")
  }

  async expectRowNotPointedOut(title: string): Promise<void> {
    await expect(this.#row(title)).not.toHaveAttribute("data-remote")
  }

  /** The parts of the page pointed out as changed elsewhere, by test id, in any order. */
  async expectPointedOut(testIds: string[]): Promise<void> {
    await expect
      .poll(async () =>
        (
          await this.#page
            .locator("[data-remote]")
            .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-testid") ?? ""))
        ).sort()
      )
      .toEqual([...testIds].sort())
  }

  /** Records everything pointed out from now on, however briefly, for expectNeverPointedOut. */
  async recordPointing(): Promise<void> {
    await this.#page.evaluate(() => {
      const recorded = window as unknown as { taxaPointedOut: string[] }
      recorded.taxaPointedOut = []
      new MutationObserver((mutations) => {
        for (const { target } of mutations)
          if (target instanceof Element && target.hasAttribute("data-remote"))
            recorded.taxaPointedOut.push(target.getAttribute("data-testid") ?? target.tagName)
      }).observe(document.body, { attributes: true, attributeFilter: ["data-remote"], subtree: true })
    })
  }

  /** Nothing's been pointed out since recordPointing, even for a moment. */
  async expectNeverPointedOut(): Promise<void> {
    expect(
      await this.#page.evaluate(() => (window as unknown as { taxaPointedOut?: string[] }).taxaPointedOut)
    ).toEqual([])
  }

  async expectNothingPointedOut(): Promise<void> {
    await expect(this.#page.locator("[data-remote]")).toHaveCount(0)
  }

  /** Marks every item shown in a list, to tell later whether they're the very ones. */
  async markShown(): Promise<void> {
    await this.#page
      .locator("[data-motion-id]")
      .evaluateAll(
        (elements, kept) => elements.forEach((element) => ((element as HTMLElement).dataset[kept] = "")),
        KEPT
      )
  }

  /** Every item shown is the very one marked, as it was: none replaced, none added, nothing moving. */
  async expectShownUntouched(): Promise<void> {
    const kept = await this.#page
      .locator("[data-motion-id]")
      .evaluateAll(
        (elements, kept) => elements.map((element) => (element as HTMLElement).dataset[kept] !== undefined),
        KEPT
      )
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.every(Boolean)).toBe(true)
    await expectHolds(() => this.#movements(), 0)
  }

  /** Counts what's moved from now on, as items glide, fade in and fade out. */
  async countMovements(): Promise<void> {
    await this.#page.evaluate(() => {
      const counted = window as unknown as { taxaMoved: number }
      counted.taxaMoved = 0
      const { value: animate } = Object.getOwnPropertyDescriptor(Element.prototype, "animate") as {
        value: Element["animate"]
      }
      Element.prototype.animate = function (this: Element, ...args: Parameters<Element["animate"]>): Animation {
        counted.taxaMoved++
        return animate.apply(this, args)
      }
    })
  }

  async expectMoved(): Promise<void> {
    await expect.poll(() => this.#movements()).toBeGreaterThan(0)
  }

  async expectNothingMoved(): Promise<void> {
    await expectHolds(() => this.#movements(), 0)
  }

  /** Whatever's moving has stopped. */
  async expectSettled(): Promise<void> {
    await expect
      .poll(() =>
        this.#page.evaluate(
          () => document.getAnimations().filter((animation) => !(animation instanceof CSSAnimation)).length
        )
      )
      .toBe(0)
  }

  async #movements(): Promise<number> {
    return this.#page.evaluate(() => (window as unknown as { taxaMoved?: number }).taxaMoved ?? 0)
  }

  /** Where a task's row is on the screen, from the top. */
  async rowTop(title: string): Promise<number> {
    await expect(this.#row(title)).toBeVisible()
    const box = await this.#row(title).boundingBox()
    if (!box) throw new Error(`no row for ${title}`)
    return box.y
  }

  async scrollToBottom(): Promise<void> {
    await this.#page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  }

  async useSmallWindow(): Promise<void> {
    await this.#page.setViewportSize({ width: 1300, height: 500 })
  }

  /** Tests ask for less motion, to keep still: this lets the page move. */
  async allowMotion(): Promise<void> {
    await this.#page.emulateMedia({ reducedMotion: "no-preference" })
  }

  async askForLessMotion(): Promise<void> {
    await this.#page.emulateMedia({ reducedMotion: "reduce" })
  }
}
