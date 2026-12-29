import { OccurrenceOutcome, RepeatSchema } from "./repeat.ts"
import { z } from "zod"
import { IsoDateSchema, IsoTimeSchema } from "../dates/plain-date.ts"
import { ActorSchema } from "../identity/actor.ts"
import { VersionSchema } from "../domains/domain.ts"
import { DomainIdSchema, TaskIdSchema } from "../ids.ts"
import { flavoured, type Minutes, type TaskNumber } from "../units.ts"
import { TaskRefSchema } from "./task-ref.ts"
import { ChecklistItemSchema } from "./checklist.ts"

export const TASKS_PATH = "/api/tasks"

/** An occurrence of a repeating task: the date it was for, and what happened to it. */
const OccurrenceDaySchema = z.object({ date: IsoDateSchema, outcome: z.enum(OccurrenceOutcome) })

export type OccurrenceDay = z.infer<typeof OccurrenceDaySchema>

export enum TaskStatus {
  OPEN = "OPEN",
  IN_PROGRESS = "IN_PROGRESS",
  WAITING = "WAITING",
  DONE = "DONE",
  CANCELLED = "CANCELLED"
}

/** Statuses of tasks still to be done: what lists show unless asked for others. */
export const ACTIVE_STATUSES: readonly TaskStatus[] = [TaskStatus.OPEN, TaskStatus.IN_PROGRESS, TaskStatus.WAITING]

export enum Priority {
  URGENT = "URGENT",
  HIGH = "HIGH",
  NORMAL = "NORMAL",
  LOW = "LOW"
}

export enum Energy {
  LOW = "LOW",
  MEDIUM = "MEDIUM",
  HIGH = "HIGH"
}

/** How far off a task without a date is: next up, or one day perhaps. Neither means any time. */
export enum Horizon {
  SOON = "SOON",
  SOMEDAY = "SOMEDAY"
}

/** How many days a task waits before it asks to be followed up, unless told otherwise. */
export const DEFAULT_FOLLOW_UP_DAYS = 7

export const TaskSchema = z.object({
  id: TaskIdSchema,
  /** How people refer to it: `H-142`. */
  ref: TaskRefSchema,
  number: flavoured<TaskNumber>(z.number().int()),
  domainId: DomainIdSchema,
  title: z.string(),
  /** Markdown. */
  notes: z.string(),
  status: z.enum(TaskStatus),
  priority: z.enum(Priority),
  /** In its creator's Inbox, still to be sorted out and filed: seen only by them till then. */
  inbox: z.boolean(),
  due: IsoDateSchema.optional(),
  scheduled: IsoDateSchema.optional(),
  /** A floating time on the scheduled day. */
  scheduledTime: IsoTimeSchema.optional(),
  /** Hidden from lists until this date. */
  start: IsoDateSchema.optional(),
  estimateMinutes: flavoured<Minutes>(z.number().int()).optional(),
  energy: z.enum(Energy).optional(),
  /** Soon or someday; a scheduled date says when instead. Someday tasks stay out of Today's suggestions. */
  horizon: z.enum(Horizon).optional(),
  /** When it was put in its horizon. */
  horizonSetAt: z.iso.datetime().optional(),
  /** Labels, in the order they were added: `Life Admin`, `errand`. */
  tags: z.array(z.string()),
  /** How it repeats, if it does: it then always has a scheduled date, its next occurrence. */
  repeat: RepeatSchema.optional(),
  /** A repeating task's latest occurrence recorded, and what happened to it. */
  lastOccurrence: OccurrenceDaySchema.optional(),
  /**
   * Repeating some times a week: what was recorded for each day from the
   * Monday of last week on, so a client can count this week's for its own today.
   */
  recentOccurrences: z.array(OccurrenceDaySchema).optional(),
  /** The task it follows on from: what it came out of, done or not. */
  followsOnId: TaskIdSchema.optional(),
  /** Its steps, ticked off as they're done. */
  checklist: z.array(ChecklistItemSchema),
  /** While IN_PROGRESS: who is working on it. */
  inProgressBy: ActorSchema.optional(),
  /** While WAITING: what on, and when to follow it up. */
  waitingOn: z.string().optional(),
  followUp: IsoDateSchema.optional(),
  completedAt: z.iso.datetime().optional(),
  cancelledAt: z.iso.datetime().optional(),
  cancelledReason: z.string().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().optional(),
  /** Goes up by one with each change; send it back as If-Match to change only what you've seen. */
  version: VersionSchema
})

export type Task = z.infer<typeof TaskSchema>
