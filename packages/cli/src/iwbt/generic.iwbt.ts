import { describe, expect } from "vite-plus/test"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { WhenKind } from "@taxa/shared/events/event"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs } from "../test-support/test-cli.ts"

describe("taxa show, log and undo", () => {
  const it = useInProcessServer()

  it("work out from the reference whether it's a task, an event or a comment", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const taxa = (...argv: string[]): ReturnType<typeof runTaxaAs> =>
      runTaxaAs({ httpUrl: server.httpUrl, secret: matt.secret, clock: server.clock }, argv)
    const tap = await matt.addTask("Fix the tap")
    const comment = await matt.client.addComment(tap.ref, { body: "Found the prat" })
    await matt.client.editComment(comment.ref, { body: "Found the part" })
    const talk = await matt.client.addEvent({
      title: "Talk",
      when: { kind: WhenKind.TIME, date: "2026-01-08", start: "19:00" }
    })
    await matt.client.updateEvent(talk.ref, { set: { place: "Zoom" } })

    expect(talk.ref).toBe("M-E1")
    expect(comment.ref).toBe("M-1/1")
    expect((await taxa("show", "M-1")).stdout).toContain("Fix the tap")
    expect((await taxa("show", "M-E1")).stdout).toContain("Where: Zoom")
    expect((await taxa("show", "M-1/1")).stdout).toContain("Found the part")
    expect((await taxa("show", talk.id)).stdout).toContain("M-E1  Talk")
    expect((await taxa("show", comment.id)).stdout).toContain("M-1/1")
    expect((await taxa("show", "M-E9")).exitCode).toBe(ExitCode.NOT_FOUND)

    expect((await taxa("log", "M-E1")).stdout).toMatch(/^1 {2}.*added it\n2 {2}.*place/)
    expect((await taxa("undo", "M-E1", "--version", "2")).stdout).toBe("Undid change 2 to M-E1  Talk\n")
    expect((await matt.client.event(talk.ref)).place).toBeUndefined()

    expect((await taxa("log", "M-1/1")).stdout).toMatch(/^1 {2}.*\n2 {2}/)
    expect((await taxa("undo", "M-1/1", "--version", "2")).stdout).toBe("Undid change 2 to M-1/1\n")
    expect((await matt.client.comment(comment.ref)).body).toBe("Found the prat")

    expect((await taxa("delete", "M-E1")).stdout).toBe("Deleted M-E1  Talk\n")
    expect((await taxa("restore", "M-E1")).stdout).toContain("Restored")
    expect((await taxa("delete", "M-1/1")).stdout).toBe("Deleted M-1/1. taxa restore M-1/1 brings it back.\n")
    expect((await taxa("show", "nonsense")).exitCode).toBe(ExitCode.USAGE)
  })
})
