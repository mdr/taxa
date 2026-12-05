import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "@taxa/server/src/test-support/in-process-server"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs, type CliRun } from "../test-support/test-cli.ts"

describe("taxa plan and taxa session", () => {
  const it = useInProcessServer()

  const taxaAs = (server: InProcessServer, secret: string, argv: string[]): Promise<CliRun> =>
    runTaxaAs({ httpUrl: server.httpUrl, secret, clock: server.clock }, argv)

  /** Where each title comes in the output: the order it lists them in. */
  const orderOf = (stdout: string, titles: string[]): string[] =>
    [...titles].sort((one, other) => stdout.indexOf(one) - stdout.indexOf(other))

  it("puts a day's tasks in order, and moves one", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H", inbox: false })
    const bins = await matt.addTask("Put the bins out", { domain: "H", inbox: false })
    const plants = await matt.addTask("Water the plants", { domain: "H", inbox: false })
    const taxa = (...argv: string[]): Promise<CliRun> => taxaAs(server, matt.secret, argv)

    expect((await taxa("plan", "show")).stdout).toContain("No plan for that day.")
    expect((await taxa("plan", "set", tap.ref, bins.ref, plants.ref)).exitCode).toBe(ExitCode.OK)
    const moved = await taxa("plan", "move", plants.ref, "--first")
    expect(moved.stdout).toContain(`Moved ${plants.ref} to the top.`)
    const shown = await taxa("plan", "show")
    expect(orderOf(shown.stdout, ["Fix the tap", "Put the bins out", "Water the plants"])).toEqual([
      "Water the plants",
      "Fix the tap",
      "Put the bins out"
    ])
  })

  it("runs a session through its tasks, and says when there isn't one", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap", { domain: "H", inbox: false })
    const bins = await matt.addTask("Put the bins out", { domain: "H", inbox: false })
    const taxa = (...argv: string[]): Promise<CliRun> => taxaAs(server, matt.secret, argv)

    const none = await taxa("session", "show")
    expect(none.exitCode).toBe(ExitCode.NOT_FOUND)
    expect(none.stderr).toBe(
      "You have no session under way. Start one with: taxa session start --for MINUTES <ref>...\n"
    )

    const started = await taxa("session", "start", "--for", "60", `${tap.ref}:40`, bins.ref, "--begin")
    expect(started.stdout).toContain(`${tap.ref}  Fix the tap  (40 min planned, working on it now)`)
    const finished = await taxa("session", "finish")
    expect(finished.stdout).toContain(`${tap.ref}  Fix the tap  (40 min planned, done)`)
    expect((await taxa("session", "task", bins.ref)).stdout).toContain(
      "Put the bins out  (25 min planned, working on it now)"
    )
    expect((await taxa("session", "end")).stdout).toMatch(/^Session ended/)
    expect((await taxa("task", "show", tap.ref)).stdout).toMatch(/^Status +done$/m)
  })
})
