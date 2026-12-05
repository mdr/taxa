import { expect, type Page } from "@playwright/test"
import { PageObject } from "./steps.ts"
import { appTestIds } from "../../src/app/AppTestIds.ts"
import { signInPageTestIds } from "../../src/sign-in/SignInPageTestIds.ts"
import { updateNoticeTestIds } from "../../src/update/UpdateNoticeTestIds.ts"

/** The app when the server can't be used: not there, or not having this build. */
export class AppProblemPage extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  async expectUpdatePrompt(): Promise<void> {
    await expect(this.#page.getByTestId(updateNoticeTestIds.notice)).toBeVisible()
    await expect(this.#page.getByTestId(updateNoticeTestIds.update)).toBeEnabled()
  }

  async expectServerUnreachable(): Promise<void> {
    await expect(this.#page.getByTestId(appTestIds.problem)).toContainText("Can't reach the server")
  }

  /** Not taken for being signed out, which would offer to sign in. */
  async expectNotSignedOut(): Promise<void> {
    await expect(this.#page.getByTestId(signInPageTestIds.signIn)).toHaveCount(0)
  }
}
