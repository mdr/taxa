import { describe, expect } from "vite-plus/test"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs } from "../test-support/test-cli.ts"

describe("taxa changes", () => {
  const it = useInProcessServer()

  it("tells what's changed since a point, and where to read on from", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const taxa = (...argv: string[]): ReturnType<typeof runTaxaAs> =>
      runTaxaAs({ httpUrl: server.httpUrl, secret: matt.secret, clock: server.clock }, argv)
    const { cursor } = await matt.client.changes(0)
    const tap = await matt.addTask("Fix the tap", { domain: "H" })
    await matt.client.addComment(tap.ref, { body: "Washer's in the drawer" })
    const { cursor: head } = await matt.client.changes(0)

    expect((await taxa("changes", "--since", String(cursor))).stdout).toBe(
      `changed TASK H-1  Fix the tap\nchanged COMMENT H-1/1  Washer's in the drawer\nUp to date at ${head}: taxa changes --since ${head} for what changes next.\n`
    )
    expect((await taxa("changes", "--since", String(head))).stdout).toMatch(/^Nothing's changed\.\n/)
    expect((await taxa("changes", "--since", "-1")).exitCode).toBe(ExitCode.USAGE)
  })
})
