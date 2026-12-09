import type { ActivityType, FieldChange } from "@taxa/shared/activity/activity"
import { FeedRecordType, type FeedPage, type SnapshotPage } from "@taxa/shared/api/changes"
import type { OpAnswerBody } from "@taxa/shared/api/ops"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import type { Domain } from "@taxa/shared/domains/domain"
import { uuidv7 } from "@taxa/shared/ids"
import { CoreOp, isOp, type KindName } from "@taxa/shared/kinds/kind"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import { realClock, type Clock } from "@taxa/shared/clock"
import type { Logger } from "@taxa/shared/telemetry/log"
import type { Instant } from "@taxa/shared/units"
import type { LocalContext, Person } from "./kinds/client-kind.ts"
import { queuedKind, shownWith, type QueuedKind } from "./kinds/client-kinds.ts"
import { Outbox, type OutboxApi, type OutboxHost } from "./outbox/outbox.ts"
import { newOp } from "./outbox/new-op.ts"
import { ownChanges } from "../tasks/changes/own-changes.ts"
import type { QueuedOp } from "./outbox/queued-op.ts"
import type { SendOutcome } from "./outbox/send-outcome.ts"
import { AbstractService } from "../services/abstract-service.ts"
import { LOG_CODES, type WebLogCode } from "../telemetry/codes.ts"
import type { Connection } from "./connection.ts"
import { NO_STORAGE, type Position, type ReplicaStorage } from "./replica-storage.ts"
import { Settling } from "./settling.ts"
import { applyFeed, NO_RECORDS, recordsFrom, RecordsChange, type KindValues, type Records } from "./store-records.ts"

/** What the store asks of the API. */
export interface StoreApi extends OutboxApi {
  changes(since: number, feedId?: string): Promise<FeedPage>
  snapshot(page?: { kind?: KindName; after?: string; domain?: string }): Promise<SnapshotPage>
}

export interface StoreState {
  /** Every record its person can see, by kind, as shown: with the changes queued here applied. None until the first copy is in. */
  records: Records | undefined
  /** When it last caught up with the server, this visit. */
  caughtUpAt: Instant | undefined
  /** The changes made here not yet answered, parked ones included, in order. */
  queue: readonly QueuedOp[]
  /** Why sending's stopped, till they sign in or update. */
  stopped: SendOutcome.SIGNED_OUT | SendOutcome.TOO_OLD | undefined
  /** A passing word: "3 changes sent", or why one was dropped. */
  notice: string | undefined
}

/** A change made: the operation's id, the record as it's now shown, and what it changed. */
export interface Made<K extends KindName> {
  id: string
  value: KindValues[K]
  changes: Record<string, FieldChange>
  /** What the activity log calls it. */
  activity: ActivityType | undefined
}

/** How pages make changes: through the store. */
export type StoreChanges = Pick<StoreService, "change" | "answer">

/** What else a change can say. */
export interface ChangeOptions {
  /** For an undo of a change still queued: that change, so taking it back can be shown. */
  undoes?: LoggedChange
  /** The request says what it means already, as a queued one does: see `ClientKind.said`. */
  said?: boolean
  /** Text fields as the writer had them when they began: what the change is merged from. */
  base?: Record<string, string>
}

const isCursorTooOld = (error: unknown): boolean =>
  error instanceof TaxaApiError && error.problem.type === ProblemType.CURSOR_TOO_OLD

/** Refused here for what's changed or gone since: the server may know more, and can say who. */
const isConflict = (error: unknown): boolean =>
  error instanceof TaxaApiError &&
  (error.problem.type === ProblemType.VERSION_CONFLICT || error.problem.type === ProblemType.NOT_FOUND)

/**
 * The page's copy of everything its person can see (docs/offline.md,
 * section 5). It starts from a snapshot and keeps up by reading the feed
 * from where it got to, whenever it's told something changed. Pages read
 * it; what they change goes to the API, and comes back through `put` and the
 * feed. It's kept on the device as it goes, so the next visit starts
 * from there, with or without a server.
 */
export class StoreService extends AbstractService<StoreState> implements OutboxHost {
  readonly #api: StoreApi
  readonly #logger: Logger<WebLogCode>
  readonly #storage: () => Promise<ReplicaStorage>
  readonly #connection: Pick<Connection, "reached" | "unreachable"> | undefined
  #cursor = 0
  #feedId: string | undefined
  #pulling: Promise<void> | undefined
  #pullAgain = false
  /** What the server last said: the copy before what's queued here. */
  #replica: Records | undefined
  readonly #settling = new Settling()
  #people: Omit<LocalContext, "records"> | undefined
  /** A page of the feed couldn't be kept on the device: nothing more is, till the whole copy's kept again. */
  #copyBroken = false
  /** Where the copy on the device was when this tab last read or wrote it: each write expects to find it there. */
  #kept: Position | undefined
  /** How many times it's been read: a write begun before the last reading is of a copy since thrown away. */
  #readings = 0
  /** Another tab's moved the copy on the device past this one: nothing's written till it's read again. */
  #behind = false
  /** Writes to the copy on the device, one at a time, so each expects it where the last left it. */
  #writes: Promise<unknown> = Promise.resolve()
  readonly #outbox: Outbox
  readonly #build: string

  readonly #clock: Clock

  constructor(
    api: StoreApi,
    logger: Logger<WebLogCode>,
    storage: () => Promise<ReplicaStorage> = async () => NO_STORAGE,
    connection?: Pick<Connection, "reached" | "unreachable">,
    build = "dev",
    timers?: ConstructorParameters<typeof Outbox>[4],
    clock: Clock = realClock
  ) {
    super({ records: undefined, caughtUpAt: undefined, queue: [], stopped: undefined, notice: undefined })
    this.#api = api
    this.#logger = logger
    this.#storage = storage
    this.#connection = connection
    this.#build = build
    this.#clock = clock
    this.#outbox = new Outbox(api, storage, logger, this, timers)
  }

  /** Who's making changes here, and their domains: what applying a change on the device needs. */
  /** Who's making changes here, once known. */
  readonly myId = (): string | undefined => this.#people?.me.actor.user.id

  readonly know = (me: Person, domains: readonly Domain[]): void => {
    this.#people = { me, domains }
    this.#show()
  }

  /**
   * Makes a change: applied to what's shown at once, by the kind's own rules,
   * queued on the device, and sent when the server can be reached. Refused
   * here as the server would refuse it, it rejects with the server's problem.
   */
  readonly change = async <K extends KindName>(
    kind: K,
    type: string,
    record: string,
    request: unknown,
    { undoes, said, base }: ChangeOptions = {}
  ): Promise<Made<K>> => {
    const queued = queuedKind(kind)
    const people = this.#people
    // An undo of a change only the server knows (made elsewhere, or before this page) can't be shown till it's done.
    const unknowable = isOp(type, CoreOp.UNDO) && undoes === undefined
    // With nowhere on the device to keep it, a queued change would go with the page: it's sent, or refused, now.
    const unkept = (await this.#storage()) === NO_STORAGE
    if (!queued || !people || !queued.offline(type) || unknowable || unkept)
      return this.#sendNow(kind, type, record, request, queued)
    let made: ReturnType<typeof newOp>
    try {
      made = newOp(
        queued,
        { kind, type, record, request, undoes, said, base },
        { ...people, records: this.state.records ?? NO_RECORDS },
        { now: this.#clock.now(), seen: this.#replica?.[kind].get(record)?.version, build: this.#build }
      )
    } catch (error) {
      if (!isOp(type, CoreOp.UNDO) || !isConflict(error)) throw error
      // Only the server knows who changed it since, to say so: asked if it can be reached.
      return await this.#sendNow(kind, type, record, request, queued).catch((sent: unknown) => {
        throw sent instanceof TaxaApiError ? sent : error
      })
    }
    // Shown at the version the server will give it, so it's not taken for a change made elsewhere.
    ownChanges.note(made.value)
    await this.#outbox.add(made.op)
    void this.pull()
    return { id: made.op.id, value: made.value as KindValues[K], changes: made.changes, activity: made.activity }
  }

  /** A change that needs a connection: sent now, its answer put in the copy. */
  async #sendNow<K extends KindName>(
    kind: K,
    type: string,
    record: string,
    request: unknown,
    queued: QueuedKind | undefined
  ): Promise<Made<K>> {
    const id = uuidv7(this.#clock.now())
    const answer = await this.#api.op({ id, kind, type, record: queued?.sentRecord(record) ?? record, request })
    const recordId =
      queued && this.#people ? queued.idOf(answer.record, { ...this.#people, records: NO_RECORDS }) : record
    this.#putAnswer(kind, recordId, answer.record)
    return { id, value: answer.record as KindValues[K], changes: answer.changes, activity: queued?.activity(type) }
  }

  /** The server's answer once it's taken a queued change; rejects if it's refused. */
  readonly answer = (id: string): Promise<OpAnswerBody> => this.#outbox.answer(id)
  /** How many changes haven't been sent, here or kept by other tabs: "some" if what's kept can't be read to count them. */
  readonly unsent = async (): Promise<number | "some"> => {
    const kept = await (
      await this.#storage()
    )
      .queued()
      .then((queued) => queued.length)
      .catch(() => undefined)
    return kept === undefined ? "some" : Math.max(kept, this.state.queue.length)
  }

  /** Takes back a queued change the server hasn't heard of, if it can: see `Outbox.cancel`. */
  readonly cancel = (id: string): Promise<QueuedOp | undefined> => this.#outbox.cancel(id)

  /** Queues again a change taken back before it was sent, as it was asked: a redo of it. */
  readonly again = <K extends KindName>(taken: QueuedOp): Promise<Made<K>> =>
    this.change(taken.kind as K, taken.type, taken.record, taken.request, { said: true, undoes: taken.undoes })
  readonly retry = (id: string): void => this.#outbox.retry(id)
  readonly discard = (id: string): void => this.#outbox.discard(id)
  readonly dismissNotice = (): void => this.setState({ notice: undefined })

  /** They've signed in again, or updated: sending can go on. */
  readonly resume = (): void => {
    this.#outbox.resume()
    void this.pull()
  }

  // What the outbox tells the store.

  readonly changed = (): void => this.#show()

  readonly answered = async (op: QueuedOp, answer: OpAnswerBody): Promise<void> => {
    this.#settling.answered(op.id, this.state.records)
    const queued = queuedKind(op.kind)
    const id = queued && this.#people ? queued.idOf(answer.record, { ...this.#people, records: NO_RECORDS }) : op.record
    // A change to a record the copy no longer has: it's gone since (the feed said so), and the answer mustn't bring it back.
    const held = queued?.creates(op.type) === true || this.#replica?.[op.kind].has(id) === true
    const change = held ? this.#putAnswer(op.kind, id, answer.record) : undefined
    // The operation's left the queue: shown again even if the copy had this version already.
    if (!change) this.#show()
    try {
      await (await this.#storage()).answered(op.id, change?.saved.put[0], { made: queued?.creates(op.type) === true })
    } catch (error) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep an answer on this device", { error: String(error) })
    }
  }

  readonly wake = (): void => void this.pull()
  readonly reached = (): void => this.#connection?.reached()
  readonly unreachable = (): void => this.#connection?.unreachable()
  readonly notice = (text: string): void => this.setState({ notice: text })
  readonly stopped = (reason: StoreState["stopped"]): void => {
    if (this.state.stopped !== reason) this.setState({ stopped: reason })
  }

  /** What's shown, worked out again: the server's copy, with what's queued here applied over it. */
  #show(): void {
    const queue = this.#outbox.queue
    const records =
      this.#replica && this.#people
        ? shownWith(
            this.#settling.over(this.#replica),
            queue,
            this.#people,
            (op, refusal) =>
              this.#logger.info(LOG_CODES.sync.unshown, "a queued change can't be shown here", {
                kind: op.kind,
                type: op.type,
                problem: refusal.type
              }),
            this.#settling.effected
          )
        : this.#replica
    this.setState({ records, queue })
  }

  /** Sets what the server last said and shows it. */
  #setReplica(records: Records): void {
    this.#replica = records
    this.#show()
  }

  /**
   * Brings the copy up to date: the first time from what was kept on the
   * device, or else from a snapshot; after that, from the feed. One at a time.
   */
  readonly pull = (): Promise<void> => {
    if (this.#pulling) {
      this.#pullAgain = true
      return this.#pulling
    }
    this.#pulling = (async () => {
      try {
        do {
          this.#pullAgain = false
          await this.#bringUpToDate()
        } while (this.#askedAgain())
      } finally {
        this.#pulling = undefined
      }
    })()
    return this.#pulling
  }

  /** Throws the copy away and copies everything again, as if new: for when it seems wrong. */
  readonly copyAgain = async (): Promise<void> => {
    await this.#pulling
    this.#feedId = undefined
    await this.pull()
  }

  /** Whether it was asked to pull again while pulling: what changed meanwhile may not be in. */
  #askedAgain(): boolean {
    return this.#pullAgain
  }

  /** Shows a record the API has just answered with, unless the copy has a newer version already. */
  readonly put = <K extends KindName>(kind: K, id: string, value: KindValues[K]): void => {
    const change = this.#putAnswer(kind, id, value)
    if (change) void this.#keep(change)
  }

  /** An answer in the copy, read as its kind's, unless the copy has a newer version; what changed, if anything. */
  #putAnswer(kind: KindName, id: string, value: unknown): RecordsChange | undefined {
    if (!this.#replica) return undefined
    const change = new RecordsChange(this.#replica)
    applyFeed(change, [{ type: FeedRecordType.PUT, kind, id, value }], this.#unreadable)
    if (!change.changed) return undefined
    this.#setReplica(change.records)
    return change
  }

  async #bringUpToDate(): Promise<void> {
    if (!this.#replica || this.#behind) await this.#loadKept()
    // What other tabs have queued, sent or taken back since.
    else await this.#outbox.load()
    try {
      // Changes made here first: they exist nowhere else. Till they're all in, the feed would only show them undone.
      if (!(await this.#outbox.send())) return
      // A page that couldn't be kept leaves the copy on the device behind its cursor: it's copied whole again.
      if (this.#feedId === undefined || this.#copyBroken) await this.#copyEverything()
      else await this.#readFeed()
      // Effects held till now are let go: what's shown is the server's copy again.
      if (this.#settling.caughtUp()) this.#show()
      this.#connection?.reached()
      this.setState({ caughtUpAt: this.#clock.now() })
    } catch (error) {
      // No answer at all, or not Taxa's: the server can't be reached.
      if (!(error instanceof TaxaApiError) || !error.fromTaxa) this.#connection?.unreachable()
      if (!isCursorTooOld(error)) {
        this.#logger.warn(LOG_CODES.sync.pullFailed, "couldn't bring the copy up to date", {
          problem: error instanceof TaxaApiError ? error.problem.type : String(error)
        })
        return
      }
      this.#logger.info(LOG_CODES.sync.startedAgain, "the feed can't go on from here: copying everything again")
      await this.#copyEverything()
    }
  }

  /** What was kept on the device, shown at once, with or without a server. */
  async #loadKept(): Promise<void> {
    this.#behind = false
    const storage = await this.#storage()
    const kept = await storage.load().catch((error: unknown) => {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't read the copy kept on this device", { error: String(error) })
      return undefined
    })
    await this.#outbox.load()
    if (!kept) {
      // None, or it's been cleared, or can't be read: everything's copied, over whatever's there now.
      this.#feedId = undefined
      this.#kept = await storage.position().catch(() => undefined)
      this.#readings++
      return
    }
    this.#readings++
    this.#kept = { feedId: kept.feedId, cursor: kept.cursor }
    this.#cursor = kept.cursor
    this.#feedId = kept.feedId
    this.#setReplica(recordsFrom(kept.records))
    this.#logger.info(LOG_CODES.sync.loaded, "showing the copy kept on this device", { records: kept.records.length })
  }

  /** Keeps what changed on the device, with the cursor it brings the copy to. Not kept, it's fetched again next time. */
  async #keep(change: RecordsChange): Promise<void> {
    // Once a page wasn't kept, none after it is, or the cursor kept would say more's kept than is.
    if (this.#feedId === undefined || this.#copyBroken) return
    const at = { feedId: this.#feedId, cursor: this.#cursor }
    const reading = this.#readings
    const storage = await this.#storage()
    try {
      await this.#written(at, reading, (from) => storage.save({ ...change.saved, ...at }, from))
    } catch (error) {
      this.#copyBroken = true
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep the copy on this device", { error: String(error) })
    }
  }

  /**
   * A write to the copy on the device, made only if it's still where this
   * tab last found it, which then moves on to `at`. Whether it was made:
   * if not, another tab's moved the copy on, and what this one read since is
   * thrown away and read again from there, or it would wind the cursor back
   * past what that tab kept.
   */
  #written(at: Position, reading: number, write: (from: Position | undefined) => Promise<boolean>): Promise<boolean> {
    const done = this.#writes.then(async () => {
      if (this.#behind || reading !== this.#readings) return false
      if (await write(this.#kept)) {
        this.#kept = at
        return true
      }
      this.#behind = true
      this.#pullAgain = true
      this.#logger.info(LOG_CODES.sync.behind, "another tab moved the copy on: reading it again")
      return false
    })
    this.#writes = done.catch(() => undefined)
    return done
  }

  async #readFeed(): Promise<void> {
    for (;;) {
      if (this.#behind) return
      const page = await this.#api.changes(this.#cursor, this.#feedId)
      const change = new RecordsChange(this.#replica ?? NO_RECORDS)
      const joined = applyFeed(change, page.records, this.#unreadable)
      if (change.changed) this.#setReplica(change.records)
      if (joined.length > 0) await this.#joinedOn(change, joined, page.cursor)
      else {
        const moved = page.cursor !== this.#cursor
        this.#cursor = page.cursor
        if (change.changed || moved) await this.#keep(change)
      }
      if (!page.more) return
    }
  }

  /** A page that joined domains: kept, then the domains copied, then the cursor moved past it. */
  async #joinedOn(change: RecordsChange, joined: readonly string[], cursor: number): Promise<void> {
    // The page kept first, at the cursor before it, so what's left and joined again isn't then dropped from the device.
    if (change.changed) await this.#keep(change)
    // Copied before the cursor's kept past where it was joined, or a failure would leave its records out for good.
    for (const domain of joined) await this.#copyDomain(domain)
    this.#cursor = cursor
    await this.#keep(new RecordsChange(this.#replica ?? NO_RECORDS))
  }

  /** Every page of a snapshot, and the first page's cursor and feed. */
  async #snapshot(domain?: string): Promise<{ pages: SnapshotPage[]; first: SnapshotPage }> {
    const first = await this.#api.snapshot(domain === undefined ? {} : { domain })
    const pages = [first]
    let next = first.next
    while (next) {
      const page = await this.#api.snapshot({ ...next, ...(domain !== undefined && { domain }) })
      pages.push(page)
      next = page.next
    }
    return { pages, first }
  }

  async #copyEverything(): Promise<void> {
    const { pages, first } = await this.#snapshot()
    const change = new RecordsChange(NO_RECORDS)
    applyFeed(
      change,
      pages.flatMap(({ records }) => records),
      this.#unreadable
    )
    this.#cursor = first.cursor
    this.#feedId = first.feedId
    this.#setReplica(change.records)
    this.#logger.info(LOG_CODES.sync.copied, "copied everything", {
      records: pages.reduce((count, { records }) => count + records.length, 0)
    })
    const at = { feedId: first.feedId, cursor: first.cursor }
    const storage = await this.#storage()
    try {
      if (
        await this.#written(at, this.#readings, (from) => storage.replace({ records: change.saved.put, ...at }, from))
      )
        this.#copyBroken = false
    } catch (error) {
      this.#copyBroken = true
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep the copy on this device", { error: String(error) })
    }
    // Anything changed while it was paging comes again from the feed.
    await this.#readFeed()
  }

  /** A domain just joined: its records from before the cursor aren't in the feed. */
  async #copyDomain(domain: string): Promise<void> {
    const { pages } = await this.#snapshot(domain)
    const change = new RecordsChange(this.#replica ?? NO_RECORDS)
    for (const record of pages.flatMap(({ records }) => records))
      if (record.type === FeedRecordType.PUT) applyFeed(change, [record], this.#unreadable)
    if (!change.changed) return
    this.#setReplica(change.records)
    await this.#keep(change)
  }

  readonly #unreadable = (kind: KindName, id: string): void => {
    this.#logger.warn(LOG_CODES.sync.unreadable, "a record from the server couldn't be read", { kind, id })
  }
}
