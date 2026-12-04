import { describe, expect } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
import { ActivityType } from "@taxa/shared/activity/activity"
import { ClearableEventField, Firmness, WhenKind, type EventWhen } from "@taxa/shared/events/event"
import { eventId, uuidv7 } from "@taxa/shared/ids"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

const MINUTE = 60 * 1000

const at = (date: string, start: string, end?: string): EventWhen => ({
  kind: WhenKind.TIME,
  date,
  start,
  ...(end !== undefined && { end })
})
const days = (from: string, to = from): EventWhen => ({ kind: WhenKind.DAYS, from, to })

describe("events", () => {
  const it = useInProcessServer()

  it("lists what's happening on some days, whole days first, then by when each starts", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    // Monday 5 January: the next seven days run to Sunday the 11th.
    await matt.client.addEvent({ title: "Botany talk", when: at("2026-01-08", "19:00", "20:30") })
    await matt.client.addEvent({
      title: "Parcel",
      when: at("2026-01-08", "10:00", "14:00"),
      firmness: Firmness.LOOSE
    })
    await matt.client.addEvent({ title: "Edinburgh", when: days("2026-01-07", "2026-01-09"), place: "Edinburgh" })
    await matt.client.addEvent({ title: "Bin collection", when: days("2026-01-08") })
    await matt.client.addEvent({ title: "Next week", when: days("2026-01-12") })
    await matt.client.addEvent({ title: "Last week", when: at("2026-01-02", "09:00") })

    const week = await matt.client.events()
    expect(week.map(({ title }) => title)).toEqual(["Edinburgh", "Bin collection", "Parcel", "Botany talk"])
    expect(week[2]).toMatchObject({
      when: { kind: WhenKind.TIME, date: "2026-01-08", start: "10:00", end: "14:00" },
      firmness: Firmness.LOOSE,
      notes: "",
      version: 1
    })
    expect(week[3]!.firmness).toBe(Firmness.FIRM)
    expect(week[0]).toMatchObject({ place: "Edinburgh", when: days("2026-01-07", "2026-01-09") })

    // A trip that started before the range still shows on its later days.
    expect((await matt.client.events({ from: "2026-01-09", to: "2026-01-12" })).map(({ title }) => title)).toEqual([
      "Edinburgh",
      "Next week"
    ])
    expect(await matt.client.events({ from: "2026-01-03", to: "2026-01-03" })).toEqual([])
  })

  it("says who added an event, and where it came from", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const claude = await matt.agent("Claude Code", "mdr/life-admin")
    const parcel = await claude.client.addEvent({
      title: "Parcel from the garden centre",
      when: at("2026-01-06", "07:00", "19:00"),
      firmness: Firmness.LOOSE,
      source: "Email: Your order is on its way"
    })
    expect(await matt.client.event(parcel.id)).toMatchObject({
      source: "Email: Your order is on its way",
      addedBy: { user: { name: "Matt" }, agent: { name: "Claude Code" }, agentContext: "mdr/life-admin" }
    })
    expect(server.logs.filter(({ code }) => code === "event.added").map(({ fields }) => fields)).toEqual([
      expect.objectContaining({ eventId: parcel.id, version: 1 })
    ])
    expect(JSON.stringify(server.logs)).not.toContain("garden")
  })

  it("won't add an event that ends before it starts, or without saying which domain", async ({ server }) => {
    const matt = await server.user("Matt")
    await expectProblem(matt.client.addEvent({ title: "Talk", when: days("2026-01-06") }), ProblemType.INVALID_REQUEST)
    await matt.addDomain("Matt", "M")
    await matt.addDomain("Home", "H")
    await expectProblem(matt.client.addEvent({ title: "Talk", when: days("2026-01-06") }), ProblemType.INVALID_REQUEST)
    await expectProblem(
      matt.client.addEvent({ title: "Talk", when: at("2026-01-06", "19:00", "18:00"), domain: "M" }),
      ProblemType.INVALID_REQUEST
    )
    await expectProblem(
      matt.client.addEvent({ title: "Trip", when: days("2026-01-08", "2026-01-07"), domain: "M" }),
      ProblemType.INVALID_REQUEST
    )
    await expectProblem(
      matt.client.addEvent({ title: "  ", when: days("2026-01-06"), domain: "M" }),
      ProblemType.INVALID_REQUEST
    )
    expect(await matt.client.addEvent({ title: "Talk", when: days("2026-01-06"), domain: "h" })).toMatchObject({
      title: "Talk"
    })
  })

  it("adds an event once, however often the request is retried", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const first = await matt.client.addEvent({ title: "Talk", when: days("2026-01-06") }, "key-1")
    expect(await matt.client.addEvent({ title: "Talk", when: days("2026-01-06") }, "key-1")).toEqual(first)
    const id = eventId(uuidv7(server.clock.now()))
    await matt.client.addEvent({ id, title: "Class", when: days("2026-01-07") })
    await expectProblem(
      matt.client.addEvent({ id, title: "Class", when: days("2026-01-07") }),
      ProblemType.INVALID_REQUEST
    )
    expect((await matt.client.events()).map(({ title }) => title)).toEqual(["Talk", "Class"])
  })

  it("is seen and changed only by those sharing its domain", async ({ server }) => {
    const matt = await server.user("Matt")
    const anna = await server.user("Anna")
    await matt.addDomain("Matt", "M")
    await anna.addDomain("Anna", "A")
    const talk = await matt.client.addEvent({ title: "Talk", when: days("2026-01-06") })
    expect(await anna.client.events()).toEqual([])
    await expectProblem(anna.client.event(talk.id), ProblemType.NOT_FOUND)
    await expectProblem(anna.client.updateEvent(talk.id, { set: { title: "Mine" } }), ProblemType.NOT_FOUND)
    await expectProblem(anna.client.deleteEvent(talk.id), ProblemType.NOT_FOUND)
    await expectProblem(
      matt.client.addEvent({ title: "x", when: days("2026-01-06"), domain: "A" }),
      ProblemType.NOT_FOUND
    )
  })

  it("changes and empties fields, refusing a change made against an old version", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    await matt.addDomain("Work", "W")
    const talk = await matt.client.addEvent({ title: "Talk", when: days("2026-01-08"), place: "Hall", domain: "M" })
    server.advance(MINUTE)
    const changed = await matt.client.updateEvent(
      talk.id,
      {
        set: { when: at("2026-01-08", "19:00"), firmness: Firmness.LOOSE, domain: "W" },
        clear: [ClearableEventField.PLACE]
      },
      talk.version
    )
    expect(changed).toMatchObject({ when: at("2026-01-08", "19:00"), firmness: Firmness.LOOSE, version: 2 })
    expect(changed.place).toBeUndefined()
    expect(changed.updatedAt).toBe("2026-01-05T09:01:00.000Z")
    await expectProblem(
      matt.client.updateEvent(talk.id, { set: { title: "Old" } }, talk.version),
      ProblemType.VERSION_CONFLICT
    )
    // Setting what's there already changes nothing.
    expect(await matt.client.updateEvent(talk.id, { set: { when: at("2026-01-08", "19:00") } })).toMatchObject({
      version: 2
    })
    const [, change] = await matt.client.eventActivity(talk.id)
    expect(change).toMatchObject({ type: ActivityType.EVENT_CHANGED, version: 2 })
    expect(Object.keys(change!.changes).sort()).toEqual(["domainId", "firmness", "place", "when"])
  })

  it("deletes and restores an event, and undoes and redoes changes to it", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const talk = await matt.client.addEvent({ title: "Talk", when: days("2026-01-08") })
    const moved = await matt.client.updateEvent(talk.id, { set: { when: days("2026-01-09"), title: "Botany talk" } })

    const undone = await matt.client.undoEvent(talk.id, moved.version)
    expect(undone).toMatchObject({ title: "Talk", when: days("2026-01-08"), version: 3 })
    expect(await matt.client.undoEvent(talk.id, undone.version)).toMatchObject({
      title: "Botany talk",
      when: days("2026-01-09")
    })

    await matt.client.deleteEvent(talk.id)
    expect(await matt.client.events()).toEqual([])
    // Still there to look at, and restore.
    expect((await matt.client.event(talk.id)).deletedAt).toBe("2026-01-05T09:00:00.000Z")
    const restored = await matt.client.restoreEvent(talk.id)
    expect(restored).toMatchObject({ title: "Botany talk" })
    expect(restored.deletedAt).toBeUndefined()

    // Undoing adding it deletes it.
    await matt.client.undoEvent(talk.id, 1)
    expect(await matt.client.events()).toEqual([])
  })

  it("accepts changes to a deleted event, which stays deleted until it's restored", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const talk = await matt.client.addEvent({ title: "Talk", when: days("2026-01-08") })
    await matt.client.deleteEvent(talk.id)
    const renamed = await matt.client.updateEvent(talk.id, { set: { title: "Botany talk" } })
    expect(renamed).toMatchObject({ title: "Botany talk", version: 3, deletedAt: "2026-01-05T09:00:00.000Z" })
    expect(await matt.client.undoEvent(talk.id, renamed.version)).toMatchObject({ title: "Talk", version: 4 })
    expect(await matt.client.events()).toEqual([])
    expect((await matt.client.restoreEvent(talk.id)).deletedAt).toBeUndefined()
    expect((await matt.client.events()).map(({ title }) => title)).toEqual(["Talk"])
  })

  it("won't undo a change to something changed since, saying by whom", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Matt", "M")
    const claude = await matt.agent("Claude Code")
    const talk = await matt.client.addEvent({ title: "Talk", when: days("2026-01-08") })
    const moved = await matt.client.updateEvent(talk.id, { set: { when: days("2026-01-09") } })
    await claude.client.updateEvent(talk.id, { set: { when: at("2026-01-09", "19:00") } })
    const problem = await expectProblem(matt.client.undoEvent(talk.id, moved.version), ProblemType.VERSION_CONFLICT)
    expect(problem.message).toBe(
      "Can't undo that: Claude Code for Matt changed that event since, and undoing it would overwrite their change."
    )
    // A change to another field doesn't stand in the way.
    const renamed = await matt.client.updateEvent(talk.id, { set: { title: "Botany talk" } })
    await claude.client.updateEvent(talk.id, { set: { notes: "Zoom" } })
    expect(await matt.client.undoEvent(talk.id, renamed.version)).toMatchObject({ title: "Talk", notes: "Zoom" })
  })
})
