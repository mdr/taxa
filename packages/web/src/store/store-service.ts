import { FeedRecordType, type FeedPage, type SnapshotPage } from "@taxa/shared/api/changes"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import type { KindName } from "@taxa/shared/kinds/kind"
import type { Logger } from "@taxa/shared/telemetry/log"
import { AbstractService } from "../services/abstract-service.ts"
import { LOG_CODES, type WebLogCode } from "../telemetry/codes.ts"
import { applyFeed, NO_RECORDS, RecordsChange, type KindValues, type Records } from "./store-records.ts"

/** What the store asks of the API. */
export interface StoreApi {
  changes(since: number, feedId?: string): Promise<FeedPage>
  snapshot(page?: { kind?: KindName; after?: string; domain?: string }): Promise<SnapshotPage>
}

export interface StoreState {
  /** Every record its person can see, by kind; none until the first copy is in. */
  records: Records | undefined
}

const isCursorTooOld = (error: unknown): boolean =>
  error instanceof TaxaApiError && error.problem.type === ProblemType.CURSOR_TOO_OLD

/**
 * The page's copy of everything its person can see (docs/offline.md,
 * section 5). It starts from a snapshot and keeps up by reading the feed
 * from where it got to, whenever it's told something changed. Pages read
 * it; what they change goes to the API, and comes back through `put` and the
 * feed. Held in memory for now: IndexedDB comes next (Stage 2c).
 */
export class StoreService extends AbstractService<StoreState> {
  readonly #api: StoreApi
  readonly #logger: Logger<WebLogCode>
  #cursor = 0
  #feedId: string | undefined
  #pulling: Promise<void> | undefined
  #pullAgain = false

  constructor(api: StoreApi, logger: Logger<WebLogCode>) {
    super({ records: undefined })
    this.#api = api
    this.#logger = logger
  }

  /** Brings the copy up to date: the first time from a snapshot, after that from the feed. One at a time. */
  readonly pull = (): Promise<void> => {
    if (this.#pulling) {
      this.#pullAgain = true
      return this.#pulling
    }
    this.#pulling = (async () => {
      try {
        do {
          this.#pullAgain = false
          await this.#bringUpToDate()
        } while (this.#askedAgain())
      } finally {
        this.#pulling = undefined
      }
    })()
    return this.#pulling
  }

  /** Whether it was asked to pull again while pulling: what changed meanwhile may not be in. */
  #askedAgain(): boolean {
    return this.#pullAgain
  }

  /** Shows a record the API has just answered with, unless the copy has a newer version already. */
  readonly put = <K extends KindName>(kind: K, id: string, value: KindValues[K]): void => {
    const { records } = this.state
    if (!records) return
    const change = new RecordsChange(records)
    change.put(kind, id, value)
    if (change.changed) this.setState({ records: change.records })
  }

  async #bringUpToDate(): Promise<void> {
    try {
      if (this.state.records) await this.#readFeed()
      else await this.#copyEverything()
    } catch (error) {
      if (!isCursorTooOld(error)) {
        this.#logger.warn(LOG_CODES.sync.pullFailed, "couldn't bring the copy up to date", {
          problem: error instanceof TaxaApiError ? error.problem.type : String(error)
        })
        return
      }
      this.#logger.info(LOG_CODES.sync.startedAgain, "the feed can't go on from here: copying everything again")
      await this.#copyEverything()
    }
  }

  async #readFeed(): Promise<void> {
    for (;;) {
      const page = await this.#api.changes(this.#cursor, this.#feedId)
      const change = new RecordsChange(this.state.records ?? NO_RECORDS)
      const joined = applyFeed(change, page.records, this.#unreadable)
      if (change.changed) this.setState({ records: change.records })
      this.#cursor = page.cursor
      for (const domain of joined) await this.#copyDomain(domain)
      if (!page.more) return
    }
  }

  /** Every page of a snapshot, and the first page's cursor and feed. */
  async #snapshot(domain?: string): Promise<{ pages: SnapshotPage[]; first: SnapshotPage }> {
    const first = await this.#api.snapshot(domain === undefined ? {} : { domain })
    const pages = [first]
    let next = first.next
    while (next) {
      const page = await this.#api.snapshot({ ...next, ...(domain !== undefined && { domain }) })
      pages.push(page)
      next = page.next
    }
    return { pages, first }
  }

  async #copyEverything(): Promise<void> {
    const { pages, first } = await this.#snapshot()
    const change = new RecordsChange(NO_RECORDS)
    applyFeed(
      change,
      pages.flatMap(({ records }) => records),
      this.#unreadable
    )
    this.#cursor = first.cursor
    this.#feedId = first.feedId
    this.setState({ records: change.records })
    this.#logger.info(LOG_CODES.sync.copied, "copied everything", {
      records: pages.reduce((count, { records }) => count + records.length, 0)
    })
    // Anything changed while it was paging comes again from the feed.
    await this.#readFeed()
  }

  /** A domain just joined: its records from before the cursor aren't in the feed. */
  async #copyDomain(domain: string): Promise<void> {
    const { pages } = await this.#snapshot(domain)
    const change = new RecordsChange(this.state.records ?? NO_RECORDS)
    for (const record of pages.flatMap(({ records }) => records))
      if (record.type === FeedRecordType.PUT) applyFeed(change, [record], this.#unreadable)
    if (change.changed) this.setState({ records: change.records })
  }

  readonly #unreadable = (kind: KindName, id: string): void => {
    this.#logger.warn(LOG_CODES.sync.unreadable, "a record from the server couldn't be read", { kind, id })
  }
}
