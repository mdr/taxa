import { z } from "zod"
import { ProblemType } from "@taxa/shared/api/problem"
import type { Held, OpContext, Outcome } from "@taxa/shared/kinds/operation"
import { reverted, RevertType, type LoggedChange } from "@taxa/shared/kinds/revert"
import type { Version } from "@taxa/shared/units"
import { changeTo } from "../activity/activity-store.ts"
import type { EntityId } from "../activity/entity-id.ts"
import { changedSinceText, isRedo, laterChangeBy } from "../activity/later-change.ts"
import { ProblemError } from "../http/problem-error.ts"
import { checked, ruled, sentenceOf } from "./op-request.ts"
import type { OpRun, ServerKind } from "./server-kind.ts"

const UndoRequestSchema = z.object({ version: z.number().int().min(1) })

export interface Undone<State> {
  outcome: Outcome<State>
  reverts: LoggedChange
  undoesVersion: Version
}

const listed = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "details") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

/**
 * Takes back the change that brought a record to a version, whoever made
 * it, unless what it changed has changed since. An undo is a change too, so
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
  const { version } = checked(UndoRequestSchema, request)
  const change = await changeTo(tx, id, version)
  if (!change)
    throw new ProblemError(
      ProblemType.NOT_FOUND,
      `${sentenceOf(held.name)} has no change to version ${version} to undo.`
    )
  await serverKind.refuseUndo?.(tx, change, held.name)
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
