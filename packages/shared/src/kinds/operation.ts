import type { z } from "zod"
import type { ActivityType, FieldChange } from "../activity/activity.ts"
import type { ProblemType } from "../api/problem.ts"
import type { IsoDate } from "../dates/plain-date.ts"
import type { ActorIds } from "../identity/actor-ids.ts"
import type { Instant, Version } from "../units.ts"

/** What an operation is applied with: who's asking, when, and today where they are. */
export interface OpContext {
  actor: ActorIds
  now: Instant
  today: IsoDate
  /** A new UUIDv7, for what the operation makes: a list's item, an occurrence. */
  newId: () => string
}

/** A record as an operation finds it: its state, and what the core keeps beside it. */
export interface Held<State> {
  state: State
  version: Version
  deletedAt: Instant | undefined
  /** Deleted by undoing what made it: out of the bin too. */
  uncreated: boolean
  /** How people know it, for saying why something's refused: `H-142`. */
  name: string
}

export enum Deletion {
  DELETE = "DELETE",
  /** Deleted by undoing what made it: out of the bin too. */
  UNCREATE = "UNCREATE",
  RESTORE = "RESTORE"
}

/** What an operation comes to: the state after it, and what it changed. */
export interface Outcome<State> {
  state: State
  /** Only what changed: each field's `from` and `to`, and anything else worth logging beside them. */
  changes: Record<string, FieldChange>
  /** Whether it deletes or restores the record. */
  deletion?: Deletion
  /** What the activity log calls it, when that isn't the operation's usual. */
  activity?: ActivityType
}

/** Thrown by `apply` when a rule says no: the core answers with it as a problem. */
export class Refusal extends Error {
  readonly type: ProblemType

  constructor(type: ProblemType, message: string) {
    super(message)
    this.type = type
  }
}

interface OperationRules<Request> {
  request: z.ZodType<Request>
  /** What the activity log calls it, for a kind that keeps one. */
  activity?: ActivityType
  /** The server does more than `apply` says, to other records. */
  effects: boolean
  /** May be queued offline; if not, it needs a connection. */
  offline: boolean
}

/** An operation that makes the record, which mustn't exist yet. */
export interface CreatingOperation<State, Request, Resolved> extends OperationRules<Request> {
  creates: true
  apply(request: Resolved, context: OpContext): Outcome<State>
}

/** An operation on a record that exists. */
export interface ChangingOperation<State, Request, Resolved> extends OperationRules<Request> {
  creates: false
  apply(held: Held<State>, request: Resolved, context: OpContext): Outcome<State>
}

/**
 * An intent: "set these fields", "mark done", "tick this item". `Request` is
 * its public body; `Resolved` is that with what it names (a domain's prefix,
 * a task's ref) turned into ids, which is what `apply` is given. `apply` is
 * pure: the same record, request and context always come to the same
 * outcome. It refuses by throwing a `Refusal`.
 */
export type Operation<State, Request, Resolved> =
  | CreatingOperation<State, Request, Resolved>
  | ChangingOperation<State, Request, Resolved>

/** What a caller asks the core to do to one record. */
export interface OpRequest {
  /** Makes retries safe: asked again with the same id, the first answer comes back and nothing happens twice. */
  id: string | undefined
  /** One of the kind's operations, or one of the core's own (`CoreOp`). */
  type: string
  /** The record: its id, or however its kind lets it be named (`H-142`). Its new id, for an operation that creates. */
  record: string
  request: unknown
  /** Refused unless the record is at this version. */
  ifMatch: Version | undefined
  /** The version whoever asks last saw: later changes by others that this one replaces are recorded. */
  seen: Version | undefined
  /** When the person made it, if earlier than it's applied (queued offline): when what it records happened. */
  madeAt?: Instant | undefined
  /** Text fields it changes, as its sender had them when they changed them: what to merge from. */
  base?: Readonly<Record<string, string>> | undefined
}

/** A field where a change replaced a value someone else had set since the asker last looked. */
export interface Replaced {
  field: string
  /** The version their change brought the record to. */
  version: Version
}

export interface OpAnswer<Shown> {
  /** The record as it is now. */
  record: Shown
  changed: boolean
  changes: Record<string, FieldChange>
  replaced: Replaced[]
}
