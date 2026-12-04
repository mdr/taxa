import type { ActivityType } from "../activity/activity.ts"
import type { Operation } from "./operation.ts"

/** The kinds of synced thing. */
export enum KindName {
  TASK = "TASK",
  EVENT = "EVENT",
  COMMENT = "COMMENT",
  DAY_PLAN = "DAY_PLAN",
  SESSION = "SESSION"
}

/** How two changes to one field at once come out. */
export enum MergeRule {
  /** One value: the later arrival wins. */
  VALUE = "VALUE",
  /** Elements added and removed one by one, so both changes hold. */
  SET = "SET",
  /** Items with ids, each changed by itself. */
  LIST = "LIST",
  /** Words: adding to the end always holds; otherwise the later arrival wins. */
  TEXT = "TEXT"
}

export interface FieldRule {
  rule: MergeRule
  /** What people call it, in "you changed H-142's due date since". */
  label: string
  /** Fields changed only together, by a named operation: they merge as one value. */
  group?: string
  /** Holds the id of a record of this kind, which must exist. */
  references?: KindName
  /** Set by the server's rules, never by a request. */
  server?: true
  /** A moment, which the activity log keeps as an ISO string. */
  instant?: true
}

export enum ScopeType {
  /** Seen by a domain's members. */
  DOMAIN = "DOMAIN",
  /** Seen by whoever can see its parent. */
  PARENT = "PARENT",
  /** Seen by one person. */
  PERSON = "PERSON"
}

/** Who can see a record: a domain's members. */
interface DomainScope<State> {
  type: ScopeType.DOMAIN
  /** The field holding its domain. */
  domain: keyof State & string
  /** A field that, when set, narrows it to that one person. */
  narrowedTo?: keyof State & string
}

/** Who can see a record: whoever can see the record it's under. */
interface ParentScope<State> {
  type: ScopeType.PARENT
  parent: KindName
  /** The field holding the parent's id. */
  field: keyof State & string
}

/** Who can see a record: the one person it's for. */
interface PersonScope<State> {
  type: ScopeType.PERSON
  /** The field holding the person. */
  person: keyof State & string
}

export enum KeyRule {
  /** An id made by whoever creates the record: a UUIDv7. */
  ID = "ID",
  /** A key the record has by nature, within its scope: a day plan's date, for its person. */
  NATURAL = "NATURAL"
}

/** What the activity log calls the changes the core makes itself. */
interface History {
  created: ActivityType
  deleted: ActivityType
  restored: ActivityType
  /** An undo that puts fields back. */
  undone: ActivityType
  /** An undo of a change of these types, where it has a name of its own. */
  undoneAs: Partial<Record<ActivityType, ActivityType>>
}

/**
 * A type of synced thing, declared once. `State` is what its operations
 * change: its fields, without its identity, its version and deletion (the
 * core's), or what's worked out for showing it (a ref, people's names).
 */
export interface Kind<State> {
  name: KindName
  /** What people call one: "task". */
  noun: string
  /** Raised when stored records of the kind would be misread. */
  format: number
  key: KeyRule
  /** Deleted softly, by `deletedAt`, and then; or never deleted. */
  deletion?: {
    /** Listed in a bin until restored or purged: undoing what made one takes it out of the bin too. */
    bin: boolean
  }
  scope: DomainScope<State> | ParentScope<State> | PersonScope<State>
  fields: Record<keyof State & string, FieldRule>
  operations: Record<string, Operation<State, unknown, unknown>>
  /** Kept in the activity log, so its changes can be undone. Anything a person wrote must be. */
  history: History | undefined
}

/** Whether an operation asked for by name is this one. */
export const isOp = (type: string, op: string): boolean => type === op

/** The operations the core gives every kind, by its declaration. */
export enum CoreOp {
  DELETE = "DELETE",
  RESTORE = "RESTORE",
  /** Takes back the change that made a version. */
  UNDO = "UNDO",
  /** Deletes as if never made: only the core asks for it, undoing what made something. */
  UNCREATE = "UNCREATE"
}

/** The core's operation of this name, if it is one. */
export const coreOpOf = (type: string): CoreOp | undefined => Object.values(CoreOp).find((op) => isOp(type, op))
