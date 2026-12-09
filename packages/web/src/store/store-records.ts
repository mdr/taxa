import { FeedRecordType, type FeedRecord } from "@taxa/shared/api/changes"
import { CommentSchema, type Comment } from "@taxa/shared/comments/comment"
import { DayPlanSchema, type DayPlan } from "@taxa/shared/days/day-plan"
import { EventSchema, type Event } from "@taxa/shared/events/event"
import { KindName } from "@taxa/shared/kinds/kind"
import { SessionSchema, type Session } from "@taxa/shared/sessions/session"
import { TaskSchema, type Task } from "@taxa/shared/tasks/task"
import type { StoredRecord } from "./replica-storage.ts"

/** What each kind's records are, as the API shows them. */
export interface KindValues {
  [KindName.TASK]: Task
  [KindName.EVENT]: Event
  [KindName.COMMENT]: Comment
  [KindName.DAY_PLAN]: DayPlan
  [KindName.SESSION]: Session
}

/** Every kind's records, by the id the feed names them by. */
export type Records = { readonly [K in KindName]: ReadonlyMap<string, KindValues[K]> }

/** A schema, as far as reading a record needs one. */
interface Reads<T> {
  safeParse: (value: unknown) => { success: true; data: T } | { success: false }
}

const SCHEMAS: { [K in KindName]: Reads<KindValues[K]> } = {
  [KindName.TASK]: TaskSchema,
  [KindName.EVENT]: EventSchema,
  [KindName.COMMENT]: CommentSchema,
  [KindName.DAY_PLAN]: DayPlanSchema,
  [KindName.SESSION]: SessionSchema
}

export const NO_RECORDS: Records = {
  [KindName.TASK]: new Map(),
  [KindName.EVENT]: new Map(),
  [KindName.COMMENT]: new Map(),
  [KindName.DAY_PLAN]: new Map(),
  [KindName.SESSION]: new Map()
}

/** A record as the API sent it, read as its kind's; nothing if it isn't one. */
const readValue = <K extends KindName>(kind: K, value: unknown): KindValues[K] | undefined => {
  const read = SCHEMAS[kind].safeParse(value)
  return read.success ? read.data : undefined
}

const versionOf = (value: unknown): number => (value as { version?: number } | undefined)?.version ?? 0

/** What the feed's records come to, each kind's map new only if something in it changed. */
export class RecordsChange {
  readonly #changed = new Map<KindName, Map<string, unknown>>()
  readonly #from: Records
  /** What to keep and drop where the copy is stored, by kind and id. */
  readonly #written = new Map<string, StoredRecord>()
  readonly #dropped = new Map<string, { kind: string; id: string }>()

  constructor(from: Records) {
    this.#from = from
  }

  #kind(kind: KindName): Map<string, unknown> {
    let map = this.#changed.get(kind)
    if (!map) {
      map = new Map<string, unknown>(this.#from[kind])
      this.#changed.set(kind, map)
    }
    return map
  }

  #current(kind: KindName): ReadonlyMap<string, unknown> {
    return this.#changed.get(kind) ?? this.#from[kind]
  }

  /** Keeps a record unless an older version would replace a newer: answers and pages can arrive out of order. */
  put(kind: KindName, id: string, value: unknown, received: unknown = value): void {
    const held = this.#current(kind).get(id)
    if (held !== undefined && versionOf(held) > versionOf(value)) return
    this.#kind(kind).set(id, value)
    this.#dropped.delete(`${kind}/${id}`)
    this.#written.set(`${kind}/${id}`, { kind, id, value: received })
  }

  /**
   * Keeps a record this build can't read, as it came, on the device alone:
   * it's not shown, and a newer build reads it from there, though the feed's
   * gone on past it.
   */
  keepUnread(kind: string, id: string, received: unknown): void {
    this.#dropped.delete(`${kind}/${id}`)
    this.#written.set(`${kind}/${id}`, { kind, id, value: received })
  }

  /**
   * A record changed in a way this build can't read: kept as it came, as
   * `keepUnread`, and no longer shown as it was before.
   */
  unread(kind: KindName, id: string, received: unknown): void {
    if (this.#current(kind).has(id)) this.#kind(kind).delete(id)
    this.keepUnread(kind, id, received)
  }

  /** Drops a record this build doesn't know the kind of, from the device. */
  dropUnread(kind: string, id: string): void {
    this.#written.delete(`${kind}/${id}`)
    this.#dropped.set(`${kind}/${id}`, { kind, id })
  }

  /** Drops a record, and a task's comments with it. */
  drop(kind: KindName, id: string): void {
    if (this.#current(kind).has(id)) this.#kind(kind).delete(id)
    this.#written.delete(`${kind}/${id}`)
    this.#dropped.set(`${kind}/${id}`, { kind, id })
    if (kind !== KindName.TASK) return
    for (const [commentId, comment] of this.#current(KindName.COMMENT))
      if ((comment as Comment).taskId === id) this.drop(KindName.COMMENT, commentId)
  }

  /** Drops everything seen through a domain someone's left: its tasks, their comments, and its events. */
  leave(domainId: string): void {
    for (const [id, task] of this.#current(KindName.TASK))
      if ((task as Task).domainId === domainId) this.drop(KindName.TASK, id)
    for (const [id, event] of this.#current(KindName.EVENT))
      if ((event as Event).domainId === domainId) this.drop(KindName.EVENT, id)
  }

  get records(): Records {
    return { ...this.#from, ...Object.fromEntries(this.#changed) }
  }

  /** What to keep and drop where the copy is stored. */
  get saved(): { put: StoredRecord[]; dropped: { kind: string; id: string }[] } {
    return { put: [...this.#written.values()], dropped: [...this.#dropped.values()] }
  }

  get changed(): boolean {
    return this.#changed.size > 0
  }
}

/** A record put or gone. One of a kind this build doesn't know, or can't read, is kept on the device as it came, for a build that can. */
const applyRecord = (
  change: RecordsChange,
  record: Exclude<FeedRecord, { type: FeedRecordType.SCOPE }>,
  unreadable: (kind: KindName, id: string) => void
): void => {
  if (!isKindName(record.kind)) {
    if (record.type === FeedRecordType.GONE) change.dropUnread(record.kind, record.id)
    else change.keepUnread(record.kind, record.id, record.value)
    return
  }
  if (record.type === FeedRecordType.GONE) return change.drop(record.kind, record.id)
  const value = readValue(record.kind, record.value)
  if (value !== undefined) return change.put(record.kind, record.id, value, record.value)
  unreadable(record.kind, record.id)
  change.unread(record.kind, record.id, record.value)
}

/** Applies a page of the feed; says which domains were joined, to fetch. */
export const applyFeed = (
  change: RecordsChange,
  records: readonly FeedRecord[],
  unreadable: (kind: KindName, id: string) => void
): string[] => {
  const joined: string[] = []
  for (const record of records) {
    if (record.type === FeedRecordType.SCOPE) {
      if (record.member) joined.push(record.domainId)
      else change.leave(record.domainId)
    } else applyRecord(change, record, unreadable)
  }
  return joined
}

const isKindName = (kind: string): kind is KindName => Object.values<string>(KindName).includes(kind)

/** The copy as it was kept: each record read again as its kind's; one that no longer reads is left to come again. */
export const recordsFrom = (stored: readonly StoredRecord[]): Records => {
  const change = new RecordsChange(NO_RECORDS)
  for (const { kind, id, value } of stored) {
    if (!isKindName(kind)) continue
    const read = readValue(kind, value)
    if (read !== undefined) change.put(kind, id, read, value)
  }
  return change.records
}
