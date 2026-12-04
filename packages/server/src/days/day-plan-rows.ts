import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { DayPlan } from "@taxa/shared/days/day-plan"
import type { DayPlanState } from "@taxa/shared/days/kind/day-plan-fields"
import type { UserId } from "@taxa/shared/ids"
import type { Held } from "@taxa/shared/kinds/operation"
import type { dayPlans } from "../database/schema.ts"

type DayPlanRow = typeof dayPlans.$inferSelect

/** A plan as operations find it; one not yet stored is empty, at version 0. */
export const heldOf = (person: UserId, date: IsoDate, row: DayPlanRow | undefined): Held<DayPlanState> => ({
  state: { userId: person, tasks: row?.items ?? [] },
  version: row?.version ?? 0,
  deletedAt: undefined,
  uncreated: false,
  name: `your plan for ${date}`
})

/** As the API shows it. */
export const dayPlanOf = (date: IsoDate, row: DayPlanRow | undefined): DayPlan => ({
  date,
  taskIds: (row?.items ?? []).map(({ id }) => id),
  version: row?.version ?? 0
})
