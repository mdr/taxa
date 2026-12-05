import { and, asc, eq, gt, isNull, or, type SQL } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { CommentId, DomainId, EventId, SessionId, TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { Caller } from "../auth/caller.ts"
import { commentFrom, commentsOf, findComment } from "../comments/comment-store.ts"
import type { Db } from "../database/database.ts"
import { comments, dayPlans, domainMembers, events, sessions, tasks } from "../database/schema.ts"
import { dayPlanKey, keyParts } from "../days/day-plan-key.ts"
import { dayPlanOf } from "../days/day-plan-rows.ts"
import { eventFrom, eventsOf, findEvent } from "../events/event-store.ts"
import { ProblemError } from "../http/problem-error.ts"
import { recordOf } from "../sessions/session-rows.ts"
import { findSession, shownSession } from "../sessions/session-server-kind.ts"
import { findTask, visibleTasksAfter } from "../tasks/task-store.ts"
import { taskFrom, tasksOf } from "../tasks/tasks-shown.ts"

/** Where a page of a snapshot starts and ends, and the one domain it's for, when it's for one. */
interface PageAsked {
  after: string | undefined
  limit: number
  domainId: DomainId | undefined
}

/** How the feed reads a kind: one record as someone may see it, and a page of all they may see. */
export interface FeedKind {
  /** The record as the API shows it, or nothing if they can't see it (or it's gone for good). */
  read(tx: Db, viewer: Caller, id: string): Promise<unknown>
  /** What they can see, deleted or not, in order of id. */
  page(tx: Db, viewer: Caller, asked: PageAsked): Promise<{ id: string; value: unknown }[]>
}

/** Nothing, if it's not there for them to see. */
const seen = async <T>(find: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await find()
  } catch (error) {
    if (error instanceof ProblemError && error.problem.type === ProblemType.NOT_FOUND) return undefined
    throw error
  }
}

const after = (column: Parameters<typeof gt>[0], id: string | undefined): SQL | undefined =>
  id === undefined ? undefined : gt(column, id)

/** In one of their domains, and not in someone else's Inbox: whose comments they see. */
const taskSeenBy = (viewer: Caller): SQL | undefined =>
  and(or(isNull(tasks.inboxUserId), eq(tasks.inboxUserId, viewer.user.id)), isNull(tasks.purgedAt))

const withIds = <T extends { id: string }>(values: T[]): { id: string; value: T }[] =>
  values.map((value) => ({ id: value.id, value }))

const TASKS: FeedKind = {
  // One taken back by an undo is gone: it isn't in the bin either.
  read: (tx, viewer, id) =>
    seen(async () => {
      const found = await findTask(tx, viewer.user.id, { type: "ID", id: id as TaskId })
      return found.row.uncreated ? undefined : taskFrom(tx, found)
    }),
  page: async (tx, viewer, { after: from, limit, domainId }) =>
    withIds(
      await tasksOf(
        tx,
        await visibleTasksAfter(tx, viewer.user.id, { after: from as TaskId | undefined, limit, domainId })
      )
    )
}

const EVENTS: FeedKind = {
  read: (tx, viewer, id) => seen(async () => eventFrom(tx, await findEvent(tx, viewer, id as EventId))),
  page: async (tx, viewer, { after: from, limit, domainId }) => {
    const rows = await tx
      .select({ event: events })
      .from(events)
      .innerJoin(
        domainMembers,
        and(eq(domainMembers.domainId, events.domainId), eq(domainMembers.userId, viewer.user.id))
      )
      .where(and(after(events.id, from), domainId === undefined ? undefined : eq(events.domainId, domainId)))
      .orderBy(asc(events.id))
      .limit(limit)
    return withIds(
      await eventsOf(
        tx,
        rows.map(({ event }) => event)
      )
    )
  }
}

const COMMENTS: FeedKind = {
  read: (tx, viewer, id) => seen(async () => commentFrom(tx, await findComment(tx, viewer, id as CommentId))),
  page: async (tx, viewer, { after: from, limit, domainId }) => {
    const rows = await tx
      .select({ comment: comments })
      .from(comments)
      .innerJoin(tasks, eq(tasks.id, comments.taskId))
      .innerJoin(
        domainMembers,
        and(eq(domainMembers.domainId, tasks.domainId), eq(domainMembers.userId, viewer.user.id))
      )
      .where(
        and(
          taskSeenBy(viewer),
          after(comments.id, from),
          domainId === undefined ? undefined : eq(tasks.domainId, domainId)
        )
      )
      .orderBy(asc(comments.id))
      .limit(limit)
    return withIds(
      await commentsOf(
        tx,
        rows.map(({ comment }) => comment)
      )
    )
  }
}

const DAY_PLANS: FeedKind = {
  read: async (tx, viewer, id) => {
    const { person, date } = keyParts(id)
    if (person !== viewer.user.id) return undefined
    const [row] = await tx
      .select()
      .from(dayPlans)
      .where(and(eq(dayPlans.userId, person), eq(dayPlans.date, date)))
    return dayPlanOf(date, row)
  },
  // A person's own: not part of any domain's snapshot.
  page: async (tx, viewer, { after: from, limit, domainId }) => {
    if (domainId !== undefined) return []
    const rows = await tx
      .select()
      .from(dayPlans)
      .where(
        and(
          eq(dayPlans.userId, viewer.user.id),
          from === undefined ? undefined : gt(dayPlans.date, keyParts(from).date)
        )
      )
      .orderBy(asc(dayPlans.date))
      .limit(limit)
    return rows.map((row) => ({ id: dayPlanKey(row.userId, row.date), value: dayPlanOf(row.date, row) }))
  }
}

const SESSIONS: FeedKind = {
  read: (tx, viewer, id) => seen(async () => shownSession(tx, await findSession(tx, viewer, id as SessionId))),
  page: async (tx, viewer, { after: from, limit, domainId }) => {
    if (domainId !== undefined) return []
    const rows = await tx
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, viewer.user.id), after(sessions.id, from)))
      .orderBy(asc(sessions.id))
      .limit(limit)
    return withIds(await Promise.all(rows.map((row) => shownSession(tx, recordOf(row)))))
  }
}

export const FEED_KINDS: Record<KindName, FeedKind> = {
  [KindName.TASK]: TASKS,
  [KindName.EVENT]: EVENTS,
  [KindName.COMMENT]: COMMENTS,
  [KindName.DAY_PLAN]: DAY_PLANS,
  [KindName.SESSION]: SESSIONS
}
