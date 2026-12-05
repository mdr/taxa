import type { FeedPage, SnapshotPage } from "@taxa/shared/api/changes"
import type { OpAnswerBody, OpBody } from "@taxa/shared/api/ops"
import type { TaxaClient } from "@taxa/shared/api/taxa-client"
import type { KindName } from "@taxa/shared/kinds/kind"
import type { StoreApi } from "../store/store-service.ts"

/**
 * The server over a slow network, as the store sees it: each request reaches
 * it at once, but while answers are held none comes back till they're let
 * go; unreachable, a request fails without reaching it.
 */
export class SlowApi implements StoreApi {
  readonly #client: TaxaClient
  #held: Promise<void> = Promise.resolve()
  #letGo = (): void => undefined
  unreachable = false
  /** The next answer's lost on the way back, though the server's done what was asked. */
  loseNextAnswer = false

  constructor(client: TaxaClient) {
    this.#client = client
  }

  holdAnswers(): void {
    this.#held = new Promise((resolve) => (this.#letGo = resolve))
  }

  letAnswersGo(): void {
    this.#letGo()
  }

  async #answer<T>(ask: () => Promise<T>): Promise<T> {
    if (this.unreachable) throw new TypeError("Failed to fetch")
    const answer = await ask()
    await this.#held
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false
      throw new TypeError("Failed to fetch")
    }
    return answer
  }

  readonly changes = (since: number, feedId?: string): Promise<FeedPage> =>
    this.#answer(() => this.#client.changes(since, feedId))
  readonly snapshot = (page?: { kind?: KindName; after?: string; domain?: string }): Promise<SnapshotPage> =>
    this.#answer(() => this.#client.snapshot(page))
  readonly op = (body: OpBody): Promise<OpAnswerBody> => this.#answer(() => this.#client.op(body))
}
