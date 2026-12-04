import { inPlanOrder } from "@taxa/shared/days/day-plan"
import { getDayPlan } from "../days/day-plan-service.ts"
import { DEFAULT_WHENS, When, whenOf } from "@taxa/shared/tasks/when"
import type { Activity } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { dateIn } from "@taxa/shared/dates/plain-date"
import type { DomainId, TaskId } from "@taxa/shared/ids"
import { compareDeadlines, compareTasks } from "@taxa/shared/tasks/task-order"
import { hasTag } from "@taxa/shared/tasks/tags"
import { matchesSearch, searchResults } from "@taxa/shared/tasks/task-search"
import type { ListTasksQuery } from "@taxa/shared/tasks/task-requests"
import { ACTIVE_STATUSES, TaskStatus, type Task } from "@taxa/shared/tasks/task"
import type { Instant } from "@taxa/shared/units"
import { activityOf } from "../activity/activity-store.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { findDomain } from "../domains/domain-store.ts"
import { ProblemError } from "../http/problem-error.ts"
import { lookupOf } from "./task-lookup.ts"
import { findTask, findTasks, findTasksWithIds } from "./task-store.ts"
import { taskFrom, tasksOf } from "./tasks-shown.ts"
import { commentBodiesOf } from "../comments/comment-store.ts"

const parseStatuses = (text: string | undefined): TaskStatus[] => {
  if (text === undefined) return [...ACTIVE_STATUSES]
  const statuses = text.split(",").map((status) => status.trim().toUpperCase())
  const unknown = statuses.filter((status) => !Object.values<string>(TaskStatus).includes(status))
  if (unknown.length) {
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `Unknown status ${unknown.join(", ")}: use ${Object.values(TaskStatus).join(", ")}.`
    )
  }
  return statuses as TaskStatus[]
}

const parseWhens = (text: string | undefined): ReadonlySet<When> => {
  if (text === undefined) return new Set(DEFAULT_WHENS)
  const whens = text.split(",").map((when) => when.trim().toUpperCase())
  const unknown = whens.filter((when) => !Object.values<string>(When).includes(when))
  if (unknown.length) {
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `Unknown when ${unknown.join(", ")}: use ${Object.values(When).join(", ")}.`
    )
  }
  return new Set(whens as When[])
}

/** The bin: deleted tasks, in a domain if asked, the last deleted first. */
const deletedTasks = async (db: Db, caller: Caller, domainId: DomainId | undefined): Promise<Task[]> => {
  const found = await findTasks(db, caller.user.id, {
    domainId,
    statuses: Object.values(TaskStatus),
    inbox: undefined,
    deleted: true
  })
  return (await tasksOf(db, found)).sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""))
}

export const listTasks = async (db: Db, caller: Caller, query: ListTasksQuery, now: Instant): Promise<Task[]> => {
  const domainId = query.domain === undefined ? undefined : (await findDomain(db, caller.user.id, query.domain)).id
  if (query.deleted === "true") return deletedTasks(db, caller, domainId)
  const inbox = query.inbox === undefined ? undefined : query.inbox === "true"
  const followsOnId =
    query.followsOn === undefined ? undefined : (await findTask(db, caller.user.id, lookupOf(query.followsOn))).row.id
  const found = await findTasks(db, caller.user.id, {
    domainId,
    statuses: parseStatuses(query.status),
    inbox,
    followsOnId
  })
  const today = dateIn(caller.user.timeZone, now)
  // Deadlines are listed whenever they're for, someday too, unless asked otherwise.
  const due = query.due === "true"
  const whens = parseWhens(query.when ?? (due ? Object.values(When).join(",") : undefined))
  const order = due ? compareDeadlines : compareTasks
  const started = found.filter(
    ({ row }) =>
      (!due || Boolean(row.due)) &&
      (query.includeNotStarted === "true" || !row.start || row.start <= today) &&
      (query.tag === undefined || hasTag(row.tags, query.tag)) &&
      whens.has(whenOf({ scheduled: row.scheduled ?? undefined, horizon: row.horizon ?? undefined }, today))
  )
  const { search } = query
  if (search === undefined) {
    const listed = (await tasksOf(db, started)).sort(order)
    return !due && whens.size === 1 && whens.has(When.TODAY)
      ? inPlanOrder(listed, (await getDayPlan(db, caller, today)).taskIds)
      : listed
  }
  const comments = await commentBodiesOf(
    db,
    started.map(({ row }) => row.id)
  )
  const matching = started.filter(({ row }) => matchesSearch({ ...row, comments: comments.get(row.id) }, search))
  return searchResults((await tasksOf(db, matching)).sort(order), search, (task) => comments.get(task.id) ?? [])
}

/** The live tasks among these that the caller can see, by id. */
export const tasksWithIds = async (db: Db, caller: Caller, ids: readonly TaskId[]): Promise<Map<TaskId, Task>> =>
  new Map((await tasksOf(db, await findTasksWithIds(db, caller.user.id, ids))).map((task) => [task.id, task]))

export const getTask = async (db: Db, caller: Caller, ref: string): Promise<Task> =>
  taskFrom(db, await findTask(db, caller.user.id, lookupOf(ref)))

export const taskActivity = async (db: Db, caller: Caller, ref: string): Promise<Activity[]> =>
  activityOf(db, (await findTask(db, caller.user.id, lookupOf(ref))).row.id)
