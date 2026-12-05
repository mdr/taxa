import { describe, expect } from "vite-plus/test"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs } from "../test-support/test-cli.ts"

describe("taxa when the server wants a newer one", () => {
  const it = useInProcessServer({ minimumClients: { cli: "999.0.0" } })

  it("says to upgrade, and fails", async ({ server }) => {
    const matt = await server.user("Matt")
    const run = await runTaxaAs({ httpUrl: server.httpUrl, secret: matt.secret }, ["whoami"])
    expect(run.exitCode).toBe(ExitCode.FAILED)
    expect(run.stdout).toBe("")
    expect(run.stderr).toContain("Upgrade taxa.")
    expect(run.stderr).toContain("999.0.0 or newer is needed")
  })
})
