import type { z } from "zod"
import { ProblemType } from "../../api/problem.ts"
import type { TaskId } from "../../ids.ts"
import { changesBetween } from "../../kinds/changes.ts"
import { Refusal, type ChangingOperation, type Outcome } from "../../kinds/operation.ts"
import { indexAfter, indexBefore, ordered, positionsAt, spacedPositions } from "../../kinds/positions.ts"
import { MOST_PLANNED, MoveInDayPlanRequestSchema, SetDayPlanRequestSchema } from "../day-plan.ts"
import { DAY_PLAN_FIELDS, type DayPlanState, type PlannedDayTask } from "./day-plan-fields.ts"

export enum DayPlanOp {
  /** Replaces the whole order: what `PUT` asks. */
  SET = "SET",
  /** Moves one task, the rest staying where they are. */
  MOVE = "MOVE"
}

type SetDayPlan = z.infer<typeof SetDayPlanRequestSchema>
type MoveInDayPlan = z.infer<typeof MoveInDayPlanRequestSchema>

const outcomeOf = (before: DayPlanState, tasks: readonly PlannedDayTask[]): Outcome<DayPlanState> => {
  const after = { ...before, tasks }
  return { state: after, changes: changesBetween(DAY_PLAN_FIELDS, before, after) }
}

const unchanged = (state: DayPlanState): Outcome<DayPlanState> => ({ state, changes: {} })

/** The order given, each task once: the server has left out those the asker can't see. */
const set: ChangingOperation<DayPlanState, SetDayPlan, SetDayPlan> = {
  request: SetDayPlanRequestSchema,
  creates: false,
  effects: false,
  offline: true,
  apply: ({ state }, { taskIds }) => {
    const ids = [...new Set(taskIds)]
    if (ids.length === state.tasks.length && ids.every((id, index) => state.tasks[index]!.id === id))
      return unchanged(state)
    const positions = spacedPositions(ids.length)
    return outcomeOf(
      state,
      ids.map((id, index) => ({ id, position: positions[index]! }))
    )
  }
}

/** One task put after another, before another, or first: a task not in the plan joins it. */
const move: ChangingOperation<DayPlanState, MoveInDayPlan, MoveInDayPlan> = {
  request: MoveInDayPlanRequestSchema,
  creates: false,
  effects: false,
  offline: true,
  apply: ({ state }, { task, after, before }) => {
    if (after !== undefined && before !== undefined)
      throw new Refusal(ProblemType.INVALID_REQUEST, "A task goes after one task or before one, not both.")
    const rest = state.tasks.filter(({ id }) => id !== task)
    const at = before === undefined ? indexAfter(rest, after) : indexBefore(rest, before)
    const was = state.tasks.findIndex(({ id }) => id === task)
    if (after === task || before === task || was === at) return unchanged(state)
    if (was < 0 && rest.length >= MOST_PLANNED)
      throw new Refusal(ProblemType.INVALID_REQUEST, `A day's plan holds at most ${MOST_PLANNED} tasks.`)
    const [position] = positionsAt(rest, at, 1)
    return outcomeOf(state, ordered([...rest, { id: task, position: position! }]))
  }
}

/** What can be done to a day's plan. It can't be deleted, and keeps no history: a move's inverse is a move. */
export const DAY_PLAN_OPERATIONS = { [DayPlanOp.SET]: set, [DayPlanOp.MOVE]: move }

/** The tasks in a plan, in order. */
export const plannedIds = ({ tasks }: DayPlanState): TaskId[] => tasks.map(({ id }) => id)
