import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "@taxa/server/src/test-support/in-process-server"
import type { TestCaller } from "@taxa/server/src/test-support/test-user"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs, type CliRun } from "../test-support/test-cli.ts"

const taxa = (server: InProcessServer, matt: TestCaller, ...argv: string[]): Promise<CliRun> =>
  runTaxaAs({ httpUrl: server.httpUrl, secret: matt.secret, clock: server.clock }, argv)

describe("taxa for people and agents", () => {
  const it = useInProcessServer()

  it("says who you are", async ({ server }) => {
    const matt = await server.user("Matt")
    const claude = await matt.agent("Claude Code")
    expect((await taxa(server, matt, "whoami")).stdout).toBe("Matt\n")
    expect((await runTaxaAs({ httpUrl: server.httpUrl, secret: claude.secret }, ["whoami"])).stdout).toBe(
      "Claude Code, an agent of Matt\n"
    )
  })

  it("adds and lists domains", async ({ server }) => {
    const matt = await server.user("Matt")
    await taxa(server, matt, "domain", "add", "Home", "--prefix", "h")
    await taxa(server, matt, "domain", "add", "Work", "--prefix", "W")
    expect((await taxa(server, matt, "domain", "list")).stdout).toBe("H      Home\nW      Work\n")
  })

  it("deletes a domain once its tasks have moved out", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    await matt.addDomain("Personal", "P")
    await matt.addTask("Fix the tap", { domain: "H", inbox: false })
    const refused = await taxa(server, matt, "domain", "delete", "H")
    expect(refused.exitCode).not.toBe(ExitCode.OK)
    expect(refused.stderr).toContain("Home still has a task (H-1)")
    await taxa(server, matt, "task", "edit", "H-1", "--domain", "P")
    expect((await taxa(server, matt, "domain", "delete", "h")).stdout).toBe("Deleted Home (H)\n")
    expect((await taxa(server, matt, "domain", "list")).stdout).toBe("P      Personal\n")
  })

  it("makes an agent a key, printing only the secret", async ({ server }) => {
    const matt = await server.user("Matt")
    const agent = await matt.client.createAgent("Claude Code")
    const run = await taxa(server, matt, "key", "add", "laptop", "--agent", agent.id)
    const secret = run.stdout.trim()
    expect(secret).toMatch(/^taxa_\S+$/)
    expect((await runTaxaAs({ httpUrl: server.httpUrl, secret }, ["whoami"])).stdout).toBe(
      "Claude Code, an agent of Matt\n"
    )
  })

  it("tells a caller without a key how to get one", async ({ server }) => {
    const run = await runTaxaAs({ httpUrl: server.httpUrl }, ["task", "list"])
    expect(run.exitCode).toBe(ExitCode.FAILED)
    expect(run.stderr).toContain("TAXA_API_KEY")
  })
})
