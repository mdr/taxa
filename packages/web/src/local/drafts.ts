/** Where drafts are kept: the device's database, or memory where there isn't one. */
export interface DraftStore {
  get: (key: string) => Promise<string | undefined>
  put: (key: string, text: string) => Promise<void>
  delete: (key: string) => Promise<void>
}

/** Kept for this page only: for tests, and where the device's database can't be opened. */
export const memoryDraftStore = (): DraftStore => {
  const kept = new Map<string, string>()
  return {
    get: (key) => Promise.resolve(kept.get(key)),
    put: (key, text) => {
      kept.set(key, text)
      return Promise.resolve()
    },
    delete: (key) => {
      kept.delete(key)
      return Promise.resolve()
    }
  }
}

/**
 * Unsaved editor text, kept on the device so a reload or an update never
 * loses it: an editor keeps its text as it's written and forgets it once
 * it's saved. Each change is written at once, in order: one held back for
 * a quieter moment could be lost with the page. Also says whether anything
 * here is being written, so an update can wait rather than reload under
 * someone typing.
 */
export class Drafts {
  readonly #store: DraftStore
  /** The latest text by key, until it's written; undefined to be deleted. */
  readonly #pending = new Map<string, string | undefined>()
  /** Keys written on this page and not yet saved. */
  readonly #unsaved = new Set<string>()
  #writing: Promise<void> = Promise.resolve()

  constructor(store: DraftStore) {
    this.#store = store
  }

  /** Whether anything written on this page hasn't been saved yet. */
  get editing(): boolean {
    return this.#unsaved.size > 0
  }

  /** Keeps what's written so far; nothing written is the same as forgetting it. */
  readonly keep = (key: string, text: string): void => {
    if (text.trim() === "") return this.forget(key)
    this.#unsaved.add(key)
    this.#write(key, text)
  }

  /** Saved, or thrown away: there's nothing to bring back. */
  readonly forget = (key: string): void => {
    this.#unsaved.delete(key)
    this.#write(key, undefined)
  }

  /** Forgets what's kept under `key` if `ours` says it is: not if another tab's kept its own since, or this one's written more. */
  readonly forgetIf = (key: string, ours: (kept: string) => boolean): void => {
    this.#writing = this.#writing.then(async () => {
      if (this.#pending.has(key)) return
      const kept = await this.#store.get(key).catch(() => undefined)
      if (kept === undefined || !ours(kept)) return
      this.#unsaved.delete(key)
      await this.#store.delete(key).catch(() => undefined)
    })
  }

  /** What was written and not saved, perhaps before a reload. */
  readonly recall = async (key: string): Promise<string | undefined> => {
    if (this.#pending.has(key)) return this.#pending.get(key)
    await this.#writing
    return this.#store.get(key)
  }

  /** Once everything kept so far is written. */
  readonly flush = (): Promise<void> => this.#writing

  #write(key: string, text: string | undefined): void {
    this.#pending.set(key, text)
    this.#writing = this.#writing.then(async () => {
      // Only the latest for a key is written: earlier ones queued behind it are skipped.
      if (!this.#pending.has(key)) return
      const latest = this.#pending.get(key)
      this.#pending.delete(key)
      await (latest === undefined ? this.#store.delete(key) : this.#store.put(key, latest)).catch(() => undefined)
    })
  }
}
