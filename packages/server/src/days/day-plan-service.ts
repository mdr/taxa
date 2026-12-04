import { and, eq } from "drizzle-orm"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { DayPlan } from "@taxa/shared/days/day-plan"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { dayPlans } from "../database/schema.ts"
import { dayPlanOf } from "./day-plan-rows.ts"

/** The order you mean to do a day's tasks in; none yet is an empty one. */
export const getDayPlan = async (db: Db, caller: Caller, date: IsoDate): Promise<DayPlan> => {
  const [row] = await db
    .select()
    .from(dayPlans)
    .where(and(eq(dayPlans.userId, caller.user.id), eq(dayPlans.date, date)))
  return dayPlanOf(date, row)
}
