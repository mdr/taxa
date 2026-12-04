import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "@taxa/server/src/test-support/in-process-server"
import type { TestUser } from "@taxa/server/src/test-support/test-user"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs, type CliRun } from "../test-support/test-cli.ts"

const taxa = (server: InProcessServer, matt: TestUser, ...argv: string[]): Promise<CliRun> =>
  runTaxaAs({ httpUrl: server.httpUrl, secret: matt.secret, clock: server.clock }, argv)

describe("taxa undo", () => {
  const it = useInProcessServer()

  it("undoes a change by its number in the log, and an undo redoes", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await matt.addTask("Fix the tap")
    await taxa(server, matt, "task", "edit", "1", "--priority", "high")
    await taxa(server, matt, "task", "done", "1")
    expect((await taxa(server, matt, "undo", "1", "--version", "3")).stdout).toBe(
      "Undid change 3 to M-1  Fix the tap\n"
    )
    expect((await taxa(server, matt, "undo", "1", "--version", "2")).exitCode).toBe(ExitCode.OK)
    expect((await taxa(server, matt, "log", "1")).stdout).toBe(
      [
        "1  2026-01-05 09:00  Matt created this",
        "2  2026-01-05 09:00  Matt set priority to high",
        "3  2026-01-05 09:00  Matt marked it done",
        "4  2026-01-05 09:00  Matt undid change 3: reopened it and put it back in the Inbox",
        "5  2026-01-05 09:00  Matt undid change 2: set priority to normal",
        ""
      ].join("\n")
    )
    await taxa(server, matt, "undo", "1", "--version", "5")
    expect((await matt.client.task("1")).priority).toBe("HIGH")
  })

  it("takes back a task added by mistake, not even leaving it in the bin", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await matt.addTask("Fix the tpa")
    await taxa(server, matt, "undo", "1", "--version", "1")
    expect((await taxa(server, matt, "task", "list")).stdout).toBe("No tasks.\n")
    expect((await taxa(server, matt, "task", "list", "--deleted")).stdout).toBe("No tasks.\n")
  })

  it("says when what a change did has been changed since, with its own exit code", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await matt.addTask("Fix the tap")
    await taxa(server, matt, "task", "edit", "1", "--priority", "high")
    await taxa(server, matt, "task", "edit", "1", "--priority", "low")
    const run = await taxa(server, matt, "undo", "1", "--version", "2")
    expect(run.exitCode).toBe(ExitCode.CONFLICT)
    expect(run.stderr).toContain("Can't undo that: you changed M-1's priority since. Undo that first.")
  })
  it("won't guess which change to undo, since the last may be someone else's", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await matt.addTask("Fix the tap")
    await taxa(server, matt, "task", "done", "1")
    const run = await taxa(server, matt, "undo", "1")
    expect(run.exitCode).toBe(ExitCode.USAGE)
    expect(run.stderr).toContain("--version")
    expect((await matt.client.task("1")).status).toBe("DONE")
  })
})
