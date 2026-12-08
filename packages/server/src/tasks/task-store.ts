import { and, asc, eq, gt, inArray, isNotNull, isNull, or, type SQL } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { DomainPrefix } from "@taxa/shared/domains/domain"
import type { DomainId, TaskId, UserId } from "@taxa/shared/ids"
import type { TaskLookup } from "@taxa/shared/tasks/task-ref"
import type { TaskStatus } from "@taxa/shared/tasks/task"
import type { Db } from "../database/database.ts"
import { domainMembers, domains, tasks } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { foundOf, type TaskRow } from "./task-rows.ts"

export interface FoundTask {
  row: TaskRow
  prefix: DomainPrefix
}

// Returns Drizzle's query builder, whose type is too intricate to write out.
// oxlint-disable-next-line typescript/explicit-function-return-type
const selectVisible = (db: Db, userId: UserId, where: SQL | undefined) =>
  // In a domain they're a member of, and not in someone else's Inbox.
  db
    .select({ row: tasks, prefix: domains.prefix })
    .from(tasks)
    .innerJoin(domains, eq(domains.id, tasks.domainId))
    .innerJoin(domainMembers, and(eq(domainMembers.domainId, tasks.domainId), eq(domainMembers.userId, userId)))
    .where(and(or(isNull(tasks.inboxUserId), eq(tasks.inboxUserId, userId)), isNull(tasks.purgedAt), where))

/**
 * A task this person can see, named by ref. `forUpdate` locks it until the
 * transaction ends, so concurrent changes to it happen one after another.
 */
export const findTask = async (db: Db, userId: UserId, ref: TaskLookup, forUpdate = false): Promise<FoundTask> => {
  const byRef = ref.type === "ID" ? eq(tasks.id, ref.id) : eq(tasks.number, ref.number)
  const query = selectVisible(db, userId, byRef)
  const [found] = forUpdate ? await query.for("update", { of: tasks }) : await query
  if (!found) {
    const name = ref.type === "ID" ? ref.id : String(ref.number)
    throw new ProblemError(ProblemType.NOT_FOUND, `There's no task ${name} that you can see.`)
  }
  return foundOf(found)
}

/** A task named by ref, whoever can see it, locked until the transaction ends: for what the server does itself. */
export const findAnyTask = async (db: Db, ref: TaskLookup, forUpdate = false): Promise<FoundTask> => {
  const query = db
    .select({ row: tasks, prefix: domains.prefix })
    .from(tasks)
    .innerJoin(domains, eq(domains.id, tasks.domainId))
    .where(ref.type === "ID" ? eq(tasks.id, ref.id) : eq(tasks.number, ref.number))
  const [found] = forUpdate ? await query.for("update", { of: tasks }) : await query
  if (!found) throw new ProblemError(ProblemType.NOT_FOUND, "There's no such task.")
  return foundOf(found)
}

export interface TaskFilter {
  domainId: DomainId | undefined
  statuses: readonly TaskStatus[]
  inbox: boolean | undefined
  /** Only those that follow on from this task. */
  followsOnId?: TaskId | undefined
  /** The deleted ones instead of the live ones. */
  deleted?: boolean
}

/** The live tasks this person can see that match, or the deleted ones. */
export const findTasks = async (
  db: Db,
  userId: UserId,
  { domainId, statuses, inbox, followsOnId, deleted = false }: TaskFilter
): Promise<FoundTask[]> =>
  (
    await selectVisible(
      db,
      userId,
      and(
        deleted ? and(isNotNull(tasks.deletedAt), eq(tasks.uncreated, false)) : isNull(tasks.deletedAt),
        inArray(tasks.status, [...statuses]),
        domainId === undefined ? undefined : eq(tasks.domainId, domainId),
        followsOnId === undefined ? undefined : eq(tasks.followsOnId, followsOnId),
        inbox === undefined ? undefined : inbox ? isNotNull(tasks.inboxUserId) : isNull(tasks.inboxUserId)
      )
    )
  ).map(foundOf)

export const taskIdExists = async (db: Db, id: TaskId): Promise<boolean> =>
  (await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id))).length > 0

/** A task if it's live and this person can see it, locked until the transaction ends. */
export const findLiveTaskForUpdate = async (tx: Db, userId: UserId, id: TaskId): Promise<FoundTask | undefined> => {
  const [found] = await selectVisible(tx, userId, and(isNull(tasks.deletedAt), eq(tasks.id, id))).for("update", {
    of: tasks
  })
  return found && foundOf(found)
}

/** The live tasks among these that this person can see. */
export const findTasksWithIds = async (db: Db, userId: UserId, ids: readonly TaskId[]): Promise<FoundTask[]> =>
  ids.length === 0
    ? []
    : (await selectVisible(db, userId, and(isNull(tasks.deletedAt), inArray(tasks.id, [...ids])))).map(foundOf)

/** A page of the tasks this person can see, deleted or not, by id: for a snapshot. */
export const visibleTasksAfter = async (
  db: Db,
  userId: UserId,
  { after, limit, domainId }: { after: TaskId | undefined; limit: number; domainId: DomainId | undefined }
): Promise<FoundTask[]> =>
  (
    await selectVisible(
      db,
      userId,
      and(
        eq(tasks.uncreated, false),
        after === undefined ? undefined : gt(tasks.id, after),
        domainId === undefined ? undefined : eq(tasks.domainId, domainId)
      )
    )
      .orderBy(asc(tasks.id))
      .limit(limit)
  ).map(foundOf)
