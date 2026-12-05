import type { Domain } from "@taxa/shared/domains/domain"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { DomainId, TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { couldList, lastDeletedFirst, listedTasks, ListQueryError } from "@taxa/shared/tasks/listing/task-listing"
import type { ListTasksQuery } from "@taxa/shared/tasks/task-requests"
import type { Task } from "@taxa/shared/tasks/task"
import { failed, loaded, type Loaded } from "../store/store-hooks.ts"
import type { Records } from "../store/store-records.ts"

/** A domain named by id, prefix or name, as the API takes it. */
const domainNamed = (domains: readonly Domain[], name: string): DomainId | undefined =>
  domains.find(
    (domain) =>
      domain.id === name ||
      domain.prefix.toLowerCase() === name.toLowerCase() ||
      domain.name.toLowerCase() === name.toLowerCase()
  )?.id

/** A task named by id, ref or number. */
export const taskNamed = (tasks: Iterable<Task>, name: string): Task | undefined => {
  const wanted = name.toUpperCase()
  for (const task of tasks)
    if (task.id === name || task.ref.toUpperCase() === wanted || String(task.number) === name) return task
  return undefined
}

/** What each task's comments say, oldest first, those deleted left out: what a search looks in. */
const commentBodies = (records: Records): Map<TaskId, string[]> => {
  const bodies = new Map<TaskId, string[]>()
  const live = [...records[KindName.COMMENT].values()].filter((comment) => comment.deletedAt === undefined)
  for (const comment of live.sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    bodies.set(comment.taskId, [...(bodies.get(comment.taskId) ?? []), comment.body])
  return bodies
}

const NOT_FOUND_ANYWHERE: Loaded<Task[]> = loaded([])

/**
 * A list of tasks worked out from the copy, as the server would answer it:
 * the same shared rules, over the tasks its person can see.
 */
export const storedList = (
  records: Records,
  domains: readonly Domain[],
  query: ListTasksQuery,
  today: IsoDate
): Loaded<Task[]> => {
  const tasks = [...records[KindName.TASK].values()]
  const domainId = query.domain === undefined ? undefined : domainNamed(domains, query.domain)
  if (query.domain !== undefined && domainId === undefined) return NOT_FOUND_ANYWHERE
  const followsOn = query.followsOn === undefined ? undefined : taskNamed(tasks, query.followsOn)
  if (query.followsOn !== undefined && followsOn === undefined) return NOT_FOUND_ANYWHERE
  try {
    const found = tasks.filter((task) => couldList(task, query, { domainId, followsOnId: followsOn?.id }))
    if (query.deleted === "true") return loaded(found.sort(lastDeletedFirst))
    const bodies = query.search === undefined ? new Map<TaskId, string[]>() : commentBodies(records)
    return loaded(
      listedTasks(found, query, {
        today,
        planned: () => [...records[KindName.DAY_PLAN].values()].find((plan) => plan.date === today)?.taskIds ?? [],
        commentsOf: (id) => bodies.get(id) ?? []
      })
    )
  } catch (error) {
    if (error instanceof ListQueryError) return failed(error)
    throw error
  }
}
