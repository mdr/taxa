import { CHANGED_EVENT } from "@taxa/shared/api/changes"
import type { Logger } from "@taxa/shared/telemetry/log"
import type { Ms } from "@taxa/shared/units"
import type { Scheduler } from "../services/scheduler.ts"
import { LOG_CODES, type WebLogCode } from "../telemetry/codes.ts"

/** Changes told of together, as one change often makes several, are fetched for once. */
export const GATHER_MS: Ms = 200
/** How long after the stream's closed for good it's opened again, doubling each time it fails, to RETRY_AT_MOST_MS. */
export const FIRST_RETRY_MS: Ms = 2000
export const RETRY_AT_MOST_MS: Ms = 60_000

/** EventSource's readyState once it's given up. */
const CLOSED = 2

/** What the page needs of an EventSource. */
export interface ChangeSource {
  readonly readyState: number
  addEventListener: (type: string, listener: () => void) => void
  close: () => void
}

export interface LiveChangesOptions {
  /** Opens the stream of changes. */
  connect: () => ChangeSource
  /** Fetches again all the page shows. */
  refresh: () => void
  scheduler: Scheduler
  logger: Logger<WebLogCode>
}

/**
 * Keeps the page showing what's on the server as others change it, agents
 * included: when the server tells of a change, all the page shows is fetched
 * again. A stream dropped and opened again may have missed some, so all's
 * fetched then too. The browser reopens a dropped stream itself; one it's
 * given up on, after an answer other than a stream, is opened again here.
 */
export class LiveChanges {
  readonly #options: LiveChangesOptions
  #source: ChangeSource | undefined
  /** Whether anything may have been missed: the stream's dropped, or failed to open, since it last opened. */
  #missed = false
  #retryIn: Ms = FIRST_RETRY_MS
  #cancelRefresh: (() => void) | undefined
  #cancelRetry: (() => void) | undefined

  constructor(options: LiveChangesOptions) {
    this.#options = options
    this.#open()
  }

  readonly stop = (): void => {
    this.#source?.close()
    this.#cancelRefresh?.()
    this.#cancelRetry?.()
  }

  #open(): void {
    const source = this.#options.connect()
    this.#source = source
    source.addEventListener("open", () => {
      if (this.#missed) this.#refreshSoon()
      this.#missed = false
      this.#retryIn = FIRST_RETRY_MS
    })
    source.addEventListener(CHANGED_EVENT, () => this.#refreshSoon())
    source.addEventListener("error", () => {
      this.#missed = true
      if (source.readyState === CLOSED) this.#retry()
    })
  }

  #retry(): void {
    this.#options.logger.warn(LOG_CODES.api.changesLost, "lost the server's changes: following them again soon", {
      retryInMs: this.#retryIn
    })
    this.#cancelRetry = this.#options.scheduler.after(this.#retryIn, () => {
      this.#cancelRetry = undefined
      this.#open()
    })
    this.#retryIn = Math.min(this.#retryIn * 2, RETRY_AT_MOST_MS)
  }

  #refreshSoon(): void {
    if (this.#cancelRefresh) return
    this.#cancelRefresh = this.#options.scheduler.after(GATHER_MS, () => {
      this.#cancelRefresh = undefined
      this.#options.refresh()
    })
  }
}
