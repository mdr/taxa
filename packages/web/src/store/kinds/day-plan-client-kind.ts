import type { DayPlan } from "@taxa/shared/days/day-plan"
import type { DayPlanState } from "@taxa/shared/days/kind/day-plan-fields"
import { DAY_PLAN_KIND } from "@taxa/shared/days/kind/day-plan-kind"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { spacedPositions } from "@taxa/shared/kinds/positions"
import type { ClientKind, LocalContext } from "./client-kind.ts"

/** The date in a plan's id, `person/date`. */
const dateOf = (id: string): IsoDate => id.split("/")[1] ?? ""

const planned = (taskIds: readonly string[]): DayPlanState["tasks"] => {
  const positions = spacedPositions(taskIds.length)
  return taskIds.map((id, index) => ({ id: id as DayPlanState["tasks"][number]["id"], position: positions[index]! }))
}

const nameOf = (id: string): string => `the plan for ${dateOf(id)}`

/** Day plans on the device, each its person's, kept as `person/date`: see `ClientKind`. */
export const DAY_PLAN_CLIENT_KIND: ClientKind<DayPlanState, DayPlan> = {
  kind: DAY_PLAN_KIND,
  idOf: ({ date }, { me }: LocalContext) => `${me.actor.user.id}/${date}`,
  // The server finds a plan by its date, for whoever asks.
  sentRecord: dateOf,
  held: (plan, { me }) => ({
    state: { userId: me.actor.user.id, tasks: planned(plan.taskIds) },
    version: plan.version,
    deletedAt: undefined,
    uncreated: false,
    name: `the plan for ${plan.date}`
  }),
  absent: (id, { me }) => ({
    state: { userId: me.actor.user.id, tasks: [] },
    version: 0,
    deletedAt: undefined,
    uncreated: false,
    name: nameOf(id)
  }),
  shown: (id, _before, { state, version }) => ({
    date: dateOf(id),
    taskIds: state.tasks.map(({ id: taskId }) => taskId),
    version
  }),
  said: (_type, request) => request,
  resolve: (_type, request) => request
}
