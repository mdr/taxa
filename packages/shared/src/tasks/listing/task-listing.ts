import type { IsoDate } from "../../dates/plain-date.ts"
import { inPlanOrder } from "../../days/day-plan.ts"
import type { DomainId, TaskId } from "../../ids.ts"
import { hasTag } from "../tags.ts"
import { compareDeadlines, compareTasks } from "../task-order.ts"
import type { ListTasksQuery } from "../task-requests.ts"
import { searchResults } from "../task-search.ts"
import { ACTIVE_STATUSES, TaskStatus, type Task } from "../task.ts"
import { DEFAULT_WHENS, When, whenOf } from "../when.ts"

/** A list query that names a status or a when there isn't. */
export class ListQueryError extends Error {}

const parsed = <T extends string>(text: string, known: Record<string, T>, what: string): T[] => {
  const values = text.split(",").map((value) => value.trim().toUpperCase())
  const unknown = values.filter((value) => !Object.values<string>(known).includes(value))
  if (unknown.length > 0)
    throw new ListQueryError(`Unknown ${what} ${unknown.join(", ")}: use ${Object.values(known).join(", ")}.`)
  return values as T[]
}

/** The statuses a list asks for: the active ones unless it says. */
export const statusesOf = (query: ListTasksQuery): TaskStatus[] =>
  query.status === undefined ? [...ACTIVE_STATUSES] : parsed(query.status, TaskStatus, "status")

const whensOf = (query: ListTasksQuery): ReadonlySet<When> => {
  // Deadlines are listed whenever they're for, someday too, unless asked otherwise.
  const text = query.when ?? (query.due === "true" ? Object.values(When).join(",") : undefined)
  return new Set(text === undefined ? DEFAULT_WHENS : parsed(text, When, "when"))
}

/** Whether a list is today's tasks, in the order of today's plan. */
export const inTodaysOrder = (query: ListTasksQuery): boolean => {
  const whens = whensOf(query)
  return query.search === undefined && query.due !== "true" && whens.size === 1 && whens.has(When.TODAY)
}

/** What a list needs beyond its tasks. */
export interface ListContext {
  today: IsoDate
  /** Today's plan, for a list of today's tasks (`inTodaysOrder`). */
  planned: () => readonly TaskId[]
  /** What a task's comments say, for a search. */
  commentsOf: (id: TaskId) => readonly string[]
}

/**
 * Of the tasks a list could show (seen by its person, live, in its statuses,
 * domain, Inbox or not, and following on from what it asks), those it shows,
 * in its order: started, tagged, when, due and searched for as it asks.
 */
export const listedTasks = (found: readonly Task[], query: ListTasksQuery, context: ListContext): Task[] => {
  const due = query.due === "true"
  const whens = whensOf(query)
  const kept = found.filter(
    (task) =>
      (!due || task.due !== undefined) &&
      (query.includeNotStarted === "true" || task.start === undefined || task.start <= context.today) &&
      (query.tag === undefined || hasTag(task.tags, query.tag)) &&
      whens.has(whenOf(task, context.today))
  )
  const ordered = kept.sort(due ? compareDeadlines : compareTasks)
  if (query.search !== undefined) return searchResults(ordered, query.search, (task) => context.commentsOf(task.id))
  return inTodaysOrder(query) ? inPlanOrder(ordered, context.planned()) : ordered
}

/** Where a list is narrowed to: its domain and the task its tasks follow on from, each by id once looked up. */
export interface Narrowed {
  domainId: DomainId | undefined
  followsOnId: TaskId | undefined
}

/** Whether a task a person sees could be on a list, before `listedTasks`: what the server asks its database. */
export const couldList = (task: Task, query: ListTasksQuery, narrowed: Narrowed): boolean => {
  if (query.deleted === "true")
    return task.deletedAt !== undefined && (narrowed.domainId === undefined || task.domainId === narrowed.domainId)
  return (
    task.deletedAt === undefined &&
    statusesOf(query).includes(task.status) &&
    (narrowed.domainId === undefined || task.domainId === narrowed.domainId) &&
    (narrowed.followsOnId === undefined || task.followsOnId === narrowed.followsOnId) &&
    (query.inbox === undefined || task.inbox === (query.inbox === "true"))
  )
}

/** The bin's order: the last deleted first. */
export const lastDeletedFirst = (a: Task, b: Task): number => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? "")
