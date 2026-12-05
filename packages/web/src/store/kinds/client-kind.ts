import type { Domain } from "@taxa/shared/domains/domain"
import type { TimeZone } from "@taxa/shared/dates/plain-date"
import type { Actor } from "@taxa/shared/identity/actor"
import type { Kind, KindName } from "@taxa/shared/kinds/kind"
import type { Held } from "@taxa/shared/kinds/operation"
import type { Instant, Version } from "@taxa/shared/units"
import type { Records } from "../store-records.ts"

/** Who's making changes on this device, as the copy needs to know. */
export interface Person {
  actor: Actor
  timeZone: TimeZone
}

/** What a kind can look at to apply an operation on the device. */
export interface LocalContext {
  me: Person
  domains: readonly Domain[]
  /** The copy as shown, with what's queued before this operation applied. */
  records: Records
}

/** A record's state after an operation, with what the core keeps beside it. */
interface Applied<State> {
  state: State
  deletedAt: Instant | undefined
  /** The version it'll be at: one on, if it changed, as the server will count. */
  version: Version
  /** When the operation was made. */
  at: Instant
}

/** Another record an operation changes too, as the server's effects will: a task a session starts. */
export interface Effect {
  kind: KindName
  type: string
  record: string
  request: unknown
}

/**
 * What the device needs of a kind to show what an operation will do before
 * the server's heard of it (docs/offline.md, "What's shown"): the record as
 * its operations find it, the record as it's shown after one, and requests
 * with what they name found, as the server finds it.
 */
export interface ClientKind<State, Shown> {
  kind: Kind<State>
  /** The id the copy keeps a record under, as the feed names it. */
  idOf(shown: Shown, context: LocalContext): string
  /** How an operation names the record to the server, from the copy's id: the same, unless the kind says otherwise. */
  sentRecord?(id: string): string
  held(shown: Shown, context: LocalContext): Held<State>
  /** A record not in the copy that an operation can still act on: a day with no plan yet. */
  absent?(id: string, context: LocalContext): Held<State> | undefined
  shown(id: string, before: Shown | undefined, after: Applied<State>, context: LocalContext): Shown
  /**
   * The request as it'll be sent, saying what it means: what it names by id,
   * and ids for anything it makes chosen here, so the answer doesn't depend
   * on when it arrives and later operations can name what it made.
   */
  said(type: string, request: unknown, id: string, context: LocalContext, newId: () => string): unknown
  /** The request as the operation's `apply` takes it, from what was said. */
  resolve(type: string, request: unknown, id: string, context: LocalContext): unknown
  /** What else the operation changes, shown as the server will make it: by other kinds' own operations. */
  effects?(before: State | undefined, after: State, context: LocalContext): Effect[]
}
