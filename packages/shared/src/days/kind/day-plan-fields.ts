import { MergeRule, type FieldRule } from "../../kinds/kind.ts"
import type { Position } from "../../kinds/positions.ts"
import type { TaskId, UserId } from "../../ids.ts"

/** A task in a day's plan, in its place. */
export interface PlannedDayTask {
  /** The task's id, which is the item's. */
  id: TaskId
  position: Position
}

/** A person's plan for a day: the order they mean to do its tasks in. Its key is its date. */
export interface DayPlanState {
  userId: UserId
  /** In order. */
  tasks: readonly PlannedDayTask[]
}

export const DAY_PLAN_FIELDS: Record<keyof DayPlanState, FieldRule> = {
  userId: { rule: MergeRule.VALUE, label: "person", server: true },
  tasks: { rule: MergeRule.LIST, label: "order" }
}
