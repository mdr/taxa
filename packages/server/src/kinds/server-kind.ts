import type { DomainId } from "@taxa/shared/ids"
import type { Kind, KindName } from "@taxa/shared/kinds/kind"
import type { Held, Operation, Outcome } from "@taxa/shared/kinds/operation"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import type { LogFields } from "@taxa/shared/telemetry/log"
import type { Instant, Version } from "@taxa/shared/units"
import type { EntityId } from "../activity/entity-id.ts"
import type { Caller } from "../auth/caller.ts"
import type { Audience, ChangeRow } from "../changes/change-log.ts"
import type { Db } from "../database/database.ts"
import type { ServerLogCode, ServerLogger } from "../telemetry/log.ts"

/** One request's changes, in its transaction: the operation asked for, and those it sets off. */
export interface OpRun {
  tx: Db
  caller: Caller
  now: Instant
  /** Log lines to write once it's committed, in order. */
  committed: ((log: ServerLogger) => void)[]
  /** The records changed, for the change log, written just before it commits. */
  changed: ChangeRow[]
  /** The operation's id, when it's asked with one. */
  opId?: string | undefined
  /** When the person made it, if that was earlier than now (queued offline): when they did what it records. */
  madeAt?: Instant | undefined
}

/** A record under another, whose audience follows it: a task's comment. */
interface Child {
  kind: KindName
  id: string
  version: Version
}

/** The record an operation is for: found, or about to be made. */
export interface Target<State, Id> {
  id: Id
  held: Held<State> | undefined
}

/** A change the core has just saved, for its kind to act on. */
export interface Change<State, Id> {
  /** The operation's type: one of the kind's, or of the core's. */
  type: string
  id: Id
  before: Held<State> | undefined
  outcome: Outcome<State>
  /** The version it brought the record to. */
  version: Version
  /** The request, with what it named found. */
  request: unknown
  /** The logged change it takes back, if it's an undo. */
  reverts: LoggedChange | undefined
}

/** One of a kind's operations, as the server runs it. */
export interface BoundOperation<State, Id, Request, Resolved> {
  operation: Operation<State, Request, Resolved>
  /** What its log line is filed under. */
  code: ServerLogCode
  /** What it's filed under instead, when that depends on what it did: a session ended. */
  codeFor?(outcome: Outcome<State>): ServerLogCode | undefined
  /** Finds what the request names (a domain by prefix, a task by ref), refusing what the caller can't see. */
  resolve(run: OpRun, request: Request, target: Target<State, Id>): Promise<Resolved>
}

/** Who made a record, and when. */
interface Made {
  caller: Caller
  now: Instant
  /** When the person made it, clamped (docs/offline.md, "Time"): a record made offline was created then, not when it arrived. */
  madeAt: Instant
}

interface Saved<State> {
  outcome: Outcome<State>
  version: Version
  now: Instant
}

/** A kind bound to the server's storage: where its records are kept, who can see them, and what else changing one does. */
export interface ServerKind<State, Shown, Id extends string> {
  kind: Kind<State>
  operations: Record<string, BoundOperation<State, Id, unknown, unknown>>
  /** What the core's own operations' log lines are filed under, for a kind that can be deleted or undone. */
  codes?: { deleted: ServerLogCode; restored: ServerLogCode; undone: ServerLogCode }
  /** How its activity names a record, for a kind that keeps history. */
  entityOf?(id: Id): EntityId
  /** A new record's id, checked. */
  idOf(text: string): Id
  /** The domain whose members see a record, for its activity: where it's in, or where its parent is. */
  domainOf(tx: Db, state: State): Promise<DomainId | undefined>
  /** Who sees a record, for the change log: its domain, narrowed or not, or its one person. */
  audience(tx: Db, state: State): Promise<Audience>
  /** The records under it, whose audience changes with its own: a task's comments. */
  children?(tx: Db, id: Id): Promise<Child[]>
  /** The record named, locked until the transaction ends: one the viewer can see, or any if there's no viewer. */
  find(tx: Db, viewer: Caller | undefined, record: string): Promise<Target<State, Id> & { held: Held<State> }>
  /** Refuses a caller who can see a record but isn't allowed to change it, before its version is checked. */
  mayChange?(tx: Db, caller: Caller, id: Id): Promise<void>
  exists(tx: Db, id: Id): Promise<boolean>
  insert(tx: Db, id: Id, state: State, made: Made): Promise<void>
  save(tx: Db, id: Id, saved: Saved<State>): Promise<void>
  /** The record as the API shows it now. */
  shown(tx: Db, id: Id): Promise<Shown>
  /** How a log line names it, and the identifiers it carries. */
  logged(shown: Shown): { name: string; fields: LogFields }
  /** What a change does to other records, in the same transaction. */
  effects(run: OpRun, change: Change<State, Id>, self: ServerKind<State, Shown, Id>): Promise<void>
  /** What a request that changed nothing still does, in the same transaction. */
  unchanged?(run: OpRun, id: Id, request: unknown): Promise<void>
  /** Says "that event" where a refused undo would name the fields it would put back: for a kind whose fields are none of a reader's concern. */
  refusesByRecord?: true
  /** Refuses an undo that the fields alone can't rule out. */
  refuseUndo?(tx: Db, change: LoggedChange, name: string, id: string): Promise<void>
}

/** An operation bound to the server, its request's types checked against each other and then forgotten. */
export const bound = <State, Id, Request, Resolved>(
  operation: BoundOperation<State, Id, Request, Resolved>
): BoundOperation<State, Id, unknown, unknown> => operation

/** For an operation whose request names nothing to find. */
export const asAsked = <Request>(_run: OpRun, request: Request): Promise<Request> => Promise.resolve(request)
