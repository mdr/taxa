import type { OpAnswerBody, OpBody } from "@taxa/shared/api/ops"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import type { Logger } from "@taxa/shared/telemetry/log"
import { problemMessage } from "../../api/problem-message.ts"
import { LOG_CODES, type WebLogCode } from "../../telemetry/codes.ts"
import type { ReplicaStorage } from "../replica-storage.ts"
import { queuedKind } from "../kinds/client-kinds.ts"
import type { QueuedOp } from "./queued-op.ts"
import { MOST_FAILURES, SendOutcome, sendOutcomeOf } from "./send-outcome.ts"

export interface OutboxApi {
  op(body: OpBody): Promise<OpAnswerBody>
}

/** What the outbox tells the store. */
export interface OutboxHost {
  /** The queue changed: what's shown is worked out again. */
  changed(): void
  /** The server took an operation: the record as it answered, put in the copy as the operation leaves the outbox. */
  answered(op: QueuedOp, answer: OpAnswerBody): Promise<void>
  /** Time to try sending again. */
  wake(): void
  reached(): void
  unreachable(): void
  /** Something worth a passing word: "3 changes sent", or why a change was dropped. */
  notice(text: string): void
  /** Sending's stopped till they sign in or update; undefined when it can go again. */
  stopped(reason: SendOutcome.SIGNED_OUT | SendOutcome.TOO_OLD | undefined): void
}

interface Timers {
  set: (run: () => void, ms: number) => unknown
  clear: (timer: unknown) => void
}

const REAL_TIMERS: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
}

const FIRST_RETRY_MS = 2000
const LAST_RETRY_MS = 60_000

/** Strings anywhere in a request: the ids it names. */
const namedIn = (value: unknown): string[] => {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.flatMap(namedIn)
  if (value && typeof value === "object") return Object.values(value).flatMap(namedIn)
  return []
}

interface Waiting {
  resolve: (answer: OpAnswerBody) => void
  reject: (error: unknown) => void
}

const counted = (count: number): string => `${count} change${count === 1 ? "" : "s"}`

/**
 * The changes made on this device that the server hasn't answered, kept on
 * the device and sent one at a time, first in first out (docs/offline.md,
 * "The outbox" and "Retries"). Each is shown at once, from the queue; the
 * server's answer replaces it in the copy as it leaves.
 */
export class Outbox {
  readonly #api: OutboxApi
  readonly #storage: () => Promise<ReplicaStorage>
  readonly #logger: Logger<WebLogCode>
  readonly #host: OutboxHost
  readonly #timers: Timers
  #queue: readonly QueuedOp[] = []
  #seq = 0
  /** The operation being sent, which can't be cancelled. */
  #sending: string | undefined
  #retryMs = FIRST_RETRY_MS
  #retry: unknown
  readonly #waiting = new Map<string, Waiting>()
  /** Changes sent since the server was last found unreachable: said once the queue's empty. */
  #sentAfterAway = 0
  #away = false
  #stopped = false

  constructor(
    api: OutboxApi,
    storage: () => Promise<ReplicaStorage>,
    logger: Logger<WebLogCode>,
    host: OutboxHost,
    timers: Timers = REAL_TIMERS
  ) {
    this.#api = api
    this.#storage = storage
    this.#logger = logger
    this.#host = host
    this.#timers = timers
  }

  /** Everything queued, parked included, in order. */
  get queue(): readonly QueuedOp[] {
    return this.#queue
  }

  /** What was queued on an earlier visit. */
  async load(): Promise<void> {
    const kept = await (await this.#storage()).queued().catch((error: unknown) => {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't read the changes kept on this device", {
        error: String(error)
      })
      return []
    })
    if (kept.length === 0) return
    const queued = new Set(this.#queue.map(({ id }) => id))
    this.#queue = [...kept.filter(({ id }) => !queued.has(id)), ...this.#queue].sort((a, b) => a.seq - b.seq)
    this.#seq = Math.max(this.#seq, ...this.#queue.map(({ seq }) => seq))
    this.#host.changed()
  }

  /** Queues a change, after any it relies on that are queued; kept on the device before it's sent. */
  async add(op: Omit<QueuedOp, "seq" | "needs">): Promise<QueuedOp> {
    const made = new Set(this.#queue.filter(({ type, kind }) => this.#creates(kind, type)).map(({ record }) => record))
    const needs = [...new Set([op.record, ...namedIn(op.request)])].filter((id) => made.has(id))
    const queued: QueuedOp = { ...op, seq: ++this.#seq, needs }
    this.#queue = [...this.#queue, queued]
    this.#host.changed()
    await this.#keep(queued)
    return queued
  }

  #creates(kind: QueuedOp["kind"], type: string): boolean {
    return queuedKind(kind)?.creates(type) ?? false
  }

  /** The server's answer once it's taken the change; rejects if it's refused. Only while this page is open. */
  readonly answer = (id: string): Promise<OpAnswerBody> =>
    new Promise((resolve, reject) => {
      if (!this.#queue.some((op) => op.id === id)) reject(new Error("not queued"))
      else this.#waiting.set(id, { resolve, reject })
    })

  /** Takes back a change the server hasn't heard of: not being sent, and the last for its record. */
  readonly cancel = (id: string): boolean => {
    const op = this.#queue.find((each) => each.id === id)
    if (!op || op.parked || this.#sending === id) return false
    const later = this.#queue.filter(({ seq, record, parked }) => seq > op.seq && record === op.record && !parked)
    if (later.length > 0) return false
    void this.#remove(op, new Error("cancelled"))
    return true
  }

  /** Tries a parked change again. */
  readonly retry = (id: string): void => {
    void this.#replace(id, (op) => ({ ...op, parked: undefined, attempts: 0 }))
    this.#host.wake()
  }

  /** Throws away a parked change, and any that relied on it. */
  readonly discard = (id: string): void => {
    for (const op of this.#queue.filter((each) => each.id === id || each.needs.includes(this.#recordOf(id))))
      void this.#remove(op, new Error("discarded"))
  }

  #recordOf(id: string): string {
    return this.#queue.find((op) => op.id === id)?.record ?? ""
  }

  /** Sending can go again: they've signed in, or updated. */
  readonly resume = (): void => {
    if (!this.#stopped) return
    this.#stopped = false
    this.#host.stopped(undefined)
  }

  /**
   * Sends what's queued, one at a time, till it's all answered or the server
   * can't be reached; true if nothing's left to send but what's parked.
   */
  async send(): Promise<boolean> {
    for (;;) {
      const op = this.#queue.find(({ parked }) => !parked)
      if (!op) return this.#drained()
      if (this.#stopped) return false
      if (!(await this.#sendOne(op))) return false
    }
  }

  #drained(): boolean {
    this.#retryMs = FIRST_RETRY_MS
    if (this.#sentAfterAway > 0) this.#host.notice(`${counted(this.#sentAfterAway)} sent`)
    this.#sentAfterAway = 0
    return true
  }

  /** Whether to go on to the next. */
  async #sendOne(op: QueuedOp): Promise<boolean> {
    const kind = queuedKind(op.kind)
    this.#sending = op.id
    try {
      const answer = await this.#api.op({
        id: op.id,
        kind: op.kind,
        type: op.type,
        record: kind?.sentRecord(op.record) ?? op.record,
        request: op.request,
        seen: op.seen,
        madeAt: new Date(op.madeAt).toISOString()
      })
      this.#host.reached()
      if (this.#away) this.#sentAfterAway++
      await this.#host.answered(op, answer)
      await this.#forget(op)
      this.#waiting.get(op.id)?.resolve(answer)
      this.#waiting.delete(op.id)
      return true
    } catch (error) {
      return await this.#refused(op, error)
    } finally {
      this.#sending = undefined
    }
  }

  async #refused(op: QueuedOp, error: unknown): Promise<boolean> {
    const outcome = sendOutcomeOf(error)
    this.#logger.warn(LOG_CODES.sync.opRefused, "a queued change wasn't taken", {
      kind: op.kind,
      type: op.type,
      outcome,
      problem: error instanceof TaxaApiError ? error.problem.type : String(error)
    })
    switch (outcome) {
      case SendOutcome.UNREACHABLE:
        this.#away = true
        this.#host.unreachable()
        this.#later()
        return false
      case SendOutcome.FAILED:
        if (op.attempts + 1 >= MOST_FAILURES) {
          await this.#park(op, error)
          return true
        }
        await this.#replace(op.id, (each) => ({ ...each, attempts: each.attempts + 1 }))
        this.#later()
        return false
      case SendOutcome.SIGNED_OUT:
      case SendOutcome.TOO_OLD:
        this.#stopped = true
        this.#host.stopped(outcome)
        return false
      case SendOutcome.MOOT:
        this.#host.notice(problemMessage(error))
        await this.#remove(op, error)
        return true
      case SendOutcome.PARK:
        await this.#park(op, error)
        return true
    }
  }

  /** Tries again in a while, waiting twice as long each time, up to a minute. */
  #later(): void {
    this.#timers.clear(this.#retry)
    this.#retry = this.#timers.set(() => this.#host.wake(), this.#retryMs)
    this.#retryMs = Math.min(this.#retryMs * 2, LAST_RETRY_MS)
  }

  /** Parks a change, and every later one relying on what it would have made. */
  async #park(op: QueuedOp, error: unknown): Promise<void> {
    const parked = {
      type: error instanceof TaxaApiError ? error.problem.type : undefined,
      message: problemMessage(error),
      at: op.madeAt
    }
    const relying = this.#creates(op.kind, op.type) ? op.record : undefined
    for (const each of this.#queue)
      if (each.id === op.id || (relying !== undefined && each.needs.includes(relying)))
        await this.#replace(each.id, (queued) => ({ ...queued, parked }))
    this.#waiting.get(op.id)?.reject(error)
    this.#waiting.delete(op.id)
  }

  #replace(id: string, change: (op: QueuedOp) => QueuedOp): Promise<void> {
    let changed: QueuedOp | undefined
    this.#queue = this.#queue.map((op) => (op.id === id ? (changed = change(op)) : op))
    this.#host.changed()
    return changed ? this.#keep(changed) : Promise.resolve()
  }

  /** An answered change, gone from the queue; the store's kept it, with its record, already. */
  #forget(op: QueuedOp): Promise<void> {
    this.#queue = this.#queue.filter(({ id }) => id !== op.id)
    this.#host.changed()
    return Promise.resolve()
  }

  async #remove(op: QueuedOp, error: unknown): Promise<void> {
    this.#queue = this.#queue.filter(({ id }) => id !== op.id)
    this.#host.changed()
    this.#waiting.get(op.id)?.reject(error)
    this.#waiting.delete(op.id)
    try {
      await (await this.#storage()).answered(op.seq, undefined)
    } catch (failed) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't drop a change kept on this device", { error: String(failed) })
    }
  }

  async #keep(op: QueuedOp): Promise<void> {
    try {
      await (await this.#storage()).queue(op)
    } catch (error) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep a change on this device", { error: String(error) })
    }
  }
}
