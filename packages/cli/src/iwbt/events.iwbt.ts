import { describe, expect } from "vite-plus/test"
import type { InProcessServer } from "@taxa/server/src/test-support/in-process-server"
import { useInProcessServer } from "@taxa/server/src/test-support/use-in-process-server"
import { Firmness, WhenKind } from "@taxa/shared/events/event"
import { ExitCode } from "../cli-io.ts"
import { runTaxaAs, type CliRun } from "../test-support/test-cli.ts"

describe("taxa events", () => {
  const it = useInProcessServer()

  const taxaAs = (server: InProcessServer, secret: string, argv: string[]): Promise<CliRun> =>
    runTaxaAs({ httpUrl: server.httpUrl, secret, clock: server.clock, agentContext: "mdr/life-admin" }, argv)

  it("adds events at a time or on whole days, firm or loose, and lists them by day", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const claude = await matt.agent("Claude Code")
    // Monday 5 January 2026.
    const parcel = await taxaAs(server, claude.secret, [
      "add-event",
      "Parcel",
      "--on",
      "thu",
      "--at",
      "10:00-14:00",
      "--loose",
      "--source",
      "Email: Your order is on its way"
    ])
    expect(parcel.exitCode).toBe(ExitCode.OK)
    expect(parcel.stdout).toMatch(/^Added\n\nParcel\nThu 8 Jan, 10:00–14:00 · might happen · Matt\n/)
    expect(parcel.stdout).toContain(
      "From: Email: Your order is on its way\nAdded by Claude Code for Matt (mdr/life-admin)"
    )
    await taxaAs(server, matt.secret, [
      "add-event",
      "Botany",
      "talk",
      "--on",
      "thu",
      "--at",
      "19:00",
      "--place",
      "Zoom"
    ])
    await taxaAs(server, matt.secret, ["add-event", "Edinburgh", "--on", "wed", "--until", "fri"])
    await taxaAs(server, matt.secret, ["add-event", "Bins", "--on", "+1w"])

    const [edinburgh, bins, botany] = await matt.client
      .events({ from: "2026-01-07", to: "2026-01-12" })
      .then((found) =>
        ["Edinburgh", "Bins", "Botany talk"].map((title) => found.find((event) => event.title === title)!)
      )
    expect(edinburgh!.when).toEqual({ kind: WhenKind.DAYS, from: "2026-01-07", to: "2026-01-09" })
    expect(bins!.when).toEqual({ kind: WhenKind.DAYS, from: "2026-01-12", to: "2026-01-12" })
    expect(botany).toMatchObject({ firmness: Firmness.FIRM, place: "Zoom" })

    const parcelId = (await matt.client.events()).find(({ title }) => title === "Parcel")!.id
    expect((await taxaAs(server, matt.secret, ["events"])).stdout).toBe(
      [
        "Wed 7 Jan",
        `  all day      Edinburgh (day 1 of 3)  ${edinburgh!.id}`,
        "",
        "Thu 8 Jan",
        `  all day      Edinburgh (day 2 of 3)  ${edinburgh!.id}`,
        `  10:00–14:00  Parcel · might happen  ${parcelId}`,
        `  19:00        Botany talk  ${botany!.id}`,
        "",
        "Fri 9 Jan",
        `  all day      Edinburgh (day 3 of 3)  ${edinburgh!.id}`,
        ""
      ].join("\n")
    )
    expect((await taxaAs(server, matt.secret, ["events", "--from", "+1w", "--to", "+1w"])).stdout).toBe(
      `Mon 12 Jan\n  all day      Bins  ${bins!.id}\n`
    )
    expect((await taxaAs(server, matt.secret, ["events", "--from", "sat", "--to", "sun"])).stdout).toBe(
      "Nothing on from Sat 10 Jan to Sun 11 Jan.\n"
    )
  })

  it("moves, changes, deletes, restores and undoes, with a log of who did what", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const trip = await matt.client.addEvent({
      title: "Edinburgh",
      when: { kind: WhenKind.DAYS, from: "2026-01-07", to: "2026-01-09" },
      place: "Hotel"
    })
    // Moving whole days keeps how many there are.
    expect(
      (await taxaAs(server, matt.secret, ["edit-event", trip.id, "--on", "2026-01-14", "--loose", "--clear", "place"]))
        .exitCode
    ).toBe(ExitCode.OK)
    expect(await matt.client.event(trip.id)).toMatchObject({
      when: { kind: WhenKind.DAYS, from: "2026-01-14", to: "2026-01-16" },
      firmness: Firmness.LOOSE,
      version: 2
    })
    expect((await matt.client.event(trip.id)).place).toBeUndefined()
    await taxaAs(server, matt.secret, ["edit-event", trip.id, "--at", "09:30"])
    expect((await matt.client.event(trip.id)).when).toEqual({ kind: WhenKind.TIME, date: "2026-01-14", start: "09:30" })

    expect((await taxaAs(server, matt.secret, ["event-log", trip.id])).stdout).toBe(
      [
        "1  2026-01-05 09:00  Matt added it",
        "2  2026-01-05 09:00  Matt moved it to Wed 14 Jan – Fri 16 Jan, marked it as might happen and took out the place",
        "3  2026-01-05 09:00  Matt moved it to Wed 14 Jan, 09:30",
        ""
      ].join("\n")
    )
    expect((await taxaAs(server, matt.secret, ["undo-event", trip.id, "--version", "3"])).stdout).toBe(
      `Undid change 3 to Edinburgh  ${trip.id}\n`
    )
    expect((await matt.client.event(trip.id)).when.kind).toBe(WhenKind.DAYS)
    expect((await taxaAs(server, matt.secret, ["delete-event", trip.id])).stdout).toBe(
      `Deleted Edinburgh  ${trip.id}\n`
    )
    expect(await matt.client.events({ from: "2026-01-14" })).toEqual([])
    expect((await taxaAs(server, matt.secret, ["event", trip.id])).stdout).toContain(
      "Deleted: taxa restore-event brings it back"
    )
    await taxaAs(server, matt.secret, ["restore-event", trip.id])
    expect(await matt.client.events({ from: "2026-01-14" })).toHaveLength(1)
  })

  it("says what's wrong with how it was asked", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const usage = async (argv: string[]): Promise<string> => {
      const run = await taxaAs(server, matt.secret, argv)
      expect(run.exitCode).toBe(ExitCode.USAGE)
      return run.stderr
    }
    expect(await usage(["add-event", "Talk"])).toContain("Say which day it's on with --on.")
    expect(await usage(["add-event", "--on", "thu"])).toContain("Say what the event is.")
    expect(await usage(["add-event", "Talk", "--on", "someday"])).toContain("--on must be a date")
    expect(await usage(["add-event", "Talk", "--on", "thu", "--at", "7pm"])).toContain("--at must be a time")
    expect(await usage(["add-event", "Talk", "--on", "thu", "--at", "19:00", "--until", "fri"])).toContain(
      "either at a time"
    )
    expect(await usage(["add-event", "Talk", "--on", "thu", "--firm", "--loose"])).toContain("either --firm or --loose")
    expect(await usage(["event", "M-1"])).toContain("isn't an event id")
    expect(
      (await taxaAs(server, matt.secret, ["add-event", "Talk", "--on", "thu", "--at", "19:00-18:00"])).exitCode
    ).toBe(ExitCode.USAGE)
  })
})
