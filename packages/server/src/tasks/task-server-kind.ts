import { eq } from "drizzle-orm"
import { taskId, uuidv7 } from "@taxa/shared/ids"
import { ChecklistChangeType } from "@taxa/shared/tasks/checklist"
import { TASK_KIND } from "@taxa/shared/tasks/kind/task-kind"
import { TASK_OPERATIONS, TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import { comments, tasks } from "../database/schema.ts"
import { domainForNewTask, fileInto, findDomain } from "../domains/domain-store.ts"
import { asAsked, bound } from "../kinds/server-kind.ts"
import { LOG_CODES } from "../telemetry/log.ts"
import { followsOnIdFor, refuseLoop } from "./follow-ons.ts"
import { commentWithChange } from "./change-comments.ts"
import { refuseDeletedDomain, taskEffects, type TaskServerKind } from "./task-effects.ts"
import { deletionValues, heldOf, horizonSetAtFor, valuesOf } from "./task-rows.ts"
import { findAnyTask, findTask, taskIdExists } from "./task-store.ts"
import { lookupOf } from "./task-lookup.ts"
import { taskFrom } from "./tasks-shown.ts"
import { KindName } from "@taxa/shared/kinds/kind"

const operations: TaskServerKind["operations"] = {
  [TaskOp.CREATE]: bound({
    operation: TASK_OPERATIONS.CREATE,
    code: LOG_CODES.task.created,
    resolve: async ({ tx, caller }, { id: _id, domain, followsOn, ...request }, { id }) => ({
      ...request,
      domainId: (await fileInto(tx, await domainForNewTask(tx, caller.user.id, domain))).id,
      followsOnId: followsOn === undefined ? undefined : await followsOnIdFor(tx, caller, followsOn, id)
    })
  }),
  [TaskOp.UPDATE]: bound({
    operation: TASK_OPERATIONS.UPDATE,
    code: LOG_CODES.task.updated,
    resolve: async ({ tx, caller }, { set: { domain, followsOn, ...set }, ...request }, { id }) => ({
      ...request,
      set: {
        ...set,
        domainId:
          domain === undefined ? undefined : (await fileInto(tx, await findDomain(tx, caller.user.id, domain))).id,
        followsOnId: followsOn === undefined ? undefined : await followsOnIdFor(tx, caller, followsOn, id)
      }
    })
  }),
  [TaskOp.STATUS]: bound({
    operation: TASK_OPERATIONS.STATUS,
    code: LOG_CODES.task.statusChanged,
    resolve: asAsked
  }),
  [TaskOp.OCCURRENCE]: bound({
    operation: TASK_OPERATIONS.OCCURRENCE,
    code: LOG_CODES.task.occurrenceRecorded,
    resolve: asAsked
  }),
  [TaskOp.CHECKLIST]: bound({
    operation: TASK_OPERATIONS.CHECKLIST,
    code: LOG_CODES.task.checklistChanged,
    // The task an item's made into has its id before the item is linked to it.
    resolve: ({ now }, request) =>
      Promise.resolve(
        request.type === ChecklistChangeType.MAKE_TASK
          ? { ...request, taskId: request.taskId ?? taskId(uuidv7(now)) }
          : request
      )
  }),
  [TaskOp.RENAME_TAG]: bound({
    operation: TASK_OPERATIONS.RENAME_TAG,
    code: LOG_CODES.task.updated,
    resolve: asAsked
  })
}

/** Tasks as the server keeps them: in `tasks`, seen through their domain's members and their Inbox's owner. */
export const TASK_SERVER_KIND: TaskServerKind = {
  kind: TASK_KIND,
  operations,
  codes: { deleted: LOG_CODES.task.deleted, restored: LOG_CODES.task.restored, undone: LOG_CODES.task.undone },
  idOf: taskId,
  entityOf: (id) => id,
  domainOf: (_tx, { domainId }) => Promise.resolve(domainId),
  audience: (_tx, { domainId, inboxUserId }) => Promise.resolve({ domainId, userId: inboxUserId }),
  children: async (tx, id) =>
    (await tx.select({ id: comments.id, version: comments.version }).from(comments).where(eq(comments.taskId, id))).map(
      (comment) => ({ kind: KindName.COMMENT, ...comment })
    ),
  find: async (tx, viewer, record) => {
    const lookup = lookupOf(record)
    const found = viewer ? await findTask(tx, viewer.user.id, lookup, true) : await findAnyTask(tx, lookup, true)
    return { id: found.row.id, held: heldOf(found) }
  },
  exists: taskIdExists,
  insert: async (tx, id, state, { now, madeAt }) => {
    await tx.insert(tasks).values({
      id,
      ...valuesOf(state),
      horizonSetAt: horizonSetAtFor(state, now),
      createdAt: new Date(madeAt),
      updatedAt: new Date(now),
      version: 1
    })
  },
  save: async (tx, id, { outcome: { state, deletion, changes }, version, now }) => {
    await tx
      .update(tasks)
      .set({
        ...valuesOf(state),
        ...(deletion && deletionValues(deletion, now)),
        // When it last went into soon or someday, or came out: bookkeeping, not a change to log.
        ...(changes["horizon"] && { horizonSetAt: horizonSetAtFor(state, now) }),
        updatedAt: new Date(now),
        version
      })
      .where(eq(tasks.id, id))
  },
  shown: async (tx, id) => taskFrom(tx, await findAnyTask(tx, { type: "ID", id })),
  logged: (task) => ({
    name: task.ref,
    fields: { taskId: task.id, taskRef: task.ref, domainId: task.domainId, version: task.version }
  }),
  effects: taskEffects,
  unchanged: (run, id, request) => commentWithChange(run, id, undefined, request),
  refuseUndo: async (tx, change, name, id) => {
    await refuseDeletedDomain(tx, change, name)
    await refuseLoop(tx, change, name, id)
  }
}
