import type { KindName } from "@taxa/shared/kinds/kind"
import type { Effect } from "./kinds/client-kind.ts"
import type { Records } from "./store-records.ts"

interface Settled {
  kind: KindName
  id: string
  value: unknown
}

const versionOf = (value: unknown): number => (value as { version?: number } | undefined)?.version ?? 0

/**
 * Records an answered operation changed besides its own (the tasks a session
 * moves), as they were shown, held till the feed brings the server's: its
 * answer is only of its own record, so without them they'd show unchanged
 * for a moment.
 */
export class Settling {
  /** What each queued operation was last shown changing besides its own record. */
  readonly #effects = new Map<string, readonly Effect[]>()
  readonly #held = new Map<string, Settled>()

  /** Noted as what's shown is worked out. */
  readonly effected = (opId: string, effects: readonly Effect[]): void => {
    if (effects.length > 0) this.#effects.set(opId, effects)
  }

  /** An operation's answered: what it changed besides its own record held, as shown now. */
  answered(opId: string, shown: Records | undefined): void {
    for (const { kind, record } of this.#effects.get(opId) ?? []) {
      const value = shown?.[kind].get(record)
      if (value !== undefined) this.#held.set(`${kind}:${record}`, { kind, id: record, value })
    }
    this.#effects.delete(opId)
  }

  /** The feed's been read since: the server's copy has what the effects did. */
  caughtUp(): boolean {
    const held = this.#held.size > 0
    this.#held.clear()
    return held
  }

  /** The server's copy, with what's held over it where the server's is older; what it's caught up with, let go. */
  over(replica: Records): Records {
    if (this.#held.size === 0) return replica
    let records = replica
    for (const [key, { kind, id, value }] of this.#held) {
      if (versionOf(replica[kind].get(id)) >= versionOf(value)) this.#held.delete(key)
      else records = { ...records, [kind]: new Map<string, unknown>(records[kind]).set(id, value) }
    }
    return records
  }
}
