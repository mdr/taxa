import { sql } from "drizzle-orm"
import type { StoredChecklistItem } from "@taxa/shared/tasks/checklist"
import type { PlannedDayTask } from "@taxa/shared/days/kind/day-plan-fields"
import {
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgSequence,
  check,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn
} from "drizzle-orm/pg-core"
import type { StoredSessionItem } from "@taxa/shared/sessions/kind/session-state"
import type { EventWhen, Firmness } from "@taxa/shared/events/event"
import type { ActivityType, FieldChange } from "@taxa/shared/activity/activity"
import type { Replaced } from "@taxa/shared/kinds/operation"
import type { EntityId } from "../activity/entity-id.ts"
import type { IsoDate, IsoTime, TimeZone } from "@taxa/shared/dates/plain-date"
import type { DomainPrefix } from "@taxa/shared/domains/domain"
import type {
  AgentId,
  ApiKeyId,
  CommentId,
  DomainId,
  EventId,
  OccurrenceId,
  SessionId,
  TaskId,
  UserId
} from "@taxa/shared/ids"
import type { OccurrenceOutcome, Repeat } from "@taxa/shared/tasks/repeat"
import type { Energy, Horizon, Priority, TaskStatus } from "@taxa/shared/tasks/task"
import type {
  ActivitySequence,
  ChangeSequence,
  CommentNumber,
  EventNumber,
  Minutes,
  TaskNumber,
  Version
} from "@taxa/shared/units"

// Drizzle's column builder types are too intricate to write out.
// oxlint-disable-next-line typescript/explicit-function-return-type
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" })
// oxlint-disable-next-line typescript/explicit-function-return-type
const plainDate = (name: string) => date(name, { mode: "string" }).$type<IsoDate>()
// oxlint-disable-next-line typescript/explicit-function-return-type
const userId = (name: string) => uuid(name).$type<UserId>()
// oxlint-disable-next-line typescript/explicit-function-return-type
const agentId = (name: string) => uuid(name).$type<AgentId>()
// oxlint-disable-next-line typescript/explicit-function-return-type
const domainId = (name: string) => uuid(name).$type<DomainId>()
// oxlint-disable-next-line typescript/explicit-function-return-type
const version = () => integer("version").$type<Version>().notNull()

export const users = pgTable("users", {
  id: userId("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").unique(),
  timeZone: text("time_zone").$type<TimeZone>().notNull(),
  createdAt: instant("created_at").notNull()
})

export const agents = pgTable("agents", {
  id: agentId("id").primaryKey(),
  ownerId: userId("owner_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  createdAt: instant("created_at").notNull()
})

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").$type<ApiKeyId>().primaryKey(),
  userId: userId("user_id")
    .notNull()
    .references(() => users.id),
  agentId: agentId("agent_id").references(() => agents.id),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  secretHash: text("secret_hash").notNull().unique(),
  createdAt: instant("created_at").notNull(),
  revokedAt: instant("revoked_at")
})

/**
 * A browser signed in as a person, through their identity provider. Its
 * cookie holds a secret stored only as a hash, as API keys are. It lapses
 * once unused for a while, and ends when they sign out.
 */
export const signIns = pgTable("sign_ins", {
  id: uuid("id").primaryKey(),
  userId: userId("user_id")
    .notNull()
    .references(() => users.id),
  secretHash: text("secret_hash").notNull().unique(),
  createdAt: instant("created_at").notNull(),
  /** When it was last used, to at most a day: it lapses this long after. */
  lastUsedAt: instant("last_used_at").notNull(),
  endedAt: instant("ended_at")
})

export const domains = pgTable("domains", {
  id: domainId("id").primaryKey(),
  name: text("name").notNull(),
  prefix: text("prefix").$type<DomainPrefix>().notNull().unique(),
  createdBy: userId("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: instant("created_at").notNull(),
  updatedAt: instant("updated_at").notNull(),
  version: version(),
  deletedAt: instant("deleted_at")
})

export const domainMembers = pgTable(
  "domain_members",
  {
    domainId: domainId("domain_id")
      .notNull()
      .references(() => domains.id),
    userId: userId("user_id")
      .notNull()
      .references(() => users.id)
  },
  (table) => [primaryKey({ columns: [table.domainId, table.userId] })]
)

/** Task numbers, global so that a number alone names a task wherever it moves. */
export const taskNumbers = pgSequence("task_numbers")

/** Event numbers, global as task numbers are. */
export const eventNumbers = pgSequence("event_numbers")

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").$type<TaskId>().primaryKey(),
    number: integer("number")
      .$type<TaskNumber>()
      .notNull()
      .unique()
      .default(sql`nextval('task_numbers')`),
    domainId: domainId("domain_id")
      .notNull()
      .references(() => domains.id),
    /** Whose Inbox it's in, still to be sorted out and filed; empty once filed. Seen only by them meanwhile. */
    inboxUserId: userId("inbox_user_id").references(() => users.id),
    title: text("title").notNull(),
    notes: text("notes").notNull(),
    status: text("status").$type<TaskStatus>().notNull(),
    priority: text("priority").$type<Priority>().notNull(),
    due: plainDate("due"),
    scheduled: plainDate("scheduled"),
    scheduledTime: text("scheduled_time").$type<IsoTime>(),
    start: plainDate("start"),
    estimateMinutes: integer("estimate_minutes").$type<Minutes>(),
    energy: text("energy").$type<Energy>(),
    horizon: text("horizon").$type<Horizon>(),
    /** When it was put in its horizon. */
    horizonSetAt: instant("horizon_set_at"),
    /** Labels, in the order they were added. */
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** How it repeats, if it does: every field filled in, always in the same order. */
    repeat: jsonb("repeat").$type<Repeat>(),
    /** Its steps, in order, ticked off as they're done. */
    checklist: jsonb("checklist")
      .$type<StoredChecklistItem[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** The task it follows on from. */
    followsOnId: uuid("follows_on_id")
      .$type<TaskId>()
      .references((): AnyPgColumn => tasks.id),
    inProgressUserId: userId("in_progress_user_id").references(() => users.id),
    inProgressAgentId: agentId("in_progress_agent_id").references(() => agents.id),
    inProgressAgentContext: text("in_progress_agent_context"),
    waitingOn: text("waiting_on"),
    followUp: plainDate("follow_up"),
    completedAt: instant("completed_at"),
    cancelledAt: instant("cancelled_at"),
    cancelledReason: text("cancelled_reason"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    deletedAt: instant("deleted_at"),
    /** When it was deleted for good: what was written in it is gone, and it's never shown again. */
    purgedAt: instant("purged_at"),
    /**
     * Deleted by undoing what made it: never in the bin, as if it had never
     * been made, and kept only for redoing that, until the bin's next cleared.
     */
    uncreated: boolean("uncreated").notNull().default(false),
    version: version()
  },
  (table) => [
    index("tasks_domain").on(table.domainId),
    index("tasks_inbox").on(table.inboxUserId),
    index("tasks_follows_on").on(table.followsOnId)
  ]
)

export const activity = pgTable(
  "activity",
  {
    sequence: bigserial("sequence", { mode: "number" }).$type<ActivitySequence>().primaryKey(),
    at: instant("at").notNull(),
    userId: userId("user_id")
      .notNull()
      .references(() => users.id),
    agentId: agentId("agent_id").references(() => agents.id),
    agentContext: text("agent_context"),
    /** The task, domain or comment changed. */
    entityId: uuid("entity_id").$type<EntityId>().notNull(),
    /** Empty for a task in the Inbox. */
    domainId: domainId("domain_id").references(() => domains.id),
    type: text("type").$type<ActivityType>().notNull(),
    /** The version the change brought the task or domain to. */
    version: integer("version").$type<Version>().notNull(),
    /** When the change undid an earlier one, the version that one brought it to. */
    undoesVersion: integer("undoes_version").$type<Version>(),
    /** The fields where the change replaced what someone else had set since its maker last looked. */
    replaced: jsonb("replaced").$type<Replaced[]>(),
    changes: jsonb("changes").$type<Record<string, FieldChange>>().notNull()
  },
  (table) => [index("activity_entity").on(table.entityId, table.sequence)]
)

/** What's happened on a task, by people and agents; deleted ones are kept, to restore. */
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").$type<CommentId>().primaryKey(),
    /** Among its task's comments, in the order made: deleted ones keep theirs. */
    number: integer("number").$type<CommentNumber>().notNull(),
    taskId: uuid("task_id")
      .$type<TaskId>()
      .notNull()
      .references(() => tasks.id),
    userId: userId("user_id")
      .notNull()
      .references(() => users.id),
    agentId: agentId("agent_id").references(() => agents.id),
    agentContext: text("agent_context"),
    body: text("body").notNull(),
    createdAt: instant("created_at").notNull(),
    editedAt: instant("edited_at"),
    deletedAt: instant("deleted_at"),
    /** The version of its task that the change it was made with brought it to. */
    withVersion: integer("with_version").$type<Version>(),
    version: version()
  },
  (table) => [
    index("comments_task").on(table.taskId, table.createdAt),
    uniqueIndex("comments_task_number").on(table.taskId, table.number)
  ]
)

/** Each time a repeating task came round and was done or skipped: its history. */
export const occurrences = pgTable(
  "occurrences",
  {
    id: uuid("id").$type<OccurrenceId>().primaryKey(),
    taskId: uuid("task_id")
      .$type<TaskId>()
      .notNull()
      .references(() => tasks.id),
    /** The date it was for: the task's scheduled date then. */
    date: plainDate("date").notNull(),
    outcome: text("outcome").$type<OccurrenceOutcome>().notNull(),
    /** The day it was done or skipped, in the time zone of whoever did it. */
    on: plainDate("on").notNull(),
    at: instant("at").notNull(),
    userId: userId("user_id")
      .notNull()
      .references(() => users.id),
    agentId: agentId("agent_id").references(() => agents.id),
    agentContext: text("agent_context"),
    /** The version of the task that recording it brought it to. */
    taskVersion: integer("task_version").$type<Version>().notNull(),
    /** When undoing it took it back: kept, so redoing it can bring it back. */
    voidedAt: instant("voided_at")
  },
  (table) => [
    uniqueIndex("occurrences_task_date")
      .on(table.taskId, table.date)
      .where(sql`${table.voidedAt} is null`)
  ]
)

/** Answers already given to requests that carried an Idempotency-Key, so a retry gets the same answer. */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: userId("user_id")
      .notNull()
      .references(() => users.id),
    key: text("key").notNull(),
    createdAt: instant("created_at").notNull(),
    status: integer("status").notNull(),
    body: jsonb("body").notNull()
  },
  (table) => [primaryKey({ columns: [table.userId, table.key] })]
)

/** Blocks of time people plan and work through; each has at most one not yet ended. */
/** The order each person means to do a day's tasks in. */
export const dayPlans = pgTable(
  "day_plans",
  {
    userId: userId("user_id")
      .notNull()
      .references(() => users.id),
    date: plainDate("date").notNull(),
    /** Its tasks, in order, each with its position. */
    items: jsonb("items").$type<readonly PlannedDayTask[]>().notNull().default([]),
    updatedAt: instant("updated_at").notNull(),
    version: version().default(1)
  },
  (table) => [primaryKey({ columns: [table.userId, table.date] })]
)

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").$type<SessionId>().primaryKey(),
    userId: userId("user_id")
      .notNull()
      .references(() => users.id),
    startedAt: instant("started_at").notNull(),
    endsAt: instant("ends_at").notNull(),
    items: jsonb("items").$type<StoredSessionItem[]>().notNull(),
    /** The task under way, and since when: both or neither. */
    currentTaskId: uuid("current_task_id").$type<TaskId>(),
    currentSince: instant("current_since"),
    note: text("note").notNull(),
    endedAt: instant("ended_at"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    version: version()
  },
  (table) => [
    uniqueIndex("sessions_one_open_each")
      .on(table.userId)
      .where(sql`${table.endedAt} is null`),
    index("sessions_user").on(table.userId, table.startedAt),
    check("sessions_current_whole", sql`(${table.currentTaskId} is null) = (${table.currentSince} is null)`)
  ]
)

/** Things happening at a time or on some days: see `Event`. Deleted ones are kept, to restore. */
export const events = pgTable(
  "events",
  {
    id: uuid("id").$type<EventId>().primaryKey(),
    number: integer("number")
      .$type<EventNumber>()
      .notNull()
      .unique()
      .default(sql`nextval('event_numbers')`),
    domainId: domainId("domain_id")
      .notNull()
      .references(() => domains.id),
    title: text("title").notNull(),
    notes: text("notes").notNull(),
    place: text("place"),
    /** When it is, as the API gives it: kept whole, so new shapes need no new columns. */
    when: jsonb("when").$type<EventWhen>().notNull(),
    /** The first and last days it touches, from `when`, to find a range's events. */
    firstDay: plainDate("first_day").notNull(),
    lastDay: plainDate("last_day").notNull(),
    /** When on its first day it starts, from `when`: none for whole days, which come first. */
    startTime: text("start_time").$type<IsoTime>(),
    firmness: text("firmness").$type<Firmness>().notNull(),
    source: text("source"),
    /** Who added it. */
    userId: userId("user_id")
      .notNull()
      .references(() => users.id),
    agentId: agentId("agent_id").references(() => agents.id),
    agentContext: text("agent_context"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    deletedAt: instant("deleted_at"),
    version: version()
  },
  (table) => [index("events_days").on(table.firstDay, table.lastDay), index("events_domain").on(table.domainId)]
)

/**
 * What changed, never how: a row for each record changed, numbered in the
 * order their transactions commit, for the feed to read (docs/offline.md,
 * section 3). Its domains and people aren't references: a domain deleted
 * leaves its rows, which say it's gone.
 */
export const changeLog = pgTable(
  "change_log",
  {
    sequence: bigserial("sequence", { mode: "number" }).$type<ChangeSequence>().primaryKey(),
    at: instant("at").notNull(),
    /** Its kind's name, or MEMBERSHIP for someone joining or leaving a domain. */
    kind: text("kind").notNull(),
    recordId: text("record_id").notNull(),
    version: integer("version").$type<Version>().notNull(),
    /** The names of the fields changed. */
    fields: text("fields").array().notNull(),
    /** The domain it's seen in after the change. */
    domainId: uuid("domain_id"),
    /** The domain it was seen in before, if that changed. */
    leftDomainId: uuid("left_domain_id"),
    /** Whose it is, or who alone can see it. */
    userId: uuid("user_id"),
    actorUserId: uuid("actor_user_id"),
    actorAgentId: uuid("actor_agent_id"),
    opId: text("op_id")
  },
  (table) => [
    index("change_log_domain").on(table.domainId, table.sequence),
    index("change_log_left_domain").on(table.leftDomainId, table.sequence),
    index("change_log_user").on(table.userId, table.sequence)
  ]
)

/** Facts about this server's data: the feed's id, which a restored backup keeps telling clients apart by. */
export const serverMeta = pgTable("server_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull()
})
