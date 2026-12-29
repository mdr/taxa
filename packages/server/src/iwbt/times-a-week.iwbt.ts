import { describe, expect } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

const DAY_MS = 86_400_000
const THREE_TIMES = { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE, times: 3 }

// Every test's clock starts on Monday 5 January 2026.
describe("tasks repeating some times a week", () => {
  const it = useInProcessServer()

  it("record each run for the day it's done, once a day, and rest till Monday once the week's met", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const running = await matt.addTask("Go running", { repeat: THREE_TIMES })
    expect(running).toMatchObject({ scheduled: "2026-01-05", repeat: { times: 3 }, recentOccurrences: [] })

    // Tuesday: Monday went by without a run, and that's no miss.
    server.clock.advance(DAY_MS)
    const first = await matt.client.changeStatus(running.ref, { status: TaskStatus.DONE })
    expect(first).toMatchObject({
      status: TaskStatus.OPEN,
      scheduled: "2026-01-07",
      recentOccurrences: [{ date: "2026-01-06", outcome: OccurrenceOutcome.DONE }]
    })
    await expectProblem(matt.client.changeStatus(running.ref, { status: TaskStatus.DONE }), ProblemType.INVALID_REQUEST)

    // Monday's run, recorded late, then Wednesday's meets the week.
    await matt.client.setOccurrence(running.ref, "2026-01-05", { outcome: OccurrenceOutcome.DONE })
    server.clock.advance(DAY_MS)
    const met = await matt.client.recordOccurrence(running.ref, { outcome: OccurrenceOutcome.DONE })
    expect(met.scheduled).toBe("2026-01-12")

    // Another run on Thursday is welcome: it stays met.
    server.clock.advance(DAY_MS)
    const fourth = await matt.client.recordOccurrence(running.ref, { outcome: OccurrenceOutcome.DONE })
    expect(fourth.scheduled).toBe("2026-01-12")
    expect(await matt.client.occurrences(running.ref)).toMatchObject([
      { date: "2026-01-08", outcome: OccurrenceOutcome.DONE, target: 3 },
      { date: "2026-01-07", outcome: OccurrenceOutcome.DONE, target: 3 },
      { date: "2026-01-06", outcome: OccurrenceOutcome.DONE, target: 3 },
      { date: "2026-01-05", outcome: OccurrenceOutcome.DONE, on: "2026-01-05", target: 3 }
    ])
  })

  it("rest till tomorrow when today's skipped, and come back to today when a correction leaves the week short", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const running = await matt.addTask("Go running", { repeat: { ...THREE_TIMES, times: 1 } })
    const skipped = await matt.client.recordOccurrence(running.ref, { outcome: OccurrenceOutcome.SKIPPED })
    expect(skipped.scheduled).toBe("2026-01-06")

    server.clock.advance(DAY_MS)
    const met = await matt.client.recordOccurrence(running.ref, { outcome: OccurrenceOutcome.DONE })
    expect(met.scheduled).toBe("2026-01-12")
    server.clock.advance(DAY_MS)
    const corrected = await matt.client.setOccurrence(running.ref, "2026-01-06", { outcome: OccurrenceOutcome.SKIPPED })
    expect(corrected.scheduled).toBe("2026-01-07")
  })

  it("take a task made to repeat so from today, and recount the week when asked for a different number", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const weekly = { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE }
    const running = await matt.addTask("Go running", { repeat: weekly, scheduled: "2026-01-09" })
    const changed = await matt.client.updateTask(running.ref, { set: { repeat: THREE_TIMES } })
    expect(changed).toMatchObject({ scheduled: "2026-01-05", repeat: { times: 3 } })

    // Asking for fewer recounts the week: once is met already.
    await matt.client.recordOccurrence(running.ref, { outcome: OccurrenceOutcome.DONE })
    const fewer = await matt.client.updateTask(running.ref, { set: { repeat: { ...THREE_TIMES, times: 1 } } })
    expect(fewer.scheduled).toBe("2026-01-12")
  })
})
