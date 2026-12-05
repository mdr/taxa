import { getDayPlan } from "../days/day-plan-service.ts"
import type { Activity } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { dateIn } from "@taxa/shared/dates/plain-date"
import type { DomainId, TaskId } from "@taxa/shared/ids"
import type { ListTasksQuery } from "@taxa/shared/tasks/task-requests"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import {
  inTodaysOrder,
  lastDeletedFirst,
  listedTasks,
  ListQueryError,
  statusesOf
} from "@taxa/shared/tasks/listing/task-listing"
import type { Instant } from "@taxa/shared/units"
import { activityOf } from "../activity/activity-store.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { findDomain } from "../domains/domain-store.ts"
import { ProblemError } from "../http/problem-error.ts"
import { lookupOf } from "./task-lookup.ts"
import { findTask, findTasks } from "./task-store.ts"
import { taskFrom, tasksOf } from "./tasks-shown.ts"
import { commentBodiesOf } from "../comments/comment-store.ts"

/** The bin: deleted tasks, in a domain if asked, the last deleted first. */
const deletedTasks = async (db: Db, caller: Caller, domainId: DomainId | undefined): Promise<Task[]> => {
  const found = await findTasks(db, caller.user.id, {
    domainId,
    statuses: Object.values(TaskStatus),
    inbox: undefined,
    deleted: true
  })
  return (await tasksOf(db, found)).sort(lastDeletedFirst)
}

export const listTasks = async (db: Db, caller: Caller, query: ListTasksQuery, now: Instant): Promise<Task[]> => {
  const domainId = query.domain === undefined ? undefined : (await findDomain(db, caller.user.id, query.domain)).id
  if (query.deleted === "true") return deletedTasks(db, caller, domainId)
  const followsOnId =
    query.followsOn === undefined ? undefined : (await findTask(db, caller.user.id, lookupOf(query.followsOn))).row.id
  const today = dateIn(caller.user.timeZone, now)
  return asProblem(async () => {
    const found = await tasksOf(
      db,
      await findTasks(db, caller.user.id, {
        domainId,
        statuses: statusesOf(query),
        inbox: query.inbox === undefined ? undefined : query.inbox === "true",
        followsOnId
      })
    )
    const comments =
      query.search === undefined
        ? new Map<TaskId, string[]>()
        : await commentBodiesOf(
            db,
            found.map(({ id }) => id)
          )
    const planned = inTodaysOrder(query) ? (await getDayPlan(db, caller, today)).taskIds : []
    return listedTasks(found, query, { today, planned: () => planned, commentsOf: (id) => comments.get(id) ?? [] })
  })
}

/** A list query naming a status or when there isn't is the caller's mistake. */
const asProblem = async <T>(list: () => Promise<T>): Promise<T> => {
  try {
    return await list()
  } catch (error) {
    if (error instanceof ListQueryError) throw new ProblemError(ProblemType.INVALID_REQUEST, error.message)
    throw error
  }
}

export const getTask = async (db: Db, caller: Caller, ref: string): Promise<Task> =>
  taskFrom(db, await findTask(db, caller.user.id, lookupOf(ref)))

export const taskActivity = async (db: Db, caller: Caller, ref: string): Promise<Activity[]> =>
  activityOf(db, (await findTask(db, caller.user.id, lookupOf(ref))).row.id)
