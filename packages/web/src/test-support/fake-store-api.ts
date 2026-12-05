import { FeedRecordType, type FeedPage, type FeedRecord, type SnapshotPage } from "@taxa/shared/api/changes"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import type { OpAnswerBody, OpBody } from "@taxa/shared/api/ops"
import type { KindName } from "@taxa/shared/kinds/kind"
import type { StoreApi } from "../store/store-service.ts"

/** A record as the feed sends one. */
export const put = (kind: KindName, value: { id: string; [field: string]: unknown }): FeedRecord => ({
  type: FeedRecordType.PUT,
  kind,
  id: value.id,
  value
})

/**
 * The API as the store sees it: a snapshot of what's set, and a log of
 * pages it reads from in turn, each saying where it got to.
 */
export class FakeStoreApi implements StoreApi {
  feedId = "feed-1"
  /** The snapshot, in pages. */
  pages: FeedRecord[][] = [[]]
  /** A domain's snapshot, by its id. */
  domains = new Map<string, FeedRecord[]>()
  /** Where the log's head is. */
  head = 0
  /** What the feed answers after each point, in order. */
  readonly #feed = new Map<number, { records: FeedRecord[]; cursor: number; more: boolean }>()
  /** Set to fail every call, as with no network. */
  offline = false
  /** Every call, in order, as `changes 4` or `snapshot TASK`. */
  readonly calls: string[] = []

  /** Every operation sent, in order. */
  readonly sent: OpBody[] = []
  /** How the server answers an operation; by default it takes it, saying nothing changed. */
  respond: (body: OpBody) => Promise<OpAnswerBody> = () =>
    Promise.resolve({ record: {}, changed: false, changes: {}, replaced: [] })

  op(body: OpBody): Promise<OpAnswerBody> {
    this.calls.push(`op ${body.kind} ${body.type}`)
    if (this.offline) return Promise.reject(new TypeError("Failed to fetch"))
    this.sent.push(body)
    return this.respond(body)
  }

  /** Something changes: the feed answers with it from wherever it was. */
  change(records: FeedRecord[], more = false): void {
    const from = this.head
    this.head += records.length
    this.#feed.set(from, { records, cursor: this.head, more })
  }

  changes(since: number, feedId?: string): Promise<FeedPage> {
    this.calls.push(`changes ${since}`)
    if (this.offline) return Promise.reject(new TypeError("Failed to fetch"))
    if (feedId !== this.feedId || since > this.head)
      return Promise.reject(new TaxaApiError(410, { type: ProblemType.CURSOR_TOO_OLD, message: "start again" }))
    // Everything since, up to a page that says there's more.
    const records: FeedRecord[] = []
    let cursor = since
    for (let page = this.#feed.get(cursor); page; page = this.#feed.get(cursor)) {
      records.push(...page.records)
      cursor = page.cursor
      if (page.more) return Promise.resolve({ feedId: this.feedId, records, cursor, more: true })
    }
    return Promise.resolve({ feedId: this.feedId, records, cursor: this.head, more: false })
  }

  snapshot(page: { kind?: KindName; after?: string; domain?: string } = {}): Promise<SnapshotPage> {
    this.calls.push(
      `snapshot${page.domain === undefined ? "" : ` ${page.domain}`}${page.after === undefined ? "" : ` after ${page.after}`}`
    )
    if (page.domain !== undefined)
      return Promise.resolve({ feedId: this.feedId, cursor: this.head, records: this.domains.get(page.domain) ?? [] })
    const index = page.after === undefined ? 0 : Number(page.after)
    const next =
      index + 1 < this.pages.length ? { kind: page.kind ?? ("TASK" as KindName), after: String(index + 1) } : undefined
    return Promise.resolve({
      feedId: this.feedId,
      cursor: this.head,
      records: this.pages[index] ?? [],
      ...(next && { next })
    })
  }
}
