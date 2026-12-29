import { describe, expect, it } from "vite-plus/test"
import type { IsoDate } from "../../dates/plain-date.ts"
import { domainId, occurrenceId, userId } from "../../ids.ts"
import { Refusal, type OpContext } from "../../kinds/operation.ts"
import { MissedDays, OccurrenceOutcome, repeatOf, RepeatFrom, RepeatUnit, type RepeatRequest } from "../repeat.ts"
import { Priority, TaskStatus, type OccurrenceDay } from "../task.ts"
import type { TaskState } from "./task-fields.ts"
import { occurrenceRecorded, occurrenceSet, type Recorded, type Setting } from "./task-repeating.ts"

const MATT = userId("0190a1b2-0000-7000-8000-000000000001")
const NEW_ID = occurrenceId("0190a1b2-0000-7000-8000-0000000000ff")
const RECORDED_ID = occurrenceId("0190a1b2-0000-7000-8000-0000000000aa")

// Wednesday 7 January 2026.
const CONTEXT: OpContext = {
  newId: () => NEW_ID,
  actor: { userId: MATT, agentId: undefined, agentContext: undefined },
  today: "2026-01-07",
  now: Date.UTC(2026, 0, 7, 10, 0)
}

const DAILY: RepeatRequest = { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }

const makeState = (scheduled: IsoDate, rule: RepeatRequest = DAILY, starts: IsoDate = "2026-01-01"): TaskState => ({
  domainId: domainId("0190a1b2-0000-7000-8000-00000000000a"),
  inboxUserId: undefined,
  title: "Study Anki cards",
  notes: "",
  status: TaskStatus.OPEN,
  priority: Priority.NORMAL,
  due: undefined,
  scheduled,
  scheduledTime: undefined,
  start: undefined,
  estimateMinutes: undefined,
  energy: undefined,
  horizon: undefined,
  tags: [],
  checklist: [],
  repeat: repeatOf(rule, starts),
  followsOnId: undefined,
  inProgressBy: undefined,
  waitingOn: undefined,
  followUp: undefined,
  completedAt: undefined,
  cancelledAt: undefined,
  cancelledReason: undefined
})

const setting = (date: IsoDate, fields: Partial<Setting> = {}): Setting => ({
  date,
  outcome: OccurrenceOutcome.DONE,
  recorded: undefined,
  ...fields
})

const missed = (on: IsoDate): Recorded => ({ id: RECORDED_ID, outcome: OccurrenceOutcome.MISSED, on })

const refusal = (run: () => unknown): string => {
  try {
    run()
  } catch (error) {
    if (error instanceof Refusal) return error.message
    throw error
  }
  throw new Error("it wasn't refused")
}

describe("occurrenceSet", () => {
  it("corrects a day recorded as missed, done on the day, without moving the task on", () => {
    const state = makeState("2026-01-07")
    const { state: after, changes } = occurrenceSet(
      state,
      "P-49",
      setting("2026-01-05", { recorded: missed("2026-01-06") }),
      [],
      CONTEXT
    )
    expect(after).toEqual(state)
    expect(changes).toEqual({
      occurrence: {
        from: { id: RECORDED_ID, date: "2026-01-05", outcome: OccurrenceOutcome.MISSED, on: "2026-01-06" },
        to: { id: NEW_ID, date: "2026-01-05", outcome: OccurrenceOutcome.DONE, on: "2026-01-05" }
      }
    })
  })

  it("changes nothing asked for what's recorded already, unless the day it was done is different", () => {
    const state = makeState("2026-01-07")
    const done: Recorded = { id: RECORDED_ID, outcome: OccurrenceOutcome.DONE, on: "2026-01-06" }
    expect(occurrenceSet(state, "P-49", setting("2026-01-05", { recorded: done }), [], CONTEXT).changes).toEqual({})
    const moved = occurrenceSet(state, "P-49", setting("2026-01-05", { recorded: done, on: "2026-01-05" }), [], CONTEXT)
    expect(moved.changes["occurrence"]?.to).toMatchObject({ on: "2026-01-05" })
  })

  it("records a day missed but not yet recorded as asked, catching the others up as missed", () => {
    const { state, changes } = occurrenceSet(makeState("2026-01-04"), "P-49", setting("2026-01-05"), [], CONTEXT)
    expect(state.scheduled).toBe("2026-01-07")
    expect(changes["scheduled"]).toEqual({ from: "2026-01-04", to: "2026-01-07" })
    expect(changes["missed"]).toEqual({
      to: [
        { id: NEW_ID, date: "2026-01-04" },
        { id: NEW_ID, date: "2026-01-06" }
      ]
    })
    expect(changes["occurrence"]).toEqual({
      to: { id: NEW_ID, date: "2026-01-05", outcome: OccurrenceOutcome.DONE, on: "2026-01-05" }
    })
  })

  it("does the one it's at, and moves it on", () => {
    const { state, changes } = occurrenceSet(makeState("2026-01-07"), "P-49", setting("2026-01-07"), [], CONTEXT)
    expect(state.scheduled).toBe("2026-01-08")
    expect(changes["occurrence"]?.to).toMatchObject({ date: "2026-01-07", on: "2026-01-07" })
  })

  it("counts the next from the day it was done, for a rule from completion", () => {
    const every3 = { every: 3, unit: RepeatUnit.DAY, from: RepeatFrom.COMPLETION }
    const state = makeState("2026-01-05", every3)
    const { state: after, changes } = occurrenceSet(
      state,
      "P-49",
      setting("2026-01-05", { on: "2026-01-04" }),
      [],
      CONTEXT
    )
    expect(after.scheduled).toBe("2026-01-07")
    expect(changes["occurrence"]?.to).toMatchObject({ date: "2026-01-05", on: "2026-01-04" })
  })

  it("refuses a day to come, one before it started, one it doesn't come round, and one after where it's at", () => {
    const state = makeState("2026-01-07")
    expect(refusal(() => occurrenceSet(state, "P-49", setting("2026-01-08"), [], CONTEXT))).toBe(
      "Thu 8 Jan hasn't come round yet: do it on the day."
    )
    expect(refusal(() => occurrenceSet(state, "P-49", setting("2026-01-06", { on: "2026-01-08" }), [], CONTEXT))).toBe(
      "Thu 8 Jan hasn't come yet: it can't have been done then."
    )
    expect(refusal(() => occurrenceSet(state, "P-49", setting("2025-12-31"), [], CONTEXT))).toBe(
      "P-49 repeats from Thu 1 Jan: there's no occurrence before then."
    )
    const mondays = makeState(
      "2026-01-12",
      { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE },
      "2026-01-05"
    )
    expect(refusal(() => occurrenceSet(mondays, "P-49", setting("2026-01-06"), [], CONTEXT))).toBe(
      "P-49 doesn't come round on Tue 6 Jan."
    )
    const carried = makeState("2026-01-05", { ...DAILY, missed: MissedDays.CARRY_OVER })
    expect(refusal(() => occurrenceSet(carried, "P-49", setting("2026-01-06"), [], CONTEXT))).toBe(
      "P-49 is still at Mon 5 Jan: do or skip that one first."
    )
    expect(
      refusal(() => occurrenceSet({ ...state, repeat: undefined }, "P-49", setting("2026-01-06"), [], CONTEXT))
    ).toBe("P-49 doesn't repeat.")
  })

  it("corrects a recorded day that the rule no longer comes round on", () => {
    const mondays = makeState(
      "2026-01-12",
      { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE },
      "2026-01-05"
    )
    const { changes } = occurrenceSet(
      mondays,
      "P-49",
      setting("2026-01-06", { recorded: missed("2026-01-07") }),
      [],
      CONTEXT
    )
    expect(changes["occurrence"]?.to).toMatchObject({ date: "2026-01-06", outcome: OccurrenceOutcome.DONE })
  })
})

describe("occurrenceRecorded", () => {
  it("does the one it's at, today or gone by, and moves it on", () => {
    const state = makeState("2026-01-07")
    const done = { outcome: OccurrenceOutcome.DONE } as const
    expect(occurrenceRecorded(state, state, "P-49", done, [], CONTEXT).state.scheduled).toBe("2026-01-08")
  })

  it("refuses one that hasn't come round yet, done or skipped", () => {
    const state = makeState("2026-01-08")
    for (const outcome of [OccurrenceOutcome.DONE, OccurrenceOutcome.SKIPPED] as const)
      expect(refusal(() => occurrenceRecorded(state, state, "P-49", { outcome }, [], CONTEXT))).toBe(
        "P-49 is next for Thu 8 Jan, which hasn't come round yet: do it on the day."
      )
  })
})

// Wednesday 7 January 2026, in the week from Monday 5 January.
describe("some times a week", () => {
  const THREE_TIMES: RepeatRequest = { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE, times: 3 }
  const running = (scheduled: IsoDate = "2026-01-05"): TaskState => makeState(scheduled, THREE_TIMES, "2026-01-01")
  const done = (date: IsoDate): OccurrenceDay => ({ date, outcome: OccurrenceOutcome.DONE })

  it("records a run for today, whatever day it's at, and is next tomorrow", () => {
    const state = running()
    const { state: after, changes } = occurrenceRecorded(
      state,
      state,
      "P-120",
      { outcome: OccurrenceOutcome.DONE, date: "2026-01-05" },
      [],
      CONTEXT
    )
    expect(after.scheduled).toBe("2026-01-08")
    expect(changes["occurrence"]?.to).toEqual({
      id: NEW_ID,
      date: "2026-01-07",
      outcome: OccurrenceOutcome.DONE,
      on: "2026-01-07",
      target: 3
    })
  })

  it("is next Monday once the week's met, and takes another run after that, once a day", () => {
    const state = running()
    const met = occurrenceRecorded(
      state,
      state,
      "P-120",
      { outcome: OccurrenceOutcome.DONE },
      [done("2026-01-05"), done("2026-01-06")],
      CONTEXT
    ).state
    expect(met.scheduled).toBe("2026-01-12")
    const thursday = { ...CONTEXT, today: "2026-01-08" }
    const metWeek = [done("2026-01-05"), done("2026-01-06"), done("2026-01-07")]
    const fourth = occurrenceRecorded(met, met, "P-120", { outcome: OccurrenceOutcome.DONE }, metWeek, thursday)
    expect(fourth.state.scheduled).toBe("2026-01-12")
    expect(fourth.changes["occurrence"]?.to).toMatchObject({ date: "2026-01-08" })
    expect(
      refusal(() =>
        occurrenceRecorded(met, met, "P-120", { outcome: OccurrenceOutcome.DONE }, [done("2026-01-07")], CONTEXT)
      )
    ).toBe("P-120 has been done or skipped today already: once a day counts. It's next for Mon 12 Jan.")
  })

  it("skipped, rests till tomorrow without counting", () => {
    const state = running()
    const { state: after, changes } = occurrenceRecorded(
      state,
      state,
      "P-120",
      { outcome: OccurrenceOutcome.SKIPPED },
      [],
      CONTEXT
    )
    expect(after.scheduled).toBe("2026-01-08")
    expect(changes["occurrence"]?.to).toMatchObject({ date: "2026-01-07", outcome: OccurrenceOutcome.SKIPPED })
  })

  it("records any day gone by from its start, moving to next Monday if that meets the week", () => {
    const state = running("2026-01-07")
    const recent = [done("2026-01-05"), done("2026-01-07")]
    const { state: after, changes } = occurrenceSet(state, "P-120", setting("2026-01-06"), recent, CONTEXT)
    expect(after.scheduled).toBe("2026-01-12")
    expect(changes["occurrence"]?.to).toMatchObject({ date: "2026-01-06", on: "2026-01-06", target: 3 })
    expect(refusal(() => occurrenceSet(state, "P-120", setting("2025-12-31"), recent, CONTEXT))).toBe(
      "P-120 repeats from Thu 1 Jan: there's no occurrence before then."
    )
  })

  it("comes back to today when a correction leaves the week short", () => {
    const state = running("2026-01-12")
    const recent = [done("2026-01-05"), done("2026-01-06"), done("2026-01-07")]
    const recorded: Recorded = { id: RECORDED_ID, outcome: OccurrenceOutcome.DONE, on: "2026-01-06" }
    const corrected = setting("2026-01-06", { outcome: OccurrenceOutcome.SKIPPED, recorded })
    // Today's done, so it's back tomorrow.
    expect(occurrenceSet(state, "P-120", corrected, recent, CONTEXT).state.scheduled).toBe("2026-01-08")
  })
})
