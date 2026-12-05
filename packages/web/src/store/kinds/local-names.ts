import { ProblemType } from "@taxa/shared/api/problem"
import type { Domain } from "@taxa/shared/domains/domain"
import type { Actor } from "@taxa/shared/identity/actor"
import type { ActorIds } from "@taxa/shared/identity/actor-ids"
import type { DomainId, TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { Refusal } from "@taxa/shared/kinds/operation"
import { parseTaskLookup } from "@taxa/shared/tasks/task-ref"
import type { Instant } from "@taxa/shared/units"
import type { LocalContext } from "./client-kind.ts"

export const isoOf = (instant: Instant | undefined): string | undefined =>
  instant === undefined ? undefined : new Date(instant).toISOString()

export const instantOf = (iso: string | undefined): Instant | undefined =>
  iso === undefined ? undefined : Date.parse(iso)

/** A domain named by id or prefix, as the server finds one. */
export const domainNamed = ({ domains }: LocalContext, name: string): Domain => {
  const wanted = name.trim()
  const domain = domains.find(({ id, prefix }) => id === wanted.toLowerCase() || prefix === wanted.toUpperCase())
  if (!domain) throw new Refusal(ProblemType.NOT_FOUND, `You have no domain ${JSON.stringify(wanted)}.`)
  return domain
}

/** The domain something new goes in: the one named, or the only one there is. */
export const domainForNew = (context: LocalContext, name: string | undefined): DomainId => {
  if (name !== undefined) return domainNamed(context, name).id
  const [only, ...others] = context.domains
  if (!only) throw new Refusal(ProblemType.INVALID_REQUEST, "Add a domain first: everything goes in one.")
  if (others.length > 0)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `Say which domain it goes in: ${context.domains.map(({ prefix }) => prefix).join(", ")}.`
    )
  return only.id
}

/** A task named by ref, number or id, as the copy has it. */
export const taskNamedIn = ({ records }: LocalContext, name: string): TaskId => {
  const lookup = parseTaskLookup(name)
  const tasks = [...records[KindName.TASK].values()]
  const found =
    lookup?.type === "ID"
      ? records[KindName.TASK].get(lookup.id)
      : lookup && tasks.find(({ number }) => number === lookup.number)
  if (!found) throw new Refusal(ProblemType.NOT_FOUND, `There's no task ${name} that you can see.`)
  return found.id
}

/** Who someone is, by id, from how they're shown. */
export const actorIdsOf = (actor: Actor | undefined): ActorIds | undefined =>
  actor && { userId: actor.user.id, agentId: actor.agent?.id, agentContext: actor.agentContext }

const sameIds = (a: ActorIds, b: ActorIds | undefined): boolean =>
  b !== undefined && a.userId === b.userId && a.agentId === b.agentId

/** How someone's shown, by their ids: this device's person, or as they were shown before. */
export const actorFor = (
  ids: ActorIds | undefined,
  before: Actor | undefined,
  { me }: LocalContext
): Actor | undefined => {
  if (ids === undefined) return undefined
  if (sameIds(ids, actorIdsOf(me.actor))) return me.actor
  if (before && sameIds(ids, actorIdsOf(before))) return before
  return { user: { id: ids.userId, name: "Someone" } }
}
