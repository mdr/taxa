import { describe, expect, it } from "vite-plus/test"
import { taskId, userId, type TaskId } from "../../ids.ts"
import type { Held, OpContext } from "../../kinds/operation.ts"
import type { DayPlanState } from "./day-plan-fields.ts"
import { DAY_PLAN_OPERATIONS, plannedIds } from "./day-plan-operations.ts"

const MATT = userId("0190a1b2-0000-7000-8000-000000000001")
const TAP = taskId("0190a1b2-0000-7000-8000-000000000011")
const QUOTE = taskId("0190a1b2-0000-7000-8000-000000000012")
const MOT = taskId("0190a1b2-0000-7000-8000-000000000013")
const GONE = taskId("0190a1b2-0000-7000-8000-000000000019")

const CONTEXT: OpContext = {
  newId: () => "0190a1b2-0000-7000-8000-0000000000ff",
  actor: { userId: MATT, agentId: undefined, agentContext: undefined },
  today: "2026-01-05",
  now: Date.UTC(2026, 0, 5, 9)
}

const held = (state: DayPlanState): Held<DayPlanState> => ({
  state,
  version: 1,
  deletedAt: undefined,
  uncreated: false,
  name: "your plan for 2026-01-05"
})

const EMPTY: DayPlanState = { userId: MATT, tasks: [] }

const setTo = (state: DayPlanState, taskIds: TaskId[]): DayPlanState =>
  DAY_PLAN_OPERATIONS.SET.apply(held(state), { taskIds }, CONTEXT).state

const moved = (state: DayPlanState, task: TaskId, after?: TaskId): DayPlanState =>
  DAY_PLAN_OPERATIONS.MOVE.apply(held(state), { task, after }, CONTEXT).state

const movedBefore = (state: DayPlanState, task: TaskId, before: TaskId): DayPlanState =>
  DAY_PLAN_OPERATIONS.MOVE.apply(held(state), { task, before }, CONTEXT).state

const PLAN = setTo(EMPTY, [TAP, QUOTE, MOT])

describe("a day's plan", () => {
  it("is set whole, each task once, and setting the same order changes nothing", () => {
    expect(plannedIds(setTo(EMPTY, [TAP, QUOTE, TAP]))).toEqual([TAP, QUOTE])
    expect(DAY_PLAN_OPERATIONS.SET.apply(held(PLAN), { taskIds: [TAP, QUOTE, MOT] }, CONTEXT).changes).toEqual({})
  })

  it("moves one task by its position alone, the rest where they were", () => {
    const after = moved(PLAN, TAP, MOT)
    expect(plannedIds(after)).toEqual([QUOTE, MOT, TAP])
    expect(after.tasks.filter(({ id }) => id !== TAP)).toEqual(PLAN.tasks.filter(({ id }) => id !== TAP))
  })

  it("keeps both of two moves made from the same order", () => {
    expect(plannedIds(moved(moved(PLAN, MOT), TAP, QUOTE))).toEqual([MOT, QUOTE, TAP])
  })

  it("moves a task last when the one to go after isn't in it, and adds one that wasn't", () => {
    expect(plannedIds(moved(PLAN, TAP, GONE))).toEqual([QUOTE, MOT, TAP])
    expect(plannedIds(moved(setTo(EMPTY, [TAP]), QUOTE))).toEqual([QUOTE, TAP])
  })

  it("moves a task before another, or last if that one's gone, but not before one and after another", () => {
    expect(plannedIds(movedBefore(PLAN, MOT, QUOTE))).toEqual([TAP, MOT, QUOTE])
    // Dragged up to just above the quote, while the tap's moved elsewhere: still just above the quote.
    expect(plannedIds(movedBefore(moved(PLAN, QUOTE), MOT, TAP))).toEqual([QUOTE, MOT, TAP])
    expect(plannedIds(movedBefore(PLAN, TAP, GONE))).toEqual([QUOTE, MOT, TAP])
    expect(() => DAY_PLAN_OPERATIONS.MOVE.apply(held(PLAN), { task: MOT, after: TAP, before: QUOTE }, CONTEXT)).toThrow(
      "not both"
    )
  })

  it("changes nothing moving a task to where it is", () => {
    expect(DAY_PLAN_OPERATIONS.MOVE.apply(held(PLAN), { task: QUOTE, after: TAP }, CONTEXT).changes).toEqual({})
    expect(DAY_PLAN_OPERATIONS.MOVE.apply(held(PLAN), { task: TAP }, CONTEXT).changes).toEqual({})
  })
})
