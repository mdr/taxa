import type { ActivityType } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { dateIn } from "@taxa/shared/dates/plain-date"
import { uuidv7 } from "@taxa/shared/ids"
import { deleted, restored, uncreated } from "@taxa/shared/kinds/deletion"
import { CoreOp, coreOpOf } from "@taxa/shared/kinds/kind"
import type { Held, OpAnswer, OpContext, OpRequest, Outcome } from "@taxa/shared/kinds/operation"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import type { Instant, Version } from "@taxa/shared/units"
import { recordActivity } from "../activity/activity-store.ts"
import type { Caller } from "../auth/caller.ts"
import { audienceChanged, changeRow, writeChanges } from "../changes/change-log.ts"
import type { Db } from "../database/database.ts"
import { transaction } from "../database/transaction.ts"
import { ProblemError } from "../http/problem-error.ts"
import { callerFields } from "../telemetry/change-fields.ts"
import type { ServerLogCode, ServerLogger } from "../telemetry/log.ts"
import { claimed, keep, keyOf } from "./op-idempotency.ts"
import { mergedText } from "./op-text-merge.ts"
import { replacedSince } from "./op-replaced.ts"
import { checked, ruled, sentenceOf } from "./op-request.ts"
import { undone } from "./op-undo.ts"
import type { OpRun, ServerKind, Target } from "./server-kind.ts"

/** What the core changes records through. */
export interface Core {
  db: Db
  log: ServerLogger
}

/** What an operation comes to, before anything's saved. */
interface Planned<State> {
  outcome: Outcome<State>
  /** What the activity log calls it, unless the outcome says otherwise. */
  activity: ActivityType | undefined
  code: ServerLogCode
  request: unknown
  reverts?: LoggedChange
  undoesVersion?: Version
}

/** How far back a queued operation may say it was made: further, and it's taken as made this long ago. */
const MADE_AT_LIMIT = 60 * 24 * 60 * 60 * 1000

/** When an operation was made, as the core takes it: a person's, clamped, since a device's clock can be wrong; never an agent's. */
const madeAtFor = (caller: Caller, madeAt: Instant | undefined, now: Instant): Instant | undefined =>
  madeAt === undefined || caller.agent ? undefined : Math.max(Math.min(madeAt, now), now - MADE_AT_LIMIT)

/**
 * What an operation is applied with. Its own times (a task done, a record
 * made) and "today" for its rules are when the person made it, which for one
 * queued offline is earlier than now; the logs and versions are the server's.
 */
const contextOf = ({ caller, now, madeAt }: OpRun): OpContext => {
  const at = madeAt ?? now
  return {
    actor: { userId: caller.user.id, agentId: caller.agent?.id, agentContext: caller.agentContext },
    now: at,
    today: dateIn(caller.user.timeZone, at),
    newId: () => uuidv7(at)
  }
}

/** One of the core's own operations on a record: delete, restore, uncreate or undo. */
const corePlanned = async <State extends object, Shown, Id extends string>(
  run: OpRun,
  serverKind: ServerKind<State, Shown, Id>,
  op: OpRequest,
  { id, held }: { id: Id; held: Held<State> }
): Promise<Planned<State> | undefined> => {
  const coreOp = coreOpOf(op.type)
  if (coreOp === undefined) return undefined
  const { kind, codes } = serverKind
  const entity = serverKind.entityOf?.(id)
  const cannot = (what: string): ProblemError =>
    new ProblemError(ProblemType.INVALID_REQUEST, `A ${kind.noun} can't be ${what}.`)
  if (!codes) throw cannot("deleted, restored or undone")
  if (coreOp !== CoreOp.UNDO && !kind.deletion) throw cannot("deleted or restored")
  const context = contextOf(run)
  const { request } = op
  switch (coreOp) {
    case CoreOp.DELETE:
      return { outcome: deleted(held, context), activity: kind.history?.deleted, code: codes.deleted, request }
    case CoreOp.UNCREATE:
      return { outcome: uncreated(held, context), activity: kind.history?.deleted, code: codes.deleted, request }
    case CoreOp.RESTORE:
      return { outcome: restored(held), activity: kind.history?.restored, code: codes.restored, request }
    case CoreOp.UNDO:
      if (entity === undefined) throw cannot("undone")
      return {
        ...(await undone(run, serverKind, entity, held, request, context)),
        activity: undefined,
        code: codes.undone,
        request
      }
  }
}

/** What an operation would do to its record, by the kind's rules: nothing's saved yet. */
const planned = async <State extends object, Shown, Id extends string>(
  run: OpRun,
  serverKind: ServerKind<State, Shown, Id>,
  op: OpRequest,
  target: Target<State, Id>
): Promise<Planned<State>> => {
  const { id, held } = target
  const core = held && (await corePlanned(run, serverKind, op, { id, held }))
  if (core) return core
  const bound = serverKind.operations[op.type]
  if (!bound)
    throw new ProblemError(ProblemType.INVALID_REQUEST, `A ${serverKind.kind.noun} has no operation ${op.type}.`)
  const { operation, code } = bound
  const request = await bound.resolve(run, checked(operation.request, op.request), target)
  const context = contextOf(run)
  const outcome = ruled(() => {
    if (operation.creates) return operation.apply(request, context)
    if (!held) throw new Error(`${op.type} needs a ${serverKind.kind.noun} that exists`)
    return operation.apply(held, request, context)
  })
  return { outcome, activity: operation.activity, code: bound.codeFor?.(outcome) ?? code, request }
}

/** The record an operation is for: found and locked, or, for one that creates, not there yet. */
const targetOf = async <State extends object, Shown, Id extends string>(
  { tx, caller }: OpRun,
  serverKind: ServerKind<State, Shown, Id>,
  op: OpRequest,
  unseen: boolean
): Promise<Target<State, Id>> => {
  const { kind } = serverKind
  if (serverKind.operations[op.type]?.operation.creates) {
    const id = serverKind.idOf(op.record)
    if (await serverKind.exists(tx, id))
      throw new ProblemError(ProblemType.INVALID_REQUEST, `A ${kind.noun} with id ${id} already exists.`)
    return { id, held: undefined }
  }
  const found = await serverKind.find(tx, unseen ? undefined : caller, op.record)
  if (!unseen) await serverKind.mayChange?.(tx, caller, found.id)
  if (op.ifMatch !== undefined && op.ifMatch !== found.held.version)
    throw new ProblemError(
      ProblemType.VERSION_CONFLICT,
      `${sentenceOf(found.held.name)} has changed since version ${op.ifMatch}: it's at version ${found.held.version} now.`,
      await serverKind.shown(tx, found.id)
    )
  return found
}

export interface Applied<Shown, Id> {
  id: Id
  answer: OpAnswer<Shown>
}

/** Whether an operation says enough to merge its text: what its sender started from, or saw. Not the core's, which merge nothing. */
const mergesText = (op: OpRequest): boolean =>
  (op.seen !== undefined || op.base !== undefined) && coreOpOf(op.type) === undefined

/**
 * Applies one operation in a transaction already begun: for the operation a
 * request asks for, and for those it sets off on other records. `unseen`
 * reaches a record the caller can't see, as an effect may need to.
 */
export const applyWithin = async <State extends object, Shown, Id extends string>(
  run: OpRun,
  serverKind: ServerKind<State, Shown, Id>,
  op: OpRequest,
  { unseen = false }: { unseen?: boolean } = {}
): Promise<Applied<Shown, Id>> => {
  const { tx, caller, now } = run
  const { kind } = serverKind
  const target = await targetOf(run, serverKind, op, unseen)
  const { id, held } = target
  const plan = await planned(run, serverKind, op, target)
  const { activity, code, request, reverts, undoesVersion } = plan
  const entity = serverKind.entityOf?.(id)
  // Text changed by someone who hadn't seen the latest is merged with it.
  const { outcome, clean } =
    held && mergesText(op)
      ? await mergedText(
          tx,
          { entityId: entity, caller, request: op.request, seen: op.seen, base: op.base },
          kind.fields,
          plan.outcome
        )
      : { outcome: plan.outcome, clean: new Set<string>() }
  const { state, changes } = outcome
  // A change that matches the record as it is has no effect: no new version, and nothing to log.
  if (Object.keys(changes).length === 0) {
    await serverKind.unchanged?.(run, id, request)
    return { id, answer: { record: await serverKind.shown(tx, id), changed: false, changes, replaced: [] } }
  }
  const version = (held?.version ?? 0) + 1
  if (held) await serverKind.save(tx, id, { outcome, version, now })
  else await serverKind.insert(tx, id, state, { caller, now, madeAt: run.madeAt ?? now })
  const audience = await serverKind.audience(tx, state)
  const before = held && (await serverKind.audience(tx, held.state))
  run.changed.push(
    changeRow({ kind: kind.name, recordId: id, version, fields: Object.keys(changes) }, audience, before)
  )
  // What's under it is seen by whoever sees it: when that changes, so does theirs, though they didn't change.
  if (audienceChanged(audience, before))
    for (const child of (await serverKind.children?.(tx, id)) ?? [])
      run.changed.push(
        changeRow({ kind: child.kind, recordId: child.id, version: child.version, fields: [] }, audience, before)
      )
  // Its own line first, then those of what it sets off.
  const line: { write: (log: ServerLogger) => void } = { write: () => undefined }
  run.committed.push((log) => line.write(log))
  await serverKind.effects(run, { type: op.type, id, before: held, outcome, version, request, reverts }, serverKind)
  const replaced =
    held && entity !== undefined && op.seen !== undefined
      ? (await replacedSince(tx, caller, entity, op.seen, kind.fields, changes)).filter(
          ({ field }) => !clean.has(field)
        )
      : []
  const type = outcome.activity ?? activity
  if (type !== undefined && entity !== undefined)
    await recordActivity(tx, caller, now, {
      type,
      entityId: entity,
      domainId: await serverKind.domainOf(tx, state),
      version,
      ...(undoesVersion !== undefined && { undoesVersion }),
      ...(replaced.length > 0 && { replaced }),
      changes
    })
  const record = await serverKind.shown(tx, id)
  line.write = (log) => {
    const { name, fields } = serverKind.logged(record)
    log.info(code, `${name} changed`, { ...callerFields(caller), ...fields, fields: Object.keys(changes).join(",") })
  }
  return { id, answer: { record, changed: true, changes, replaced } }
}

/**
 * The only way a synced record changes. In one transaction: claims the
 * operation's id, so asking twice changes things once; finds the record,
 * locked, as its caller sees it; refuses a stale `ifMatch`; applies the
 * kind's rules; saves the record with its version one up; runs what the
 * change sets off; and logs it in the record's activity, with whatever of
 * someone else's it replaced.
 */
export const applyOp = async <State extends object, Shown, Id extends string>(
  core: Core,
  caller: Caller,
  serverKind: ServerKind<State, Shown, Id>,
  op: OpRequest,
  now: Instant
): Promise<OpAnswer<Shown>> => {
  const key = keyOf(op.id)
  const asked = key === undefined ? undefined : { key, kind: serverKind.kind.name, type: op.type }
  return inTransaction(core, caller, now, async (run) => {
    run.opId = op.id
    run.madeAt = madeAtFor(caller, op.madeAt, now)
    const kept = asked && (await claimed(run.tx, caller, asked, now))
    if (kept) return kept as OpAnswer<Shown>
    const applied = await applyWithin(run, serverKind, op)
    if (asked) await keep(run.tx, caller, asked, applied)
    return applied.answer
  })
}

/** Runs changes to several records in one transaction, writing their log lines once it's committed. */
export const inTransaction = async <Result>(
  { db, log }: Core,
  caller: Caller,
  now: Instant,
  work: (run: OpRun) => Promise<Result>
): Promise<Result> => {
  let committed: ((log: ServerLogger) => void)[] = []
  const result = await transaction(db, async (tx) => {
    // Begun again if it's tried again: what a try that failed meant to log, it didn't do.
    committed = []
    const run: OpRun = { tx, caller, now, committed, changed: [] }
    const done = await work(run)
    await writeChanges(tx, run.changed, { caller, now, opId: run.opId })
    return done
  })
  for (const write of committed) write(log)
  return result
}
