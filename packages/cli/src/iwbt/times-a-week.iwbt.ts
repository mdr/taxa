import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "@taxa/server/src/test-support/in-process-server"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs, type CliRun } from "../test-support/test-cli.ts"

const DAY_MS = 86_400_000

// The clock starts on Monday 5 January 2026.
describe("tasks repeating some times a week in the CLI", () => {
  const it = useInProcessServer()

  const taxaAs = (server: InProcessServer, secret: string, argv: string[]): Promise<CliRun> =>
    runTaxaAs({ httpUrl: server.httpUrl, secret, clock: server.clock }, argv)

  it("are added with --repeat, done once a day, listed under This week, and show their weeks", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await taxaAs(server, matt.secret, ["task", "add", "Go running", "--repeat", "3 times a week"])

    server.clock.advance(DAY_MS)
    expect((await taxaAs(server, matt.secret, ["task", "done", "M-1"])).stdout).toBe(
      "Done M-1: 1 of 3 this week; next Wed 7 Jan  Go running\n"
    )
    const again = await taxaAs(server, matt.secret, ["task", "done", "M-1"])
    expect(again.exitCode).not.toBe(ExitCode.OK)
    expect(again.stderr).toContain("once a day counts")

    expect((await taxaAs(server, matt.secret, ["task", "done", "M-1", "--on", "2026-01-05"])).stdout).toBe(
      "Done M-1 for Mon 5 Jan: 2 of 3 this week  Go running\n"
    )

    // Saturday, with one to go and two days left: still quiet.
    server.clock.advance(4 * DAY_MS)
    const listed = (await taxaAs(server, matt.secret, ["task", "list"])).stdout
    expect(listed).toContain("2 of 3 this week")

    const shown = (await taxaAs(server, matt.secret, ["show", "M-1"])).stdout
    expect(shown).toContain("Repeats   3 times a week, any days")
    expect(shown).toContain("Scheduled Sat 10 Jan")
    expect(shown).toContain("Week      2 of 3 this week")

    // Sunday, the last day: it needs today's.
    server.clock.advance(DAY_MS)
    const sunday = (await taxaAs(server, matt.secret, ["task", "list"])).stdout
    expect(sunday).toContain("2 of 3: 1 to go, last day")
    expect((await taxaAs(server, matt.secret, ["task", "done", "M-1"])).stdout).toBe(
      "Done M-1: 3 of 3 this week: met; next Mon 12 Jan  Go running\n"
    )

    server.clock.advance(8 * DAY_MS)
    const history = (await taxaAs(server, matt.secret, ["task", "history", "M-1", "--weeks", "3"])).stdout
    expect(history).toContain("Streak    0 weeks met running")
    expect(history).toContain("Weeks     1 of 2 met")
    expect(history).toContain("5 Jan    ✓ ✓         ✓   3/3 met")
    expect(history).toContain("12 Jan                   0/3 missed")
    expect(history).toContain("19 Jan   ○               0/3 this week")
  })
})
