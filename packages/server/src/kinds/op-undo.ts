import { z } from "zod"
import { ProblemType } from "@taxa/shared/api/problem"
import { actorText } from "@taxa/shared/identity/actor-text"
import type { Kind } from "@taxa/shared/kinds/kind"
import type { Held, OpContext, Outcome } from "@taxa/shared/kinds/operation"
import { reverted, RevertType, type LoggedChange } from "@taxa/shared/kinds/revert"
import type { Version } from "@taxa/shared/units"
import { changeTo } from "../activity/activity-store.ts"
import type { EntityId } from "../activity/entity-id.ts"
import { changedSinceText, isRedo, laterChangeBy, laterChangeByOther } from "../activity/later-change.ts"
import { ProblemError } from "../http/problem-error.ts"
import { versionMadeBy } from "./op-idempotency.ts"
import { checked, ruled, sentenceOf } from "./op-request.ts"
import type { OpRun, ServerKind } from "./server-kind.ts"

/** The version to take back, or the operation that made it: what a device queued it after, before it knew the version. */
const UndoRequestSchema = z.union([z.object({ version: z.number().int().min(1) }), z.object({ op: z.string().min(1) })])

export interface Undone<State> {
  outcome: Outcome<State>
  reverts: LoggedChange
  undoesVersion: Version
}

const listed = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "details") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

/** Whether taking a change back removes the record as if never made: its making, or a redo of that. */
const removes = <State>({ history }: Kind<State>, { type, changes }: LoggedChange): boolean =>
  type === history?.created || (type === history?.restored && changes["uncreated"] !== undefined)

/**
 * Takes back the change that brought a record to a version, whoever made
 * it, unless what it changed has changed since, or it made the record and
 * someone else has changed that since. An undo is a change too, so
 * undoing it again redoes what it undid.
 */
export const undone = async <State extends object, Shown, Id extends string>(
  { tx, caller }: OpRun,
  serverKind: ServerKind<State, Shown, Id>,
  id: EntityId,
  held: Held<State>,
  request: unknown,
  context: OpContext
): Promise<Undone<State>> => {
  const { kind } = serverKind
  const asked = checked(UndoRequestSchema, request)
  const version =
    "version" in asked ? asked.version : await versionMadeBy(tx, caller, asked.op, { kind: kind.name, record: id })
  if (version === undefined)
    throw new ProblemError(ProblemType.NOT_FOUND, `${sentenceOf(held.name)} has no change by that operation to undo.`)
  const change = await changeTo(tx, id, version)
  if (!change)
    throw new ProblemError(
      ProblemType.NOT_FOUND,
      `${sentenceOf(held.name)} has no change to version ${version} to undo.`
    )
  if (removes(kind, change)) {
    const by = await laterChangeByOther(tx, id, version, caller)
    if (by)
      throw new ProblemError(
        ProblemType.VERSION_CONFLICT,
        `Can't undo that: ${actorText(by)} changed ${held.name} since, and undoing it would lose their change. Delete it instead.`
      )
    // What's under it (a task's comments) goes with it.
    for (const child of (await serverKind.children?.(tx, id as string as Id)) ?? []) {
      const under = await laterChangeByOther(tx, child.id as EntityId, 0, caller)
      if (under)
        throw new ProblemError(
          ProblemType.VERSION_CONFLICT,
          `Can't undo that: ${actorText(under)} commented on ${held.name} since, and undoing it would lose that. Delete it instead.`
        )
    }
  }
  await serverKind.refuseUndo?.(tx, change, held.name, id)
  const result = ruled(() => reverted(kind, held, change, context))
  if (result.type === RevertType.REVERTED) return { outcome: result.outcome, reverts: change, undoesVersion: version }
  const redoing = await isRedo(tx, id, change.undoesVersion)
  const by = await laterChangeBy(tx, id, version, result.fields)
  const labels = [...new Set(result.fields.map((field) => kind.fields[field as keyof State & string].label))]
  throw new ProblemError(
    ProblemType.VERSION_CONFLICT,
    changedSinceText(
      { redoing, what: serverKind.refusesByRecord ? held.name : `${held.name}'s ${listed(labels)}`, by },
      caller
    )
  )
}
