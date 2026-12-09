import { dependsOn, type QueuedOp } from "../store/outbox/queued-op.ts"
import {
  type Position,
  replaces,
  type ReplicaStorage,
  samePosition,
  type Saved,
  type StoredRecord,
  Claim
} from "../store/replica-storage.ts"

/** The copy kept in memory, as the device's database would keep it: for tests to look at, and to start from. */
export class MemoryReplicaStorage implements ReplicaStorage {
  readonly #records = new Map<string, StoredRecord>()
  feedId: string | undefined
  cursor = 0
  /** The outbox, by each change's id. */
  readonly outbox = new Map<string, QueuedOp>()
  /** Set to make every read and write fail, as a full or broken database does. */
  broken = false

  constructor(kept?: Saved) {
    if (kept) void this.replace(kept, undefined)
  }

  get records(): StoredRecord[] {
    return [...this.#records.values()]
  }

  load(): Promise<Saved | undefined> {
    if (this.broken) return Promise.reject(new Error("broken"))
    return Promise.resolve(
      this.feedId === undefined ? undefined : { records: this.records, feedId: this.feedId, cursor: this.cursor }
    )
  }

  position(): Promise<Position | undefined> {
    return this.broken ? Promise.reject(new Error("broken")) : Promise.resolve(this.#position)
  }

  /** Where the copy kept has read to, if anywhere. */
  get #position(): Position | undefined {
    return this.feedId === undefined ? undefined : { feedId: this.feedId, cursor: this.cursor }
  }

  save(
    { put, dropped, feedId, cursor }: Parameters<ReplicaStorage["save"]>[0],
    from: Position | undefined
  ): Promise<boolean> {
    if (this.broken) return Promise.reject(new Error("broken"))
    if (!samePosition(this.#position, from)) return Promise.resolve(false)
    for (const record of put)
      if (replaces(record, this.#records.get(`${record.kind}/${record.id}`)))
        this.#records.set(`${record.kind}/${record.id}`, record)
    for (const { kind, id } of dropped) this.#records.delete(`${kind}/${id}`)
    this.feedId = feedId
    this.cursor = cursor
    return Promise.resolve(true)
  }

  replace({ records, feedId, cursor }: Saved, from: Position | undefined): Promise<boolean> {
    if (this.broken) return Promise.reject(new Error("broken"))
    if (!samePosition(this.#position, from)) return Promise.resolve(false)
    this.#records.clear()
    for (const record of records) this.#records.set(`${record.kind}/${record.id}`, record)
    this.feedId = feedId
    this.cursor = cursor
    return Promise.resolve(true)
  }

  queued(): Promise<QueuedOp[]> {
    if (this.broken) return Promise.reject(new Error("broken"))
    return Promise.resolve([...this.outbox.values()].sort((a, b) => a.seq - b.seq))
  }

  queue(op: QueuedOp): Promise<number> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const seq = Math.max(op.seq, 1 + Math.max(0, ...[...this.outbox.values()].map((kept) => kept.seq)))
    this.outbox.set(op.id, structuredClone({ ...op, seq }))
    return Promise.resolve(seq)
  }

  requeue(op: QueuedOp): Promise<boolean> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const kept = this.outbox.get(op.id)
    if (!kept) return Promise.resolve(false)
    this.outbox.set(op.id, structuredClone(kept.claimed ? { ...op, claimed: true as const } : op))
    return Promise.resolve(true)
  }

  claim(id: string): Promise<Claim> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const kept = this.outbox.get(id)
    if (!kept) return Promise.resolve(Claim.GONE)
    if ([...this.outbox.values()].some((op) => op.seq < kept.seq && !op.parked)) return Promise.resolve(Claim.BEHIND)
    this.outbox.set(id, { ...kept, claimed: true })
    return Promise.resolve(Claim.CLAIMED)
  }

  takeBack(op: QueuedOp): Promise<boolean> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const kept = this.outbox.get(op.id)
    const all = [...this.outbox.values()]
    const can = kept !== undefined && !kept.claimed && !all.some((later) => dependsOn(later, kept))
    if (can) this.outbox.delete(op.id)
    return Promise.resolve(can)
  }

  has(id: string): Promise<boolean> {
    if (this.broken) return Promise.reject(new Error("broken"))
    return Promise.resolve(this.outbox.has(id))
  }

  answered(id: string, record: StoredRecord | undefined, { made }: { made: boolean }): Promise<void> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const kept = record && this.#records.get(`${record.kind}/${record.id}`)
    if (record && (made || kept) && replaces(record, kept)) this.#records.set(`${record.kind}/${record.id}`, record)
    this.outbox.delete(id)
    return Promise.resolve()
  }
}
