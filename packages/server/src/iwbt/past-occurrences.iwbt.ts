import { describe, expect } from "vite-plus/test"
import { ActivityType } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Occurrence } from "@taxa/shared/tasks/occurrence"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

const DAY_MS = 86_400_000
const DAILY = { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }
const DONE = { outcome: OccurrenceOutcome.DONE } as const

const days = (occurrences: readonly Occurrence[]): string[][] =>
  occurrences.map(({ date, outcome, on }) => [date, outcome, on])

// Every test's clock starts on Monday 5 January 2026.
describe("a repeating task's days gone by", () => {
  const it = useInProcessServer()

  it("can be corrected from missed to done, without moving the task on, and undone", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const anki = await matt.addTask("Revise Anki cards", { repeat: DAILY })
    server.clock.advance(2 * DAY_MS)
    await matt.client.changeStatus(anki.ref, { status: TaskStatus.DONE })

    const corrected = await matt.client.setOccurrence(anki.ref, "2026-01-05", DONE)
    expect(corrected.scheduled).toBe("2026-01-08")
    expect(days(await matt.client.occurrences(anki.ref))).toEqual([
      ["2026-01-07", OccurrenceOutcome.DONE, "2026-01-07"],
      ["2026-01-06", OccurrenceOutcome.MISSED, "2026-01-07"],
      ["2026-01-05", OccurrenceOutcome.DONE, "2026-01-05"]
    ])
    const [entry] = (await matt.client.activity(anki.ref)).slice(-1)
    expect(entry).toMatchObject({ type: ActivityType.TASK_OCCURRENCE_RECORDED, version: corrected.version })

    // Asked again, as a retry would, it changes nothing.
    expect((await matt.client.setOccurrence(anki.ref, "2026-01-05", DONE)).version).toBe(corrected.version)

    const undone = await matt.client.undoTask(anki.ref, corrected.version)
    expect(days(await matt.client.occurrences(anki.ref)).at(-1)).toEqual([
      "2026-01-05",
      OccurrenceOutcome.MISSED,
      "2026-01-07"
    ])
    await matt.client.undoTask(anki.ref, undone.version)
    expect(days(await matt.client.occurrences(anki.ref)).at(-1)).toEqual([
      "2026-01-05",
      OccurrenceOutcome.DONE,
      "2026-01-05"
    ])
  })

  it("records a day missed but not yet recorded as asked, and says when it was done", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const anki = await matt.addTask("Revise Anki cards", { repeat: DAILY })
    server.clock.advance(2 * DAY_MS)

    const skipped = await matt.client.setOccurrence(anki.ref, "2026-01-06", {
      outcome: OccurrenceOutcome.SKIPPED,
      on: "2026-01-07"
    })
    // Caught up to today's, which is still to do.
    expect(skipped.scheduled).toBe("2026-01-07")
    expect(days(await matt.client.occurrences(anki.ref))).toEqual([
      ["2026-01-06", OccurrenceOutcome.SKIPPED, "2026-01-07"],
      ["2026-01-05", OccurrenceOutcome.MISSED, "2026-01-07"]
    ])
    // The one it's at is done, and moves it on.
    expect((await matt.client.setOccurrence(anki.ref, "2026-01-07", DONE)).scheduled).toBe("2026-01-08")
  })

  it("won't undo a day that's been recorded again since", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const anki = await matt.addTask("Revise Anki cards", { repeat: DAILY })
    server.clock.advance(DAY_MS)
    const done = await matt.client.setOccurrence(anki.ref, "2026-01-05", DONE)
    await matt.client.setOccurrence(anki.ref, "2026-01-05", { outcome: OccurrenceOutcome.SKIPPED })
    await expectProblem(matt.client.undoTask(anki.ref, done.version), ProblemType.VERSION_CONFLICT)
    expect(days(await matt.client.occurrences(anki.ref))).toEqual([
      ["2026-01-05", OccurrenceOutcome.SKIPPED, "2026-01-05"]
    ])
  })

  it("refuses a day to come, a day before it started, and a task that doesn't repeat", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const anki = await matt.addTask("Revise Anki cards", { repeat: DAILY })
    await expectProblem(matt.client.setOccurrence(anki.ref, "2026-01-06", DONE), ProblemType.INVALID_REQUEST)
    await expectProblem(matt.client.setOccurrence(anki.ref, "2026-01-04", DONE), ProblemType.INVALID_REQUEST)
    const once = await matt.addTask("Ring the bank")
    await expectProblem(matt.client.setOccurrence(once.ref, "2026-01-05", DONE), ProblemType.INVALID_REQUEST)
    expect(await matt.client.occurrences(anki.ref)).toEqual([])
  })
})
