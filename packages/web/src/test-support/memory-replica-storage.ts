import { dependsOn, type QueuedOp } from "../store/outbox/queued-op.ts"
import { replaces, type ReplicaStorage, type Saved, type StoredRecord } from "../store/replica-storage.ts"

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
    if (kept) void this.replace(kept)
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

  save({ put, dropped, feedId, cursor }: Parameters<ReplicaStorage["save"]>[0]): Promise<void> {
    if (this.broken) return Promise.reject(new Error("broken"))
    for (const record of put)
      if (replaces(record, this.#records.get(`${record.kind}/${record.id}`)))
        this.#records.set(`${record.kind}/${record.id}`, record)
    for (const { kind, id } of dropped) this.#records.delete(`${kind}/${id}`)
    this.feedId = feedId
    this.cursor = cursor
    return Promise.resolve()
  }

  replace({ records, feedId, cursor }: Saved): Promise<void> {
    if (this.broken) return Promise.reject(new Error("broken"))
    this.#records.clear()
    for (const record of records) this.#records.set(`${record.kind}/${record.id}`, record)
    this.feedId = feedId
    this.cursor = cursor
    return Promise.resolve()
  }

  queued(): Promise<QueuedOp[]> {
    if (this.broken) return Promise.reject(new Error("broken"))
    return Promise.resolve([...this.outbox.values()].sort((a, b) => a.seq - b.seq))
  }

  queue(op: QueuedOp): Promise<void> {
    if (this.broken) return Promise.reject(new Error("broken"))
    this.outbox.set(op.id, structuredClone(op))
    return Promise.resolve()
  }

  requeue(op: QueuedOp): Promise<boolean> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const kept = this.outbox.get(op.id)
    if (!kept) return Promise.resolve(false)
    this.outbox.set(op.id, structuredClone(kept.claimed ? { ...op, claimed: true as const } : op))
    return Promise.resolve(true)
  }

  claim(id: string): Promise<boolean> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const kept = this.outbox.get(id)
    if (kept) this.outbox.set(id, { ...kept, claimed: true })
    return Promise.resolve(kept !== undefined)
  }

  release(id: string): Promise<void> {
    if (this.broken) return Promise.reject(new Error("broken"))
    const kept = this.outbox.get(id)
    if (kept?.claimed) {
      const { claimed: _, ...released } = kept
      this.outbox.set(id, released)
    }
    return Promise.resolve()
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

  answered(id: string, record: StoredRecord | undefined): Promise<void> {
    if (this.broken) return Promise.reject(new Error("broken"))
    if (record && replaces(record, this.#records.get(`${record.kind}/${record.id}`)))
      this.#records.set(`${record.kind}/${record.id}`, record)
    this.outbox.delete(id)
    return Promise.resolve()
  }
}
