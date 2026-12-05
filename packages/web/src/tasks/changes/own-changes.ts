const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && Boolean(value)

/**
 * The versions of tasks, comments and the rest that this page made itself,
 * as the API answered its changes: any other version it's shown was made
 * elsewhere, by an agent, another person or another tab, and is worth pointing
 * out.
 */
export class OwnChanges {
  readonly #made = new Map<string, Set<number>>()

  /**
   * Notes what a change answered with, by its id and version: the record it
   * changed, or each of those it changed. Not what they hold, as a session
   * holds its tasks at whatever version others made them.
   */
  readonly note = (result: unknown): void => {
    // An operation's answer holds the record it changed.
    const records = isRecord(result) && "changes" in result && "record" in result ? [result["record"]] : result
    for (const record of Array.isArray(records) ? records : [records]) this.#noteRecord(record)
  }

  /** Whether this page made this version of it. */
  made(id: string, version: number): boolean {
    return this.#made.get(id)?.has(version) ?? false
  }

  /** Whether this page made a version of it after this one. */
  madeSince(id: string, version: number): boolean {
    return [...(this.#made.get(id) ?? [])].some((made) => made > version)
  }

  #noteRecord(value: unknown): void {
    if (!isRecord(value)) return
    const { id, version } = value
    if (typeof id === "string" && typeof version === "number")
      this.#made.set(id, (this.#made.get(id) ?? new Set()).add(version))
  }
}

export const ownChanges: OwnChanges = new OwnChanges()
