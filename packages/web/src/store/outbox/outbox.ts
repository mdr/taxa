import type { OpAnswerBody, OpBody } from "@taxa/shared/api/ops"
import { ProblemType } from "@taxa/shared/api/problem"
import { CoreOp, isOp } from "@taxa/shared/kinds/kind"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import type { Logger } from "@taxa/shared/telemetry/log"
import { problemMessage } from "../../api/problem-message.ts"
import { LOG_CODES, type WebLogCode } from "../../telemetry/codes.ts"
import { Claim, NO_STORAGE, type ReplicaStorage } from "../replica-storage.ts"
import { queuedKind } from "../kinds/client-kinds.ts"
import { dependsOn, type QueuedOp } from "./queued-op.ts"
import { GONE, hasText, holdsWriting, opText } from "./queued-op-text.ts"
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

/** The text a change started from, field by field: what the server merges from. None for an undo, which merges nothing. */
const textBase = ({ changes, type, base }: QueuedOp): Record<string, string> | undefined => {
  if (isOp(type, CoreOp.UNDO)) return undefined
  const text = Object.entries(changes).flatMap(([field, { from, to }]) =>
    typeof to === "string" ? [[field, base?.[field] ?? (typeof from === "string" ? from : "")] as const] : []
  )
  return text.length > 0 ? Object.fromEntries(text) : undefined
}

/** A change that's parked, with why: what's waiting on its answer won't get one till it's tried again. */
class ParkedError extends Error {
  readonly type: ProblemType | undefined

  constructor(type: ProblemType | undefined, message: string) {
    super(message)
    this.type = type
  }
}

/** The same changes, in the same order and state: nothing to show again. */
const sameQueue = (a: readonly QueuedOp[], b: readonly QueuedOp[]): boolean =>
  a.length === b.length &&
  a.every(
    (op, index) =>
      op.id === b[index]?.id && op.attempts === b[index].attempts && op.parked?.message === b[index].parked?.message
  )

/** A record gone, for a change with nothing in it worth keeping (a tick, an undo): moot, not parked. */
const goneFor = (op: QueuedOp, error: unknown): boolean =>
  error instanceof TaxaApiError && error.fromTaxa && error.problem.type === ProblemType.NOT_FOUND && !holdsWriting(op)

const outcomeFor = (op: QueuedOp, error: unknown): SendOutcome => {
  if (goneFor(op, error)) return SendOutcome.MOOT
  const outcome = sendOutcomeOf(error)
  // A comment with a tick someone else made first: the tick's moot, what was written isn't.
  return outcome === SendOutcome.MOOT && hasText(op) ? SendOutcome.PARK : outcome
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
  /** Whoever's waiting for each change's answer. */
  readonly #waiting = new Map<string, Waiting[]>()
  /** Changes sent since the server was last found unreachable: said once the queue's empty. */
  #sentAfterAway = 0
  #away = false
  #stopped = false
  /** Changes being kept as they're added: not yet on the device for other tabs to see. */
  readonly #adding = new Set<string>()
  /** Changes this tab has sent, taken back or discarded: not taken in again from the device while it catches up. */
  readonly #gone = new Set<string>()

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

  /**
   * The queue as it's kept on the device, which other tabs share: what they
   * queued is taken in, and what they've sent or taken back is let go. Read
   * as the page starts, and before each catch-up.
   */
  async load(): Promise<void> {
    const storage = await this.#storage()
    if (storage === NO_STORAGE) return
    let kept: QueuedOp[]
    try {
      kept = await storage.queued()
    } catch (error) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't read the changes kept on this device", {
        error: String(error)
      })
      return
    }
    const stored = new Map(kept.filter(({ id }) => !this.#gone.has(id)).map((op) => [op.id, op]))
    // Being added or sent here, they're this tab's to settle.
    const ours = this.#queue.filter(({ id }) => this.#adding.has(id) || this.#sending === id)
    for (const op of this.#queue)
      if (!stored.has(op.id) && !ours.includes(op))
        this.#settle(op.id, (waiting) => waiting.reject(new Error("sent or taken back in another tab")))
    for (const op of ours) stored.set(op.id, op)
    // Parked in another tab: whoever waits here is told.
    for (const op of stored.values())
      if (op.parked)
        this.#settle(op.id, (waiting) => waiting.reject(new ParkedError(op.parked?.type, op.parked?.message ?? "")))
    const next = [...stored.values()].sort((a, b) => a.seq - b.seq)
    if (sameQueue(next, this.#queue)) return
    this.#queue = next
    this.#seq = Math.max(this.#seq, ...next.map(({ seq }) => seq))
    this.#host.changed()
  }

  /** Queues a change, after any it relies on that are queued; kept on the device before it's sent. */
  async add(op: Omit<QueuedOp, "seq" | "needs">): Promise<QueuedOp> {
    const made = new Set(this.#queue.filter(({ type, kind }) => this.#creates(kind, type)).map(({ record }) => record))
    const needs = [...new Set([op.record, ...namedIn(op.request)])].filter((id) => made.has(id))
    const queued: QueuedOp = { ...op, seq: this.#nextSeq(), needs }
    this.#queue = [...this.#queue, queued]
    this.#adding.add(queued.id)
    this.#host.changed()
    try {
      queued.seq = await (await this.#storage()).queue(queued)
      this.#seq = Math.max(this.#seq, queued.seq)
    } catch (error) {
      // Not kept, so not made: it'd be lost with the page, while it looked safe.
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep a change on this device", { error: String(error) })
      this.#queue = this.#queue.filter(({ id }) => id !== queued.id)
      this.#host.changed()
      throw error
    } finally {
      this.#adding.delete(queued.id)
    }
    return queued
  }

  /**
   * The next place in the queue: from the clock, in microseconds, so places
   * from two tabs interleave by when they were made, and still each one on
   * from the last here if the clock's gone back.
   */
  #nextSeq(): number {
    this.#seq = Math.max(Date.now() * 1000, this.#seq + 1)
    return this.#seq
  }

  #creates(kind: QueuedOp["kind"], type: string): boolean {
    return queuedKind(kind)?.creates(type) ?? false
  }

  /** The server's answer once it's taken the change; rejects if it's refused. Only while this page is open. */
  readonly answer = (id: string): Promise<OpAnswerBody> =>
    new Promise((resolve, reject) => {
      const op = this.#queue.find((each) => each.id === id)
      if (!op) reject(new Error("not queued"))
      else if (op.parked) reject(new ParkedError(op.parked.type, op.parked.message))
      else this.#waiting.set(id, [...(this.#waiting.get(id) ?? []), { resolve, reject }])
    })

  /**
   * Takes back a change the server hasn't heard of: not being sent, and
   * nothing after it changing the same record or relying on it. The change
   * taken back, or undefined if it can't be.
   */
  readonly cancel = async (id: string): Promise<QueuedOp | undefined> => {
    const op = this.#queue.find((each) => each.id === id)
    if (!op || op.parked || this.#sending === id) return undefined
    if (this.#queue.some((later) => dependsOn(later, op))) return undefined
    // Checked again where it's kept, in one step with taking it back: another tab may be sending it, or have queued after it.
    const taken = await (await this.#storage()).takeBack(op).catch(() => false)
    if (!taken || !this.#queue.some((each) => each.id === id)) return undefined
    await this.#remove(op, new Error("cancelled"))
    return op
  }

  /** Tries a parked change again, and, if it would make something, those parked for relying on it. */
  readonly retry = (id: string): void => {
    const op = this.#queue.find((each) => each.id === id)
    if (!op) return
    const made = this.#creates(op.kind, op.type) ? op.record : undefined
    for (const each of this.#queue.filter(
      (other) => other.id === id || (made !== undefined && other.parked && other.needs.includes(made))
    ))
      void this.#replace(each.id, (queued) => ({ ...queued, parked: undefined, attempts: 0 }))
    this.#host.wake()
  }

  /** Throws away a parked change, and, if it would have made something, any that relied on that. */
  readonly discard = (id: string): void => {
    const op = this.#queue.find((each) => each.id === id)
    if (!op) return
    const made = this.#creates(op.kind, op.type) ? op.record : undefined
    for (const each of this.#queue.filter(
      (other) => other.id === id || (made !== undefined && other.needs.includes(made))
    ))
      void this.#remove(each, new Error("discarded"))
  }

  /** Sending can go again: they've signed in, or updated. */
  readonly resume = (): void => {
    // What stopped it is still said till a change gets through.
    this.#stopped = false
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
    this.#away = false
    return true
  }

  /** Whether to go on to the next. */
  async #sendOne(op: QueuedOp): Promise<boolean> {
    const kind = queuedKind(op.kind)
    // Another tab may have sent it, or taken it back, since it was read; claimed, it can't be taken back now.
    const claimed = await this.#claimed(op.id)
    // Not marked as perhaps sent, it isn't sent: it could be taken back after the server's kept it.
    if (claimed === undefined) {
      this.#later()
      return false
    }
    if (claimed === Claim.GONE) {
      this.#let(op.id, new Error("sent or taken back in another tab"))
      return true
    }
    // Another tab's kept one before it: read again, so that goes first; or, if it's still not seen here, later.
    if (claimed === Claim.BEHIND) {
      await this.load()
      if (this.#queue.find(({ parked }) => !parked)?.id !== op.id) return true
      this.#later()
      return false
    }
    // Taken back here meanwhile: sending's left to go on to the next.
    if (!this.#queue.some(({ id }) => id === op.id)) return true
    this.#sending = op.id
    try {
      const answer = await this.#api.op({
        id: op.id,
        kind: op.kind,
        type: op.type,
        record: kind?.sentRecord(op.record) ?? op.record,
        request: op.request,
        seen: op.seen,
        madeAt: new Date(op.madeAt).toISOString(),
        base: textBase(op),
        person: (await this.#storage()).owner
      })
      this.#host.reached()
      this.#host.stopped(undefined)
      if (this.#away) this.#sentAfterAway++
      // Out of the queue as its answer goes into the copy, in one step, so what's shown doesn't apply it twice.
      this.#gone.add(op.id)
      this.#queue = this.#queue.filter(({ id }) => id !== op.id)
      await this.#host.answered(op, answer)
      this.#settle(op.id, (waiting) => waiting.resolve(answer))
      return true
    } catch (error) {
      // Still marked as perhaps sent, even if the network failed: the server may have kept it before the answer was lost.
      return await this.#refused(op, error)
    } finally {
      this.#sending = undefined
    }
  }

  async #refused(op: QueuedOp, error: unknown): Promise<boolean> {
    const outcome = outcomeFor(op, error)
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
        this.#host.notice(
          goneFor(op, error) ? `${opText(op, undefined)} wasn't sent: it's ${GONE}` : problemMessage(error)
        )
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
      if (each.id === op.id || (relying !== undefined && each.needs.includes(relying))) {
        await this.#replace(each.id, (queued) => ({ ...queued, parked }))
        this.#settle(each.id, (waiting) =>
          waiting.reject(each.id === op.id ? error : new ParkedError(parked.type, parked.message))
        )
      }
  }

  /** Tells everyone waiting for a change's answer, once. */
  #settle(id: string, tell: (waiting: Waiting) => void): void {
    for (const waiting of this.#waiting.get(id) ?? []) tell(waiting)
    this.#waiting.delete(id)
  }

  /** A change tried or parked, kept so; let go if another tab's sent or taken it back meanwhile. */
  async #replace(id: string, change: (op: QueuedOp) => QueuedOp): Promise<void> {
    let changed: QueuedOp | undefined
    this.#queue = this.#queue.map((op) => (op.id === id ? (changed = change(op)) : op))
    this.#host.changed()
    if (!changed) return
    try {
      if (!(await (await this.#storage()).requeue(changed)))
        this.#let(id, new Error("sent or taken back in another tab"))
    } catch (error) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep a change on this device", { error: String(error) })
    }
  }

  /** Whether it's marked as being sent, or undefined if it couldn't be marked (the database failed). */
  async #claimed(id: string): Promise<Claim | undefined> {
    try {
      return await (await this.#storage()).claim(id)
    } catch (error) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't mark a change as being sent", { error: String(error) })
      return undefined
    }
  }

  /** Lets go of a change another tab's dealt with: out of the queue here, and whoever waits on it told. */
  #let(id: string, error: Error): void {
    this.#gone.add(id)
    this.#queue = this.#queue.filter((op) => op.id !== id)
    this.#host.changed()
    this.#settle(id, (waiting) => waiting.reject(error))
  }

  async #remove(op: QueuedOp, error: unknown): Promise<void> {
    this.#gone.add(op.id)
    this.#queue = this.#queue.filter(({ id }) => id !== op.id)
    this.#host.changed()
    this.#settle(op.id, (waiting) => waiting.reject(error))
    try {
      await (await this.#storage()).answered(op.id, undefined, { made: false })
    } catch (failed) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't drop a change kept on this device", { error: String(failed) })
    }
  }
}
