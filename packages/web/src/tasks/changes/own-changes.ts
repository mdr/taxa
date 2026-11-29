/** How far into an answer to look for what it changed: a task, the tasks it made, their checklists' items. */
const DEPTH = 3

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && Boolean(value)

/**
 * The versions of tasks, comments and the rest that this page made itself,
 * as the API answered its changes: any other version it's shown was made
 * elsewhere, by an agent, another person or another tab, and is worth pointing
 * out.
 */
export class OwnChanges {
  readonly #made = new Map<string, Set<number>>()

  /** Notes every record in a change's answer, by its id and version. */
  readonly note = (result: unknown): void => this.#noteIn(result, DEPTH)

  /** Whether this page made this version of it. */
  made(id: string, version: number): boolean {
    return this.#made.get(id)?.has(version) ?? false
  }

  /** Whether this page made a version of it after this one. */
  madeSince(id: string, version: number): boolean {
    return [...(this.#made.get(id) ?? [])].some((made) => made > version)
  }

  #noteIn(value: unknown, depth: number): void {
    if (depth < 0) return
    if (Array.isArray(value)) {
      for (const item of value) this.#noteIn(item, depth - 1)
      return
    }
    if (!isRecord(value)) return
    const { id, version } = value
    if (typeof id === "string" && typeof version === "number") {
      this.#made.set(id, (this.#made.get(id) ?? new Set()).add(version))
    }
    for (const field of Object.values(value)) this.#noteIn(field, depth - 1)
  }
}

export const ownChanges: OwnChanges = new OwnChanges()
