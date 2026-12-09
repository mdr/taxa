import { describe, expect } from "vite-plus/test"
import { uuidv7 } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { FeedRecordType } from "@taxa/shared/api/changes"
import { ProblemType } from "@taxa/shared/api/problem"
import { SessionOutcome, type Session } from "@taxa/shared/sessions/session"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { RepeatFrom, RepeatUnit } from "@taxa/shared/tasks/repeat"
import { LOG_CODES } from "../telemetry/log.ts"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

const MINUTE = 60_000

describe("sessions", () => {
  const it = useInProcessServer()

  it("work through a plan, moving each task on, and keep the time spent", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const radiators = await matt.addTask("Bleed the radiators", { domain: "H" })
    const passport = await matt.addTask("Renew passport")
    expect(await matt.client.currentSession()).toBeUndefined()

    const endsAt = new Date(server.clock.now() + 120 * MINUTE).toISOString()
    const started = await matt.client.createSession({
      endsAt,
      items: [
        { taskId: radiators.id, minutes: 30 },
        { taskId: passport.id, minutes: 20 }
      ],
      start: radiators.id
    })
    expect(started.items.map(({ task, minutes }) => [task.ref, task.status, minutes])).toEqual([
      ["H-1", TaskStatus.IN_PROGRESS, 30],
      ["H-2", TaskStatus.OPEN, 20]
    ])
    expect(started.current?.taskId).toBe(radiators.id)
    expect(await matt.client.currentSession()).toEqual(started)

    server.advance(27 * MINUTE)
    const moved = await matt.client.updateSession(
      started.id,
      { finish: SessionOutcome.DONE, start: passport.id },
      started.version
    )
    expect(moved.items.map(({ task, spentMs, outcome }) => [task.ref, task.status, spentMs, outcome])).toEqual([
      ["H-1", TaskStatus.DONE, 27 * MINUTE, SessionOutcome.DONE],
      ["H-2", TaskStatus.IN_PROGRESS, 0, undefined]
    ])
    await expectProblem(
      matt.client.updateSession(started.id, { finish: SessionOutcome.DONE }, started.version),
      ProblemType.VERSION_CONFLICT
    )

    server.advance(10 * MINUTE)
    const ended = await matt.client.updateSession(moved.id, { end: true })
    expect(ended.endedAt).toBeDefined()
    expect(ended.items[1]).toMatchObject({ spentMs: 10 * MINUTE, outcome: SessionOutcome.STOPPED })
    expect((await matt.client.task("H-2")).status).toBe(TaskStatus.OPEN)
    expect(await matt.client.currentSession()).toBeUndefined()

    const noted = await matt.client.updateSession(ended.id, { set: { note: "Passport photo next" } })
    expect((await matt.client.session(ended.id)).note).toBe("Passport photo next")
    expect(noted.version).toBe(ended.version + 1)
    await expectProblem(matt.client.updateSession(ended.id, { start: passport.id }), ProblemType.INVALID_REQUEST)
  })

  it("are one at a time, each only its owner's, and only of tasks they can see", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const jo = await server.user("Jo")
    const tap = await matt.addTask("Fix the tap")
    const endsAt = new Date(server.clock.now() + 60 * MINUTE).toISOString()

    await expectProblem(
      jo.client.createSession({ endsAt, items: [{ taskId: tap.id, minutes: 15 }] }),
      ProblemType.NOT_FOUND
    )
    const session = await matt.client.createSession({ endsAt, items: [{ taskId: tap.id, minutes: 15 }] })
    await expectProblem(matt.client.createSession({ endsAt, items: [] }), ProblemType.SESSION_OPEN)
    await expectProblem(jo.client.session(session.id), ProblemType.NOT_FOUND)
    await expectProblem(jo.client.updateSession(session.id, { end: true }), ProblemType.NOT_FOUND)
    await expectProblem(matt.client.session("not-an-id" as never), ProblemType.NOT_FOUND)
  })

  it("leave a task someone else finished meanwhile as it is", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [{ taskId: tap.id, minutes: 15 }],
      start: tap.id
    })
    await matt.client.changeStatus(tap.ref, { status: TaskStatus.DONE })
    await matt.client.updateSession(session.id, { end: true })
    expect((await matt.client.task(tap.ref)).status).toBe(TaskStatus.DONE)
  })

  it("take back a task finished by mistake: it's under way again, and the one moved on to waits", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const radiators = await matt.addTask("Bleed the radiators")
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [
        { taskId: tap.id, minutes: 15 },
        { taskId: radiators.id, minutes: 30 }
      ],
      start: tap.id
    })
    server.advance(5 * MINUTE)
    await matt.client.updateSession(session.id, { finish: SessionOutcome.DONE, start: radiators.id })
    expect((await matt.client.task(tap.ref)).status).toBe(TaskStatus.DONE)

    const undone = await matt.client.updateSession(session.id, { start: tap.id })
    expect(undone.current?.taskId).toBe(tap.id)
    expect(undone.items.map(({ task, outcome, spentMs }) => [task.title, outcome, spentMs])).toEqual([
      ["Fix the tap", undefined, 5 * MINUTE],
      ["Bleed the radiators", undefined, 0]
    ])
    expect((await matt.client.task(tap.ref)).status).toBe(TaskStatus.IN_PROGRESS)
    expect((await matt.client.task(radiators.ref)).status).toBe(TaskStatus.OPEN)
  })

  it("do a repeating task this time, and taking that back takes back the occurrence too", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const anki = await matt.addTask("Revise Anki cards", {
      repeat: { every: 1, unit: RepeatUnit.DAY, from: RepeatFrom.SCHEDULE }
    })
    const tap = await matt.addTask("Fix the tap")
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [
        { taskId: anki.id, minutes: 15 },
        { taskId: tap.id, minutes: 30 }
      ],
      start: anki.id
    })
    await matt.client.updateSession(session.id, { finish: SessionOutcome.DONE, start: tap.id })
    expect(await matt.client.task(anki.ref)).toMatchObject({ status: TaskStatus.OPEN, scheduled: "2026-01-06" })
    expect(await matt.client.occurrences(anki.ref)).toHaveLength(1)

    await matt.client.updateSession(session.id, { start: anki.id })
    expect(await matt.client.task(anki.ref)).toMatchObject({ status: TaskStatus.IN_PROGRESS, scheduled: "2026-01-05" })
    expect(await matt.client.occurrences(anki.ref)).toEqual([])
  })

  it("merge a note changed offline with a change made since, from the note it began from", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [{ taskId: tap.id, minutes: 15 }],
      start: tap.id
    })
    await matt.client.updateSession(session.id, { set: { note: "Washer\n\nPlumber" } })
    // Changed on another device meanwhile.
    await matt.client.updateSession(session.id, { set: { note: "Washer\n\nPlumber on Monday" } })

    const answer = await matt.client.op({
      id: uuidv7(Date.now()),
      kind: KindName.SESSION,
      type: "UPDATE",
      record: session.id,
      request: { set: { note: "15mm washer\n\nPlumber" } },
      base: { note: "Washer\n\nPlumber" }
    })
    expect((answer.record as { note: string }).note).toBe("15mm washer\n\nPlumber on Monday")
  })

  it("refuse to finish a task that's no longer the one under way, leaving it as it is", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const radiators = await matt.addTask("Bleed the radiators")
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [
        { taskId: tap.id, minutes: 15 },
        { taskId: radiators.id, minutes: 30 }
      ],
      start: tap.id
    })
    // Moved on, on another device.
    await matt.client.updateSession(session.id, { finish: SessionOutcome.STOPPED, start: radiators.id })

    await expect(
      matt.client.updateSession(session.id, { finish: SessionOutcome.DONE, finishing: tap.id })
    ).rejects.toMatchObject({ problem: { type: ProblemType.VERSION_CONFLICT } })
    expect(await matt.client.task(radiators.ref)).toMatchObject({ status: TaskStatus.IN_PROGRESS })
  })

  it("stop a task deleted while under way, and keep its place for when it's restored", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const radiators = await matt.addTask("Bleed the radiators")
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [
        { taskId: tap.id, minutes: 15 },
        { taskId: radiators.id, minutes: 30 }
      ],
      start: tap.id
    })
    server.advance(5 * MINUTE)
    await matt.client.deleteTask(tap.ref)
    const shown = await matt.client.session(session.id)
    expect(shown.current).toBeUndefined()
    expect(shown.items.map(({ task }) => task.title)).toEqual(["Bleed the radiators"])

    // Replanned without it, as all that's shown.
    server.advance(20 * MINUTE)
    await matt.client.updateSession(session.id, { set: { items: [{ taskId: radiators.id, minutes: 45 }] } })
    await matt.client.restoreTask(tap.ref)
    const restored = await matt.client.session(session.id)
    expect(restored.current).toBeUndefined()
    expect(restored.items.map(({ task, minutes, spentMs }) => [task.title, minutes, spentMs])).toEqual([
      ["Fix the tap", 15, 5 * MINUTE],
      ["Bleed the radiators", 45, 0]
    ])
  })

  it("start once however often the start is sent, moving its task on once", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const request = {
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [{ taskId: tap.id, minutes: 15 }],
      start: tap.id
    }
    const started = await matt.client.createSession(request, "start-the-tap")
    expect(await matt.client.createSession(request, "start-the-tap")).toEqual(started)
    expect((await matt.client.task(tap.ref)).version).toBe(tap.version + 1)
  })

  it("change together with their tasks, or not at all", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const radiators = await matt.addTask("Bleed the radiators")
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [
        { taskId: tap.id, minutes: 15 },
        { taskId: radiators.id, minutes: 30 }
      ],
      start: tap.id
    })
    await server.breakTask(radiators.id)
    await expect(
      matt.client.updateSession(session.id, { finish: SessionOutcome.DONE, start: radiators.id })
    ).rejects.toThrow()
    expect(await matt.client.session(session.id)).toEqual(session)
    expect((await matt.client.task(tap.ref)).status).toBe(TaskStatus.IN_PROGRESS)
  })

  it("are told of again when a task in them is restored or moved where they can see it, so it shows", async ({
    server
  }) => {
    const matt = await server.user("Matt")
    const jo = await server.user("Jo")
    await matt.addDomain("Home", "H")
    const house = await jo.addDomain("Jo's", "J")
    await server.shareDomain(house.id, matt)
    const tap = await matt.addTask("Fix the tap", { domain: "H", inbox: false })
    const shed = await matt.addTask("Clear the shed", { domain: "J", inbox: false })
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [
        { taskId: tap.id, minutes: 15 },
        { taskId: shed.id, minutes: 30 }
      ]
    })
    const planned = async (since: number): Promise<string[] | undefined> => {
      const found = (await matt.client.changes(since)).records.find(
        (record) => record.type === FeedRecordType.PUT && record.id === session.id
      )
      return found?.type === FeedRecordType.PUT
        ? (found.value as Session).items.map(({ task }) => task.title)
        : undefined
    }

    await matt.client.deleteTask(tap.id)
    let { cursor } = await matt.client.changes(0)
    await matt.client.restoreTask(tap.id)
    expect(await planned(cursor)).toEqual(["Fix the tap", "Clear the shed"])

    await jo.changeTask(shed.id, { inbox: true })
    ;({ cursor } = await matt.client.changes(0))
    await jo.changeTask(shed.id, { inbox: false })
    expect(await planned(cursor)).toEqual(["Fix the tap", "Clear the shed"])
  })

  it("are logged, once per change, with what changed", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const tap = await matt.addTask("Fix the tap")
    const from = server.logs.length
    const session = await matt.client.createSession({
      endsAt: new Date(server.clock.now() + 60 * MINUTE).toISOString(),
      items: [{ taskId: tap.id, minutes: 15 }],
      start: tap.id
    })
    await matt.client.updateSession(session.id, {
      set: { endsAt: new Date(server.clock.now() + 90 * MINUTE).toISOString() }
    })
    await matt.client.updateSession(session.id, { end: true })
    const logs = server.logs.slice(from).filter(({ code }) => code.startsWith("session."))
    expect(logs.map(({ code, fields }) => [code, fields["sessionId"]])).toEqual([
      [LOG_CODES.session.created, session.id],
      [LOG_CODES.session.changed, session.id],
      [LOG_CODES.session.ended, session.id]
    ])
    expect(logs.map(({ fields }) => fields["fields"])[1]).toBe("endsAt")
  })
})
