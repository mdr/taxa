import { and, eq, sql } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { DayPlan } from "@taxa/shared/days/day-plan"
import type { DayPlanState } from "@taxa/shared/days/kind/day-plan-fields"
import { DAY_PLAN_KIND } from "@taxa/shared/days/kind/day-plan-kind"
import { DAY_PLAN_OPERATIONS, DayPlanOp } from "@taxa/shared/days/kind/day-plan-operations"
import type { TaskId, UserId } from "@taxa/shared/ids"
import type { Instant, Version } from "@taxa/shared/units"
import type { Db } from "../database/database.ts"
import { dayPlans } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { bound, type ServerKind } from "../kinds/server-kind.ts"
import { LOG_CODES } from "../telemetry/log.ts"
import { findTasksWithIds } from "../tasks/task-store.ts"
import { dayOf, dayPlanKey, keyParts, type DayPlanKey } from "./day-plan-key.ts"
import { dayPlanOf, heldOf } from "./day-plan-rows.ts"

/** Of these tasks, those this person can see, each once, in order. */
const visibleOf = async (tx: Db, person: UserId, ids: readonly TaskId[]): Promise<TaskId[]> => {
  const visible = new Set((await findTasksWithIds(tx, person, ids)).map(({ row }) => row.id))
  return [...new Set(ids)].filter((id) => visible.has(id))
}

const where = (key: DayPlanKey): ReturnType<typeof and> => {
  const { person, date } = keyParts(key)
  return and(eq(dayPlans.userId, person), eq(dayPlans.date, date))
}

const stored = async (tx: Db, key: DayPlanKey, state: DayPlanState, version: Version, now: Instant): Promise<void> => {
  const { person, date } = keyParts(key)
  const values = { items: state.tasks, version, updatedAt: new Date(now) }
  await tx
    .insert(dayPlans)
    .values({ userId: person, date, ...values })
    .onConflictDoUpdate({ target: [dayPlans.userId, dayPlans.date], set: values })
}

/** Day plans as the server keeps them: in `day_plans`, each its person's alone, known by its date. */
export const DAY_PLAN_SERVER_KIND: ServerKind<DayPlanState, DayPlan, DayPlanKey> = {
  kind: DAY_PLAN_KIND,
  operations: {
    [DayPlanOp.SET]: bound({
      operation: DAY_PLAN_OPERATIONS.SET,
      code: LOG_CODES.dayPlan.set,
      resolve: async ({ tx, caller }, { taskIds }) => ({ taskIds: await visibleOf(tx, caller.user.id, taskIds) })
    }),
    [DayPlanOp.MOVE]: bound({
      operation: DAY_PLAN_OPERATIONS.MOVE,
      code: LOG_CODES.dayPlan.moved,
      resolve: async ({ tx, caller }, request) => {
        if ((await visibleOf(tx, caller.user.id, [request.task])).length === 0)
          throw new ProblemError(ProblemType.NOT_FOUND, `There's no task ${request.task} that you can see.`)
        return request
      }
    })
  },
  idOf: (text) => {
    const { person, date } = keyParts(text)
    return dayPlanKey(person, date)
  },
  domainOf: () => Promise.resolve(undefined),
  audience: (_tx, { userId }) => Promise.resolve({ userId }),
  find: async (tx, viewer, record) => {
    if (!viewer) throw new Error("a day plan is only found for its person")
    const key = dayPlanKey(viewer.user.id, dayOf(record))
    const { person, date } = keyParts(key)
    // Locked by its key, not its row: a plan not yet stored has none, and two changes to it must still wait for each other.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`)
    const [row] = await tx.select().from(dayPlans).where(where(key))
    return { id: key, held: heldOf(person, date, row) }
  },
  exists: () => Promise.resolve(false),
  insert: (tx, key, state, { now }) => stored(tx, key, state, 1, now),
  save: (tx, key, { outcome: { state }, version, now }) => stored(tx, key, state, version, now),
  shown: async (tx, key) => {
    const [row] = await tx.select().from(dayPlans).where(where(key))
    return dayPlanOf(keyParts(key).date, row)
  },
  logged: (plan) => ({ name: "a day plan", fields: { date: plan.date, version: plan.version } }),
  effects: () => Promise.resolve()
}
