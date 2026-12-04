import { KindName, MergeRule, type FieldRule } from "../../kinds/kind.ts"
import type { IsoDate, IsoTime } from "../../dates/plain-date.ts"
import type { ActorIds } from "../../identity/actor-ids.ts"
import type { DomainId, TaskId, UserId } from "../../ids.ts"
import type { Instant, Minutes } from "../../units.ts"
import type { StoredChecklistItem } from "../checklist.ts"
import type { Repeat } from "../repeat.ts"
import type { Energy, Horizon, Priority, TaskStatus } from "../task.ts"

/** What a task says, apart from its identity and bookkeeping: what edits change. */
export interface TaskState {
  domainId: DomainId
  /** Whose Inbox it's in, still to be sorted out and filed, if anyone's. */
  inboxUserId: UserId | undefined
  title: string
  notes: string
  status: TaskStatus
  priority: Priority
  due: IsoDate | undefined
  scheduled: IsoDate | undefined
  scheduledTime: IsoTime | undefined
  start: IsoDate | undefined
  estimateMinutes: Minutes | undefined
  energy: Energy | undefined
  horizon: Horizon | undefined
  tags: readonly string[]
  checklist: readonly StoredChecklistItem[]
  repeat: Repeat | undefined
  followsOnId: TaskId | undefined
  inProgressBy: ActorIds | undefined
  waitingOn: string | undefined
  followUp: IsoDate | undefined
  completedAt: Instant | undefined
  cancelledAt: Instant | undefined
  cancelledReason: string | undefined
}

const value = (label: string, more: Partial<FieldRule> = {}): FieldRule => ({ rule: MergeRule.VALUE, label, ...more })

/** Changed only together, by `STATUS`. */
const status = (label: string, more: Partial<FieldRule> = {}): FieldRule => value(label, { group: "status", ...more })

/** Each of a task's fields: how it merges, and what people call it. */
export const TASK_FIELDS: Record<keyof TaskState, FieldRule> = {
  domainId: value("domain"),
  inboxUserId: value("place in the Inbox"),
  title: value("title"),
  notes: { rule: MergeRule.TEXT, label: "notes" },
  priority: value("priority"),
  due: value("due date"),
  scheduled: value("scheduled date"),
  scheduledTime: value("time"),
  start: value("hidden-until date"),
  estimateMinutes: value("estimate"),
  energy: value("energy"),
  horizon: value("when"),
  tags: { rule: MergeRule.SET, label: "tags" },
  checklist: { rule: MergeRule.LIST, label: "checklist" },
  repeat: value("repeat"),
  followsOnId: value("follow-on link", { references: KindName.TASK }),
  status: status("status"),
  inProgressBy: status("who's working on it"),
  waitingOn: status("waiting on"),
  followUp: status("follow-up date"),
  completedAt: status("status", { server: true, instant: true }),
  cancelledAt: status("status", { server: true, instant: true }),
  cancelledReason: status("reason for cancelling")
}
