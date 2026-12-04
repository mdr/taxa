import { KeyRule, KindName, ScopeType, type Kind } from "../../kinds/kind.ts"
import { DAY_PLAN_FIELDS, type DayPlanState } from "./day-plan-fields.ts"
import { DAY_PLAN_OPERATIONS } from "./day-plan-operations.ts"

/** A person's plan for a day, as a synced kind: theirs alone, known by its date, never deleted, with no history. */
export const DAY_PLAN_KIND: Kind<DayPlanState> = {
  name: KindName.DAY_PLAN,
  noun: "day plan",
  format: 1,
  key: KeyRule.NATURAL,
  scope: { type: ScopeType.PERSON, person: "userId" },
  fields: DAY_PLAN_FIELDS,
  operations: DAY_PLAN_OPERATIONS,
  history: undefined
}
