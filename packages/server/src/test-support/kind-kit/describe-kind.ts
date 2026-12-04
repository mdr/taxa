import { describe, expect } from "vite-plus/test"
import type { FieldChange } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { CoreOp } from "@taxa/shared/kinds/kind"
import type { EntityId } from "../../activity/entity-id.ts"
import type { ServerKind } from "../../kinds/server-kind.ts"
import type { InProcessServer } from "../in-process-server.ts"
import { useInProcessServer } from "../use-in-process-server.ts"
import { expectRefused, KindBench, type Kept, type KindFixtures, type OperationCase } from "./kind-bench.ts"

/** A change turned round: what undoing it logs. */
const turnedRound = (changes: Record<string, FieldChange>): Record<string, FieldChange> =>
  Object.fromEntries(
    Object.entries(changes).map(([key, { from, to }]) => [
      key,
      { ...(to !== undefined && { from: to }), ...(from !== undefined && { to: from }) }
    ])
  )

/**
 * The generic core's specs: retries, versions, replaced values, undo and
 * scope. They test the core, which every kind shares, so they run against
 * one kind, with one ordinary change and, where the kind has one, a change
 * with effects on other records, which take a path of their own. What
 * differs between kinds (each operation's rules) is unit tested with the
 * kind; that each kind is wired to the core is shown by its doors' specs.
 * They ask the core directly, so they hold whichever door a request comes
 * through.
 */
export const describeKind = <State extends object, Shown extends Kept<Id>, Id extends EntityId>(
  serverKind: ServerKind<State, Shown, Id>,
  fixtures: KindFixtures<Shown>
): void => {
  const { kind } = serverKind
  const { clash } = fixtures
  const anyCase = fixtures.change
  /** The changes that take different paths through the core: an ordinary one, deleting, and one with effects. */
  const cases: OperationCase<Shown>[] = [
    anyCase,
    { type: CoreOp.DELETE, request: () => ({}) },
    ...(fixtures.withEffects ? [fixtures.withEffects] : [])
  ]
  const named = ({ type, name }: OperationCase<Shown>): string => (name ? `${type} (${name})` : type)
  const clashCase = (request: unknown): OperationCase<Shown> => ({ type: clash.type, request: () => request })
  /** What a clash is filed under: the field, or the group it changes with. */
  const clashField = kind.fields[clash.field as keyof State & string].group ?? clash.field

  describe(`the generic core, against ${kind.noun}s`, () => {
    const it = useInProcessServer()
    const benchOn = async (server: InProcessServer): Promise<KindBench<State, Shown, Id>> =>
      new KindBench(server, serverKind, fixtures, await fixtures.world(server))

    describe("asked twice with the same id, changes things once", () => {
      it("making one", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const { type, request } = fixtures.create
        const first = await bench.ask(member, type, fixtures.newId(), request, { id: "made-once" })
        const again = await bench.ask(member, type, fixtures.newId(), request, { id: "made-once" })
        expect(again).toEqual(first)
        expect((await bench.now(first.record)).version).toBe(1)
      })

      it.for(cases.map((each) => [named(each), each] as const))("%s", async ([, each], { server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const record = await bench.madeFor(each)
        const first = await bench.try(member, each, record, { id: "once" })
        const again = await bench.try(member, each, record, { id: "once" })
        expect(first.changed).toBe(true)
        expect(again).toEqual(first)
        expect((await bench.now(record)).version).toBe(record.version + 1)
        expect(await server.activityOf(record.id)).toHaveLength(record.version + 1)
      })

      it("an undo", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const changed = (await bench.try(member, anyCase, await bench.madeFor(anyCase))).record
        const first = await bench.undo(member, changed, { id: "undone-once" })
        expect(await bench.undo(member, changed, { id: "undone-once" })).toEqual(first)
        expect((await bench.now(changed)).version).toBe(changed.version + 1)
      })

      it("even when both arrive at once", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const record = await bench.madeFor(anyCase)
        const [one, other] = await Promise.all([
          bench.try(member, anyCase, record, { id: "at-once" }),
          bench.try(member, anyCase, record, { id: "at-once" })
        ])
        expect(other).toEqual(one)
        expect((await bench.now(record)).version).toBe(record.version + 1)
      })

      it("and refuses the id for a different operation", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const record = await bench.madeFor(anyCase)
        await bench.try(member, anyCase, record, { id: "mine" })
        await expectRefused(bench.undo(member, record, { id: "mine" }), ProblemType.INVALID_REQUEST)
      })

      it("and a refused operation leaves its id free to try again", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const record = await bench.madeFor(anyCase)
        const stale = { id: "retried", ifMatch: record.version + 1 }
        await expectRefused(bench.try(member, anyCase, record, stale), ProblemType.VERSION_CONFLICT)
        expect((await bench.try(member, anyCase, record, { id: "retried" })).changed).toBe(true)
      })
    })

    describe("with a version to match", () => {
      it("a change is refused unless the record is at it", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const record = await bench.madeFor(anyCase)
        const stale = bench.try(member, anyCase, record, { ifMatch: record.version + 1 })
        const problem = await expectRefused(stale, ProblemType.VERSION_CONFLICT)
        expect(problem.current).toMatchObject({ id: record.id, version: record.version })
        expect((await bench.now(record)).version).toBe(record.version)
        const matched = await bench.try(member, anyCase, record, { ifMatch: record.version })
        expect(matched.record.version).toBe(record.version + 1)
      })

      it("an undo is refused unless the record is at it", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const changed = (await bench.try(member, anyCase, await bench.madeFor(anyCase))).record
        const stale = bench.undo(member, changed, { ifMatch: changed.version - 1 })
        await expectRefused(stale, ProblemType.VERSION_CONFLICT)
        expect((await bench.undo(member, changed, { ifMatch: changed.version })).changed).toBe(true)
      })
    })

    describe("a value someone else had set since the asker last looked", () => {
      it("is replaced, and the change's activity says whose it was", async ({ server }) => {
        const bench = await benchOn(server)
        const { member, colleague } = bench.world
        const seen = await bench.make()
        const theirs = await bench.try(colleague, clashCase(clash.theirs), seen)
        const ours = await bench.try(member, clashCase(clash.ours), seen, { seen: seen.version })
        expect(ours.replaced).toEqual([{ field: clashField, version: theirs.record.version }])
        const logged = (await server.activityOf(seen.id)).at(-1)
        expect(logged?.replaced).toMatchObject([
          { field: clashField, version: theirs.record.version, by: { user: { name: colleague.name } } }
        ])
      })

      it.skipIf(clash.elsewhere === undefined)("isn't, when they changed something else", async ({ server }) => {
        const bench = await benchOn(server)
        const { member, colleague } = bench.world
        const seen = await bench.make()
        await bench.try(colleague, clashCase(clash.elsewhere), seen)
        const ours = await bench.try(member, clashCase(clash.ours), seen, { seen: seen.version })
        expect(ours.replaced).toEqual([])
        expect((await server.activityOf(seen.id)).at(-1)?.replaced).toBeUndefined()
      })

      it("isn't, when the earlier change was the asker's own, or the asker doesn't say what they saw", async ({
        server
      }) => {
        const bench = await benchOn(server)
        const { member, colleague } = bench.world
        const seen = await bench.make()
        await bench.try(member, clashCase(clash.theirs), seen)
        expect((await bench.try(member, clashCase(clash.ours), seen, { seen: seen.version })).replaced).toEqual([])
        await bench.try(colleague, clashCase(clash.theirs), seen)
        expect((await bench.try(member, clashCase(clash.ours), seen)).replaced).toEqual([])
      })

      it("is counted replaced by deleting the record unseen", async ({ server }) => {
        const bench = await benchOn(server)
        const { member, colleague } = bench.world
        const seen = await bench.make()
        const theirs = await bench.try(colleague, clashCase(clash.theirs), seen)
        const deleted = await bench.ask(member, CoreOp.DELETE, seen.id, {}, { seen: seen.version })
        expect(deleted.replaced).toEqual([{ field: clashField, version: theirs.record.version }])
      })
    })

    describe("undo", () => {
      it("takes back making one, and undoing that brings it back", async ({ server }) => {
        const bench = await benchOn(server)
        const { member } = bench.world
        const made = await bench.make()
        const undone = await bench.undo(member, made)
        expect(undone.changes["deletedAt"]?.to).toBeDefined()
        const redone = await bench.undo(member, undone.record)
        expect(redone.changes["deletedAt"]?.from).toBeDefined()
        expect(redone.record.version).toBe(3)
      })

      it.for(cases.map((each) => [named(each), each] as const))(
        "takes back %s, and undoing that redoes it",
        async ([, each], { server }) => {
          const bench = await benchOn(server)
          const { member } = bench.world
          const done = await bench.try(member, each, await bench.madeFor(each))
          const undone = await bench.undo(member, done.record)
          expect(undone.changes).toEqual(turnedRound(done.changes))
          const redone = await bench.undo(member, undone.record)
          expect(redone.changes).toEqual(done.changes)
          const log = await server.activityOf(done.record.id)
          expect(log.slice(-2).map(({ undoesVersion }) => undoesVersion)).toEqual([
            done.record.version,
            undone.record.version
          ])
        }
      )

      it("is refused once someone else has changed what it would put back", async ({ server }) => {
        const bench = await benchOn(server)
        const { member, colleague } = bench.world
        const ours = await bench.try(member, clashCase(clash.ours), await bench.make())
        await bench.try(colleague, clashCase(clash.theirs), ours.record)
        const problem = await expectRefused(bench.undo(member, ours.record), ProblemType.VERSION_CONFLICT)
        expect(problem.message).toContain(colleague.name)
        if (!serverKind.refusesByRecord)
          expect(problem.message).toContain(kind.fields[clash.field as keyof State & string].label)
        expect((await bench.now(ours.record)).version).toBe(ours.record.version + 1)
      })

      it("is refused for a version no change made", async ({ server }) => {
        const bench = await benchOn(server)
        const made = await bench.make()
        const never = bench.ask(bench.world.member, CoreOp.UNDO, made.id, { version: 99 })
        await expectRefused(never, ProblemType.NOT_FOUND)
      })
    })

    describe("scope", () => {
      it("refuses to make one where one with its id exists", async ({ server }) => {
        const bench = await benchOn(server)
        const made = await bench.make()
        const again = bench.ask(bench.world.member, fixtures.create.type, made.id, fixtures.create.request)
        await expectRefused(again, ProblemType.INVALID_REQUEST)
      })

      it.for(
        [anyCase, { type: CoreOp.UNDO, request: () => ({ version: 1 }) }].map((each) => [named(each), each] as const)
      )("%s is beyond someone outside it", async ([, each], { server }) => {
        const bench = await benchOn(server)
        const { member, colleague, outsider } = bench.world
        const record = await bench.madeFor(each)
        await expectRefused(bench.try(outsider, each, record), ProblemType.NOT_FOUND)
        expect((await bench.now(record)).version).toBe(record.version)
        if (!fixtures.narrowed) return
        const narrowed = await bench.madeFor({ ...each, from: fixtures.narrowed(each.from ?? fixtures.create.request) })
        await expectRefused(bench.try(colleague, each, narrowed), ProblemType.NOT_FOUND)
        expect((await bench.try(member, each, narrowed)).changed).toBe(true)
      })
    })
  })
}
