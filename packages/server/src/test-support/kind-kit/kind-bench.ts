import { expect } from "vite-plus/test"
import type { ProblemType, Problem } from "@taxa/shared/api/problem"
import { CoreOp, isOp } from "@taxa/shared/kinds/kind"
import type { OpAnswer, OpRequest } from "@taxa/shared/kinds/operation"
import type { Version } from "@taxa/shared/units"
import type { EntityId } from "../../activity/entity-id.ts"
import { ProblemError } from "../../http/problem-error.ts"
import type { ServerKind } from "../../kinds/server-kind.ts"
import type { InProcessServer } from "../in-process-server.ts"
import type { TestCaller } from "../test-user.ts"

/** What the kit needs of a record as it's shown. */
export interface Kept<Id> {
  id: Id
  version: Version
}

/** Who a kind's specs are played by. */
export interface KindWorld {
  /** Someone in the record's scope, who makes it. */
  member: TestCaller
  /** Someone else in its scope. */
  colleague: TestCaller
  /** Someone outside it. */
  outsider: TestCaller
}

/** An operation to try, on a record made for it. */
export interface OperationCase<Shown> {
  type: string
  /** What sets this case apart, where a type has several. */
  name?: string
  /** The request that makes the record it's tried on, where the usual one won't do. */
  from?: unknown
  request: (record: Shown) => unknown
}

/** What a kind supplies to get the shared specs: how to make one, and an example of each operation. */
export interface KindFixtures<Shown> {
  world: (server: InProcessServer) => Promise<KindWorld>
  /** A new record's id. */
  newId: () => string
  /** The operation that makes one, seen by the member and the colleague alike. */
  create: { type: string; request: unknown }
  /** A request to make one, changed to make one only its maker sees, if the kind's scope narrows. */
  narrowed?: (request: unknown) => unknown
  /** An ordinary change to a record that exists. */
  change: OperationCase<Shown>
  /** A change with effects on other records, which the core runs as nested operations, if the kind has one. */
  withEffects?: OperationCase<Shown>
  /** Two requests that set one field to different values, and one that leaves that field alone, if the kind has another to change. */
  clash: { type: string; field: string; ours: unknown; theirs: unknown; elsewhere?: unknown }
}

/** What an operation is asked with, besides its request. */
type Asking = Partial<Pick<OpRequest, "id" | "ifMatch" | "seen">>

/** The call is refused with a problem of this type; the problem, for more checks. */
export const expectRefused = async (call: Promise<unknown>, type: ProblemType): Promise<Problem> => {
  const error: unknown = await call.then(
    () => undefined,
    (thrown: unknown) => thrown
  )
  expect(error, `a ${type} refusal`).toBeInstanceOf(ProblemError)
  const { problem } = error as ProblemError
  expect(problem.type).toBe(type)
  return problem
}

/** One test's server, kind and people, for asking the core for operations. */
export class KindBench<State extends object, Shown extends Kept<Id>, Id extends EntityId> {
  readonly server: InProcessServer
  readonly world: KindWorld
  readonly #kind: ServerKind<State, Shown, Id>
  readonly #fixtures: KindFixtures<Shown>

  constructor(
    server: InProcessServer,
    kind: ServerKind<State, Shown, Id>,
    fixtures: KindFixtures<Shown>,
    world: KindWorld
  ) {
    this.server = server
    this.world = world
    this.#kind = kind
    this.#fixtures = fixtures
  }

  /** Any operation, on a record named by id. */
  ask(as: TestCaller, type: string, record: string, request: unknown, asking: Asking = {}): Promise<OpAnswer<Shown>> {
    return this.server.apply(as, this.#kind, {
      id: undefined,
      ifMatch: undefined,
      seen: undefined,
      ...asking,
      type,
      record,
      request
    })
  }

  /** A new record, made by the member. */
  async make(request: unknown = this.#fixtures.create.request): Promise<Shown> {
    const { record } = await this.ask(this.world.member, this.#fixtures.create.type, this.#fixtures.newId(), request)
    return record
  }

  /** The record a case is tried on: deleted first, for restoring. */
  async madeFor({ type, from }: OperationCase<Shown>): Promise<Shown> {
    const made = await this.make(from)
    return isOp(type, CoreOp.RESTORE) ? (await this.ask(this.world.member, CoreOp.DELETE, made.id, {})).record : made
  }

  /** A case's operation, on the record made for it. */
  try(
    as: TestCaller,
    { type, request }: OperationCase<Shown>,
    record: Shown,
    asking: Asking = {}
  ): Promise<OpAnswer<Shown>> {
    return this.ask(as, type, record.id, request(record), asking)
  }

  undo(as: TestCaller, record: Shown, asking: Asking = {}): Promise<OpAnswer<Shown>> {
    return this.ask(as, CoreOp.UNDO, record.id, { version: record.version }, asking)
  }

  /** The record as it is now. */
  now(record: Shown): Promise<Shown> {
    return this.server.shown(this.#kind, record.id)
  }
}
