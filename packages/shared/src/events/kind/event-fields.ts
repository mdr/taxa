import { MergeRule, type FieldRule } from "../../kinds/kind.ts"
import type { DomainId } from "../../ids.ts"
import { WhenKind, type EventWhen, type Firmness } from "../event.ts"

/** What an event says, apart from its identity and bookkeeping: what edits change. */
export interface EventState {
  domainId: DomainId
  title: string
  notes: string
  place: string | undefined
  when: EventWhen
  firmness: Firmness
  source: string | undefined
}

/** A when with its fields in their usual order, as Postgres's jsonb keeps them in its own. */
export const normalWhen = (when: EventWhen): EventWhen =>
  when.kind === WhenKind.TIME
    ? { kind: when.kind, date: when.date, start: when.start, ...(when.end !== undefined && { end: when.end }) }
    : { kind: when.kind, from: when.from, to: when.to }

const value = (label: string): FieldRule => ({ rule: MergeRule.VALUE, label })

/** Each of an event's fields: how it merges, and what people call it. */
export const EVENT_FIELDS: Record<keyof EventState, FieldRule> = {
  domainId: value("domain"),
  title: value("title"),
  notes: { rule: MergeRule.TEXT, label: "notes" },
  place: value("place"),
  when: value("time"),
  firmness: value("firmness"),
  source: value("source")
}
