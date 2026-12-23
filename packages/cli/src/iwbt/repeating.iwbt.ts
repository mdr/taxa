import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "@taxa/server/src/test-support/in-process-server"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { MissedDays, OccurrenceOutcome, RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { TaskHistorySchema } from "@taxa/shared/tasks/history/task-history"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs, type CliRun } from "../test-support/test-cli.ts"

// The clock starts on Monday 5 January 2026.
describe("repeating tasks in the CLI", () => {
  const it = useInProcessServer()

  const taxaAs = (server: InProcessServer, secret: string, argv: string[]): Promise<CliRun> =>
    runTaxaAs({ httpUrl: server.httpUrl, secret, clock: server.clock }, argv)

  it("are added with --repeat, done and skipped each time, and shown with what's happened lately", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await taxaAs(server, matt.secret, ["task", "add", "Revise Anki cards", "--repeat", "every day"])
    expect(await matt.client.task("M-1")).toMatchObject({ scheduled: "2026-01-05", repeat: { every: 1 } })

    expect((await taxaAs(server, matt.secret, ["task", "done", "M-1"])).stdout).toBe(
      "Done M-1 for Mon 5 Jan; next Tue 6 Jan  Revise Anki cards\n"
    )
    const early = await taxaAs(server, matt.secret, ["task", "skip", "M-1"])
    expect(early.exitCode).not.toBe(ExitCode.OK)
    expect(early.stderr).toContain("M-1 is next for Tue 6 Jan, which hasn't come round yet")

    server.clock.advance(86_400_000)
    expect((await taxaAs(server, matt.secret, ["task", "skip", "M-1"])).stdout).toMatch(
      /^Skipped M-1 for Tue 6 Jan; next Wed 7 Jan /
    )
    const shown = (await taxaAs(server, matt.secret, ["show", "M-1"])).stdout
    expect(shown).toContain("Repeats   Every day")
    expect(shown).toContain("Lately\n  Tue 6 Jan  skipped\n  Mon 5 Jan  done")

    const cancelled = await taxaAs(server, matt.secret, ["task", "cancel", "M-1"])
    expect(cancelled.exitCode).not.toBe(ExitCode.OK)
    expect(cancelled.stderr).toContain("taxa skip M-1")
  })

  it("skip missed days, or carry them over, as --missed says", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await taxaAs(server, matt.secret, ["task", "add", "Revise Anki cards", "--repeat", "daily"])
    await taxaAs(server, matt.secret, ["task", "add", "Put the bins out", "--repeat", "weekly", "--missed", "skip"])
    expect((await matt.client.task("M-2")).repeat?.missed).toBe(MissedDays.SKIP)
    await taxaAs(server, matt.secret, ["task", "edit", "M-1", "--missed", "carry-over"])
    expect((await taxaAs(server, matt.secret, ["show", "M-1"])).stdout).toContain(
      "Repeats   Every day; missed days carried over"
    )
    await taxaAs(server, matt.secret, ["task", "edit", "M-1", "--missed", "skip"])

    server.clock.advance(3 * 86_400_000)
    expect((await taxaAs(server, matt.secret, ["task", "done", "M-1"])).stdout).toBe(
      "Done M-1 for Thu 8 Jan, after missing 3; next Fri 9 Jan  Revise Anki cards\n"
    )
    const wrong = await taxaAs(server, matt.secret, ["task", "add", "Floss", "--missed", "skip"])
    expect(wrong.exitCode).toBe(ExitCode.USAGE)
  })

  it("record a day gone by with --for, and the day it was done with --on", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await taxaAs(server, matt.secret, ["task", "add", "Revise Anki cards", "--repeat", "daily"])
    server.clock.advance(2 * 86_400_000)
    await taxaAs(server, matt.secret, ["task", "done", "M-1"])

    expect((await taxaAs(server, matt.secret, ["task", "done", "M-1", "--for", "2026-01-05"])).stdout).toBe(
      "Done M-1 for Mon 5 Jan  Revise Anki cards\n"
    )
    expect(
      (await taxaAs(server, matt.secret, ["task", "skip", "M-1", "--for", "yesterday", "--on", "today"])).stdout
    ).toBe("Skipped M-1 for Tue 6 Jan, on Wed 7 Jan  Revise Anki cards\n")
    expect((await matt.client.occurrences("M-1")).map(({ date, outcome }) => [date, outcome])).toEqual([
      ["2026-01-07", OccurrenceOutcome.DONE],
      ["2026-01-06", OccurrenceOutcome.SKIPPED],
      ["2026-01-05", OccurrenceOutcome.DONE]
    ])
    // The one it's at is tomorrow's.
    const ahead = await taxaAs(server, matt.secret, ["task", "done", "M-1", "--on", "yesterday"])
    expect(ahead.stderr).toContain("Thu 8 Jan hasn't come round yet")

    const early = await taxaAs(server, matt.secret, ["task", "done", "M-1", "--for", "2026-01-04"])
    expect(early.exitCode).not.toBe(ExitCode.OK)
    expect(early.stderr).toContain("M-1 repeats from Mon 5 Jan")
    await taxaAs(server, matt.secret, ["task", "add", "Ring the bank"])
    const once = await taxaAs(server, matt.secret, ["task", "done", "M-2", "--for", "yesterday"])
    expect(once.exitCode).toBe(ExitCode.USAGE)
  })

  it("repeat yearly on the date they're scheduled for", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await taxaAs(server, matt.secret, [
      "task",
      "add",
      "Renew the TV licence",
      "--repeat",
      "yearly",
      "--scheduled",
      "2026-01-05"
    ])
    await taxaAs(server, matt.secret, [
      "task",
      "add",
      "Renew the passport",
      "--repeat",
      "every 2 years",
      "--scheduled",
      "2026-03-02"
    ])

    expect((await taxaAs(server, matt.secret, ["show", "M-1"])).stdout).toContain("Repeats   Every year on 5 Jan")
    expect((await matt.client.task("M-2")).repeat).toMatchObject({ every: 2, unit: RepeatUnit.YEAR })
    await taxaAs(server, matt.secret, ["task", "done", "M-1"])
    expect(await matt.client.task("M-1")).toMatchObject({ scheduled: "2027-01-05" })
  })

  it("stop repeating with --repeat none, or when done for good", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const gym = await matt.addTask("Go to the gym")
    await taxaAs(server, matt.secret, ["task", "edit", gym.ref, "--repeat", "every monday and thursday"])
    expect((await matt.client.task(gym.ref)).repeat?.weekdays).toEqual(["MONDAY", "THURSDAY"])
    await taxaAs(server, matt.secret, ["task", "edit", gym.ref, "--repeat", "none"])
    expect((await matt.client.task(gym.ref)).repeat).toBeUndefined()

    const anki = await matt.addTask("Revise Anki cards", {
      repeat: { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }
    })
    await taxaAs(server, matt.secret, ["task", "done", anki.ref, "--stop-repeating"])
    expect(await matt.client.task(anki.ref)).toMatchObject({ status: TaskStatus.DONE })
    expect((await taxaAs(server, matt.secret, ["task", "skip", gym.ref])).exitCode).toBe(ExitCode.USAGE)

    const wrong = await taxaAs(server, matt.secret, ["task", "edit", gym.ref, "--repeat", "now and then"])
    expect(wrong.exitCode).toBe(ExitCode.USAGE)
    expect(wrong.stderr).toContain("every weekday")
  })

  it("show their history with taxa task history, as a list, a grid of weeks or JSON", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await taxaAs(server, matt.secret, ["task", "add", "Revise Anki cards", "--repeat", "daily"])
    await taxaAs(server, matt.secret, ["task", "done", "M-1"])
    server.clock.advance(86_400_000)
    await taxaAs(server, matt.secret, ["task", "skip", "M-1"])
    server.clock.advance(86_400_000)
    await taxaAs(server, matt.secret, ["task", "done", "M-1"])
    server.clock.advance(2 * 86_400_000)

    expect((await taxaAs(server, matt.secret, ["task", "history", "M-1"])).stdout).toBe(
      [
        "M-1  Revise Anki cards",
        "Every day; missed days skipped",
        "",
        "Streak    0 days; longest 2 days (Mon 5 Jan – Wed 7 Jan)",
        "Since     Mon 5 Jan: 2 of 3 done (67%), 1 skipped",
        "",
        "Fri 9 Jan  due",
        "Thu 8 Jan  missed",
        "Wed 7 Jan  done",
        "Tue 6 Jan  skipped",
        "Mon 5 Jan  done",
        ""
      ].join("\n")
    )
    expect((await taxaAs(server, matt.secret, ["task", "history", "M-1", "--since", "2026-01-07"])).stdout).toContain(
      "Since     Wed 7 Jan: 1 of 2 done (50%)\n\nFri 9 Jan  due\nThu 8 Jan  missed\nWed 7 Jan  done\n"
    )
    expect((await taxaAs(server, matt.secret, ["task", "history", "M-1", "--weeks", "1"])).stdout).toContain(
      "Week of  M T W T F S S   Done\n5 Jan    ✓ – ✓ ✗ ○       2 of 3\n"
    )

    const json = TaskHistorySchema.parse(
      JSON.parse((await taxaAs(server, matt.secret, ["task", "history", "M-1", "--json"])).stdout)
    )
    expect(json).toMatchObject({
      ref: "M-1",
      missedSinceLastChange: ["2026-01-08"],
      streak: 0,
      longestStreak: { done: 2, from: "2026-01-05", to: "2026-01-07" },
      tally: { done: 2, skipped: 1, missed: 1 }
    })
    expect(json.url).toMatch(/\/tasks\/M-1$/)
    expect(json.occurrences.map(({ outcome }) => outcome)).toEqual([
      OccurrenceOutcome.DONE,
      OccurrenceOutcome.SKIPPED,
      OccurrenceOutcome.DONE
    ])
    expect(json.shareDone).toBeCloseTo(2 / 3)

    const both = await taxaAs(server, matt.secret, ["task", "history", "M-1", "--since", "today", "--weeks", "2"])
    expect(both.exitCode).toBe(ExitCode.USAGE)
    await taxaAs(server, matt.secret, ["task", "add", "Floss"])
    const none = await taxaAs(server, matt.secret, ["task", "history", "M-2"])
    expect(none.exitCode).not.toBe(ExitCode.OK)
    expect(none.stderr).toContain("M-2 doesn't repeat, so has no history.")
  })
})
