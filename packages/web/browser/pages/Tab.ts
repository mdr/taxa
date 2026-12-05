import { expect, type Page } from "@playwright/test"
import { SyncNotices } from "./app/SyncNotices.ts"
import type { Instant, Ms } from "@taxa/shared/units"
import { AppProblemPage } from "./AppProblemPage.ts"
import { OnboardingPage } from "./OnboardingPage.ts"
import { PageObject } from "./steps.ts"
import { SignInPage } from "./SignInPage.ts"
import { TaskDetailPage } from "./TaskDetailPage.ts"
import { EventPage } from "./EventPage.ts"
import { TaskListPage } from "./TaskListPage.ts"
import { LiveChanges } from "./LiveChanges.ts"
import { BuiltAppPage } from "./app/BuiltAppPage.ts"

/** One person's browser tab: where each test starts. */
export class Tab extends PageObject {
  readonly #page: Page
  readonly #baseUrl: string
  /** Requests the page made beyond localhost, which the tab refused. */
  readonly #refused: string[]
  /** The codes of what the app logged, in order. */
  readonly #logged: string[]

  constructor(page: Page, baseUrl: string, refused: string[], logged: string[]) {
    super()
    this.#page = page
    this.#baseUrl = baseUrl.replace(/\/$/, "")
    this.#refused = refused
    this.#logged = logged
  }

  /** Sized as a Pixel 10 Pro shows a page: 410 × 914 CSS pixels, at 3.125 device pixels each. */
  /** What the page does as others change what it shows. */
  liveChanges(): LiveChanges {
    return new LiveChanges(this.#page)
  }

  /** What the page says about sending what's made on it. */
  get sync(): SyncNotices {
    return new SyncNotices(this.#page)
  }

  /** The connection goes, as on a train: the page stays open. */
  async goOffline(): Promise<void> {
    await this.#page.context().setOffline(true)
  }

  async goOnline(): Promise<void> {
    await this.#page.context().setOffline(false)
  }

  async onPhone(): Promise<void> {
    await this.#page.setViewportSize({ width: 410, height: 914 })
  }

  /** Taxa can be installed as an app: its manifest names it and where it starts, and its icons are there. */
  async expectInstallable(): Promise<void> {
    await this.#page.goto(`${this.#baseUrl}/`)
    const href = await this.#page.locator('link[rel="manifest"]').getAttribute("href")
    expect(href).toBe("/manifest.webmanifest")
    const manifest = (await (await this.#page.request.get(`${this.#baseUrl}${href}`)).json()) as {
      name: string
      start_url: string
      display: string
      icons: { src: string; sizes: string; purpose: string }[]
    }
    expect([manifest.name, manifest.start_url, manifest.display]).toEqual(["Taxa", "/today", "standalone"])
    expect(manifest.icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`)).toEqual([
      "192x192 any",
      "512x512 any",
      "192x192 maskable",
      "512x512 maskable"
    ])
    for (const { src } of manifest.icons) {
      const icon = await this.#page.request.get(`${this.#baseUrl}${src}`)
      expect(icon.headers()["content-type"], src).toBe("image/png")
    }
    // And Chrome, asked, finds nothing in the way of installing it, but that a test's browser is incognito.
    const devTools = await this.#page.context().newCDPSession(this.#page)
    await expect
      .poll(async () =>
        (await devTools.send("Page.getInstallabilityErrors")).installabilityErrors
          .map(({ errorId }) => errorId)
          .filter((errorId) => errorId !== "in-incognito")
      )
      .toEqual([])
  }

  /** The app logged these codes, in this order, among others. */
  async expectLogged(codes: string[]): Promise<void> {
    await expect
      .poll(() => {
        let next = 0
        for (const code of this.#logged) if (code === codes[next]) next++
        return codes.slice(next)
      }, "codes not yet logged")
      .toEqual([])
  }

  /** The app's front page before there are any domains. */
  async openFirstTime(): Promise<OnboardingPage> {
    await this.#page.goto(`${this.#baseUrl}/`)
    return new OnboardingPage(this.#page)
  }

  /** The app's front page: the Inbox. */
  async openInbox(): Promise<TaskListPage> {
    await this.#page.goto(`${this.#baseUrl}/`)
    const inbox = new TaskListPage(this.#page)
    await inbox.expectLoaded()
    return inbox
  }

  /** A page of the app, not signed in: the sign-in page, whatever the path. */
  async openSignedOut(path: string): Promise<SignInPage> {
    await this.#page.goto(`${this.#baseUrl}${path}`)
    return new SignInPage(this.#page)
  }

  /** The app's front page, which can't be used as things are: the server is down, or turned this build away. */
  async openUnusable(): Promise<AppProblemPage> {
    await this.#page.goto(`${this.#baseUrl}/`)
    return new AppProblemPage(this.#page)
  }

  async openTask(ref: string): Promise<TaskDetailPage> {
    await this.#page.goto(`${this.#baseUrl}/tasks/${ref}`)
    return new TaskDetailPage(this.#page)
  }

  /** An event's page, by its id. */
  async openEvent(id: string): Promise<EventPage> {
    await this.#page.goto(`${this.#baseUrl}/events/${id}`)
    return new EventPage(this.#page)
  }

  async setTime(now: Instant): Promise<void> {
    await this.#page.clock.setFixedTime(now)
  }

  /** From now on, each answer from the API takes this long to come back, as over a slow network. */
  async slowNetwork(delay: Ms): Promise<void> {
    const app = new URL(this.#baseUrl).origin
    await this.#page.route(
      (url) => url.origin !== app && (url.hostname === "localhost" || url.hostname === "127.0.0.1"),
      async (route) => {
        try {
          // Read in full before the wait: a fetched response doesn't outlast its page.
          const response = await route.fetch()
          const answer = { status: response.status(), headers: response.headers(), body: await response.body() }
          await new Promise((resolve) => setTimeout(resolve, delay))
          await route.fulfill(answer)
        } catch (error) {
          // The test's done and the page is closing with the answer held: nothing's waiting for it.
          if (!this.#page.isClosed() && !/disposed|closed/i.test(String(error))) throw error
        }
      }
    )
  }

  /** A proxy in front of the server answers for it, with its own error page: the server behind it's down. */
  async proxyDown(): Promise<void> {
    const app = new URL(this.#baseUrl).origin
    await this.#page.route(
      (url) => url.origin !== app && (url.hostname === "localhost" || url.hostname === "127.0.0.1"),
      (route) => route.fulfill({ status: 502, contentType: "text/html", body: "<h1>502 Bad Gateway</h1>" })
    )
  }

  /** Waits till the device has kept what it needs to open with no server. */
  async expectCopyKept(): Promise<void> {
    await new BuiltAppPage(this.#page).expectCopyKept()
  }

  /** Loads the page again. */
  async reload(): Promise<void> {
    await this.#page.reload()
  }

  /** The page asked nothing of the network beyond localhost. */
  expectNoOutsideRequests(): void {
    expect(this.#refused, "requests beyond localhost").toEqual([])
  }

  async close(): Promise<void> {
    await this.#page.context().close()
  }
}
