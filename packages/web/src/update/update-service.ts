import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Logger } from "@taxa/shared/telemetry/log"
import { AbstractService } from "../services/abstract-service.ts"
import { LOG_CODES, type WebLogCode } from "../telemetry/codes.ts"

/** The server turned this build away for being too old. */
export const isClientTooOld = (error: unknown): boolean =>
  error instanceof TaxaApiError && error.problem.type === ProblemType.CLIENT_TOO_OLD

interface UpdateState {
  /** A new version is ready, and waits for the person to finish what they're writing. */
  ready: boolean
}

/** What an update has to know about: whether anyone's writing, and getting what they wrote kept. */
export interface Writing {
  readonly editing: boolean
  flush: () => Promise<void>
}

/** When the page last updated itself, so a server that keeps refusing doesn't reload it over and over. */
export interface ReloadMemory {
  last: () => number | undefined
  note: (at: number) => void
}

/** Updating by itself again this soon after the last time waits for the person instead. */
const RELOAD_GAP_MS = 60_000

/**
 * Brings in a new version: one the service worker has waiting, or the next
 * build the server asks for by turning this one away. With nothing being
 * written it updates at once (or as soon as the page is out of sight);
 * otherwise it says a new version is ready and updates when asked, after
 * keeping what's written.
 */
export class UpdateService extends AbstractService<UpdateState> {
  readonly #reload: () => void
  readonly #writing: Writing
  readonly #memory: ReloadMemory
  readonly #now: () => number
  readonly #logger: Logger<WebLogCode>
  /** Takes the waiting worker and reloads: set once a service worker is registered. */
  #takeWaiting: (() => Promise<void>) | undefined
  #available = false

  constructor(
    reload: () => void,
    writing: Writing,
    memory: ReloadMemory,
    now: () => number,
    logger: Logger<WebLogCode>
  ) {
    super({ ready: false })
    this.#reload = reload
    this.#writing = writing
    this.#memory = memory
    this.#now = now
    this.#logger = logger
  }

  /** The service worker is registered: updating takes the version it has waiting. */
  readonly useWorker = (takeWaiting: () => Promise<void>): void => {
    this.#takeWaiting = takeWaiting
  }

  /** A new version is there to be had. */
  readonly available = (why: string): void => {
    if (this.#available) return
    this.#available = true
    this.#logger.info(LOG_CODES.update.ready, "a new version is ready", { why })
    const last = this.#memory.last()
    const tooSoon = last !== undefined && this.#now() - last < RELOAD_GAP_MS
    if (this.#writing.editing || tooSoon) this.setState({ ready: true })
    else void this.update()
  }

  /** Says so if the error is the server turning this build away. */
  readonly noteFailure = (error: unknown): void => {
    if (isClientTooOld(error)) this.available("the server turned this version away")
  }

  /** Out of sight, a waiting version comes in without interrupting anyone. */
  readonly hidden = (): void => {
    if (this.#available && this.state.ready && !this.#writing.editing) void this.update()
  }

  /** Keeps what's written, then loads the new version. */
  readonly update = async (): Promise<void> => {
    this.#logger.info(LOG_CODES.update.applying, "updating to the new version")
    this.#memory.note(this.#now())
    await this.#writing.flush()
    if (this.#takeWaiting) {
      try {
        await this.#takeWaiting()
        return
      } catch (error) {
        this.#logger.warn(LOG_CODES.update.failed, "the waiting version didn't take over; reloading", {
          error: String(error)
        })
      }
    }
    this.#reload()
  }
}
