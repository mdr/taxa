import type { FieldChange } from "../activity/activity.ts"
import type { FieldRule } from "./kind.ts"

type Fields<State> = Record<keyof State & string, FieldRule>

/** A value with the keys of every object in it in order: the log's jsonb hands them back in its own. */
const inOrder = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(inOrder)
  if (typeof value !== "object" || !value) return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, each]) => [key, inOrder(each)])
  )
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(inOrder(a)) === JSON.stringify(inOrder(b))

/** A field's value as the activity log keeps it: instants as ISO strings, which people and agents can read. */
const loggedValue = (rule: FieldRule | undefined, value: unknown): unknown =>
  rule?.instant && typeof value === "number" ? new Date(value).toISOString() : value

/** A logged value as the field holds it again. */
export const unloggedValue = (rule: FieldRule | undefined, value: unknown): unknown =>
  rule?.instant && typeof value === "string" ? Date.parse(value) : value

/** The fields that differ between two states, each with what it was and what it is. */
export const changesBetween = <State extends object>(
  fields: Fields<State>,
  before: State,
  after: State
): Record<string, FieldChange> => {
  const changes: Record<string, FieldChange> = {}
  for (const key of Object.keys(after) as (keyof State & string)[]) {
    if (same(before[key], after[key])) continue
    changes[key] = {
      ...(before[key] !== undefined && { from: loggedValue(fields[key], before[key]) }),
      ...(after[key] !== undefined && { to: loggedValue(fields[key], after[key]) })
    }
  }
  return changes
}

/** Every field a new record starts with, for the activity log: empty ones left out. */
export const changesFromNothing = <State extends object>(
  fields: Fields<State>,
  state: State
): Record<string, FieldChange> =>
  Object.fromEntries(
    Object.entries(state)
      .filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0))
      .map(([key, value]) => [key, { to: loggedValue(fields[key as keyof State & string], value) }])
  )

/** Whether a field still holds what a logged change left it at. */
export const holds = (rule: FieldRule | undefined, value: unknown, logged: unknown): boolean =>
  same(loggedValue(rule, value), logged)
