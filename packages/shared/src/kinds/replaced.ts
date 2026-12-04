import type { FieldChange } from "../activity/activity.ts"
import type { Version } from "../units.ts"
import { MergeRule, type FieldRule } from "./kind.ts"
import type { Replaced } from "./operation.ts"

/** A change someone else made after the asker last looked. */
export interface LaterChange {
  version: Version
  changes: Record<string, FieldChange>
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const keyOf = (value: unknown): string => JSON.stringify(value)

/** What a change to a set added, and what it took out. */
const elementsChanged = ({ from, to }: FieldChange): { added: Set<string>; removed: Set<string> } => {
  const before = new Set(listOf(from).map(keyOf))
  const after = new Set(listOf(to).map(keyOf))
  return {
    added: new Set([...after].filter((element) => !before.has(element))),
    removed: new Set([...before].filter((element) => !after.has(element)))
  }
}

const meet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => [...a].some((each) => b.has(each))

const itemsById = (value: unknown): Map<string, Record<string, unknown>> =>
  new Map(
    listOf(value).flatMap((item): [string, Record<string, unknown>][] => {
      const entry = item as Record<string, unknown> | undefined
      return typeof entry?.["id"] === "string" ? [[entry["id"], entry]] : []
    })
  )

/** The parts of a list's items that a change changed, as `item/part`: items added or removed aren't parts. */
const partsChanged = ({ from, to }: FieldChange): Set<string> => {
  const before = itemsById(from)
  const parts = new Set<string>()
  for (const [id, item] of itemsById(to)) {
    const was = before.get(id)
    if (!was) continue
    for (const part of new Set([...Object.keys(was), ...Object.keys(item)]))
      if (keyOf(was[part]) !== keyOf(item[part])) parts.add(`${id}/${part}`)
  }
  return parts
}

const isAppend = ({ from, to }: FieldChange): boolean =>
  typeof to === "string" && (from === undefined || (typeof from === "string" && to.startsWith(from)))

/** Whether our change to a field replaced theirs, by the field's rule. */
const replaces = (rule: MergeRule, ours: FieldChange, theirs: FieldChange): boolean => {
  switch (rule) {
    case MergeRule.VALUE:
      return true
    case MergeRule.TEXT:
      return !isAppend(ours)
    case MergeRule.SET: {
      const mine = elementsChanged(ours)
      const their = elementsChanged(theirs)
      return meet(mine.added, their.removed) || meet(mine.removed, their.added)
    }
    case MergeRule.LIST:
      return meet(partsChanged(ours), partsChanged(theirs))
  }
}

/** Their change to the field, or to another in its group. */
const theirChange = (
  fields: Record<string, FieldRule>,
  key: string,
  theirs: Record<string, FieldChange>
): FieldChange | undefined => {
  const group = fields[key]?.group
  if (theirs[key] || group === undefined) return theirs[key]
  return Object.entries(theirs).find(([other]) => fields[other]?.group === group)?.[1]
}

/** The fields of ours that replaced something in one later change of theirs. */
const fieldsReplaced = (
  fields: Record<string, FieldRule>,
  ours: Record<string, FieldChange>,
  theirs: Record<string, FieldChange>
): string[] => {
  // A deletion replaces every change it didn't see.
  if (ours["deletedAt"]?.to !== undefined) return Object.keys(theirs).filter((key) => key in fields)
  return Object.entries(ours).flatMap(([key, change]) => {
    const rule = fields[key]
    const their = theirChange(fields, key, theirs)
    return rule && their && replaces(rule.rule, change, their) ? [key] : []
  })
}

/**
 * The fields where a change replaced what someone else had set since the
 * asker last looked, each with the latest such change. Fields that only
 * change together count once, under their group's name.
 */
export const replacedBy = (
  fields: Record<string, FieldRule>,
  ours: Record<string, FieldChange>,
  later: readonly LaterChange[]
): Replaced[] => {
  const replaced = new Map<string, Version>()
  for (const { version, changes } of later)
    for (const key of fieldsReplaced(fields, ours, changes)) {
      const name = fields[key]?.group ?? key
      replaced.set(name, Math.max(replaced.get(name) ?? 0, version))
    }
  return [...replaced].map(([field, version]) => ({ field, version }))
}
