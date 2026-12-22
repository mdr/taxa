import { z } from "zod"
import { IsoDateSchema, IsoTimeSchema } from "../dates/plain-date.ts"
import { Energy, Horizon, Priority, TaskStatus } from "./task.ts"
import { TaskIdSchema } from "../ids.ts"
import { OccurrenceOutcome, RepeatRequestSchema } from "./repeat.ts"
import { flavoured, type Minutes } from "../units.ts"
import { MAX_TAGS, TagSchema } from "./tags.ts"
import { CommentWithChangeSchema } from "../comments/comment.ts"
import { ChecklistTextSchema, MAX_CHECKLIST_ITEMS } from "./checklist.ts"

const TitleSchema = z.string().trim().min(1).max(500)

/** The fields a task's owner sets directly. */
const EditableFieldsSchema = z.strictObject({
  title: TitleSchema,
  notes: z.string().max(100_000),
  priority: z.enum(Priority),
  /** false files it, out of your Inbox, sorted out; true puts it back there. On a new task, whether it starts in your Inbox: by default for a person's, unless it says when it's for; never by default for an agent's. Marking a task done or cancelled files it. */
  inbox: z.boolean(),
  due: IsoDateSchema,
  scheduled: IsoDateSchema,
  scheduledTime: IsoTimeSchema,
  start: IsoDateSchema,
  estimateMinutes: flavoured<Minutes>(z.number().int().min(1).max(100_000)),
  energy: z.enum(Energy),
  horizon: z.enum(Horizon),
  /** The domain it's in, by prefix or id. A new task goes in yours if you have only one. */
  domain: z.string(),
  /** The task it follows on from, by ref or id. */
  followsOn: z.string(),
  /** Makes it repeat; with no scheduled date, it gets the first it comes round on, from today. */
  repeat: RepeatRequestSchema
})

/** Fields that can be emptied. */
export enum ClearableField {
  DUE = "due",
  SCHEDULED = "scheduled",
  SCHEDULED_TIME = "scheduledTime",
  START = "start",
  ESTIMATE_MINUTES = "estimateMinutes",
  ENERGY = "energy",
  HORIZON = "horizon",
  FOLLOWS_ON = "followsOnId",
  /** Stops it repeating. */
  REPEAT = "repeat"
}

/** A person's, without a when (scheduled or horizon), starts in their Inbox, to be sorted out later, unless `inbox` is false. An agent's is filed unless `inbox` is true. */
export const CreateTaskRequestSchema = EditableFieldsSchema.partial().extend({
  /** Chosen by the client (a UUIDv7), so a task made offline is real at once. */
  id: TaskIdSchema.optional(),
  title: TitleSchema,
  tags: z.array(TagSchema).max(MAX_TAGS).optional(),
  /** Its checklist's items, none ticked. */
  checklist: z.array(ChecklistTextSchema).max(MAX_CHECKLIST_ITEMS).optional()
})

export type CreateTaskRequest = z.input<typeof CreateTaskRequestSchema>

/** Sets some fields and empties others; fields it doesn't mention stay as they are. */
export const UpdateTaskRequestSchema = z.strictObject({
  set: EditableFieldsSchema.partial().default({}),
  clear: z.array(z.enum(ClearableField)).default([]),
  /** Tags to add, after those it has; any it has already, in any case, stay as they are. */
  addTags: z.array(TagSchema).max(MAX_TAGS).default([]),
  /** Tags to take off, in any case. */
  removeTags: z.array(TagSchema).max(MAX_TAGS).default([]),
  /** Markdown to add at the end of the notes, after a blank line, keeping what's there: for progress notes. */
  appendNotes: z.string().trim().min(1).max(100_000).optional(),
  comment: CommentWithChangeSchema
})

export type UpdateTaskRequest = z.input<typeof UpdateTaskRequestSchema>

export const ChangeStatusRequestSchema = z.strictObject({
  status: z.enum(TaskStatus),
  /** For WAITING. */
  waitingOn: z.string().trim().max(500).optional(),
  /** For WAITING; a week from today by default. */
  followUp: IsoDateSchema.optional(),
  /** For CANCELLED. */
  reason: z.string().trim().max(500).optional(),
  /**
   * For IN_PROGRESS, from an agent: its person is working on it, not the
   * agent, which is just marking it for them. Who made the change is still
   * the agent, as the activity says.
   */
  forPerson: z.boolean().optional(),
  comment: CommentWithChangeSchema
})

export type ChangeStatusRequest = z.input<typeof ChangeStatusRequestSchema>

/** Doing or skipping a repeating task's occurrence: missed ones aren't recorded this way. */
export const RecordOccurrenceRequestSchema = z.strictObject({
  outcome: z.enum([OccurrenceOutcome.DONE, OccurrenceOutcome.SKIPPED]),
  /** The date it's for, which must be the task's scheduled date, so a retry, or another tab, can't do it twice. By default, whatever it's at. */
  date: IsoDateSchema.optional(),
  comment: CommentWithChangeSchema
})

export type RecordOccurrenceRequest = z.input<typeof RecordOccurrenceRequestSchema>

/** Doing or skipping a repeating task's occurrence for a date: one gone by, recorded or corrected, or the one it's at. */
export const SetOccurrenceRequestSchema = z.strictObject({
  outcome: z.enum([OccurrenceOutcome.DONE, OccurrenceOutcome.SKIPPED]),
  /** The day it was done or skipped; by default, the date it's for. */
  on: IsoDateSchema.optional(),
  comment: CommentWithChangeSchema
})

export type SetOccurrenceRequest = z.input<typeof SetOccurrenceRequestSchema>

/** Setting an occurrence, with the date it's for, which the API takes from its path. */
export const SetOccurrenceForDateSchema = SetOccurrenceRequestSchema.extend({ date: IsoDateSchema })

export const UndoTaskRequestSchema = z.strictObject({
  /** The version the change to undo brought the task to, as its activity says. */
  version: z.number().int().min(1)
})

export const ListTasksQuerySchema = z.object({
  /** A domain's prefix or id. */
  domain: z.string().optional(),
  /** Comma-separated; the active ones (OPEN, IN_PROGRESS, WAITING) by default. */
  status: z.string().optional(),
  /** true for your Inbox only, false for tasks filed in domains only. */
  inbox: z.enum(["true", "false"]).optional(),
  /** true to include tasks whose start date is still to come, which are hidden otherwise. */
  includeNotStarted: z.enum(["true", "false"]).optional(),
  /** Comma-separated: TODAY, ON_A_DAY, SOON, ANY_TIME, SOMEDAY. All but SOMEDAY by default. */
  when: z.string().optional(),
  /** Only the tasks with this tag, in any case. */
  tag: z.string().optional(),
  /** Only the tasks that follow on from this one, by ref or id. */
  followsOn: z.string().optional(),
  /** Words to find in a task's title, notes, tags or comments: each must be in one of them. Best matches first. */
  search: z.string().max(200).optional(),
  /** true for only the tasks with a due date, soonest due first, someday ones too unless `when` says otherwise. */
  due: z.enum(["true", "false"]).optional(),
  /** true for the deleted tasks only, the last deleted first, whatever their status or when they're for. */
  deleted: z.enum(["true", "false"]).optional()
})

export type ListTasksQuery = z.infer<typeof ListTasksQuerySchema>
