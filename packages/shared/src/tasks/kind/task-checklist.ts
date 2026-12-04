import { ProblemType } from "../../api/problem.ts"
import { checklistItemId, type ChecklistItemId } from "../../ids.ts"
import { Refusal } from "../../kinds/operation.ts"
import {
  ChecklistChangeType,
  MAX_CHECKLIST_ITEMS,
  type ChecklistRequestSchema,
  type StoredChecklistItem
} from "../checklist.ts"
import type { z } from "zod"

type Checklist = readonly StoredChecklistItem[]

/** New items, none ticked. */
export const newItems = (texts: readonly string[], newId: () => string): StoredChecklistItem[] =>
  texts.map((text) => ({ id: checklistItemId(newId()), text, done: false }))

/** The item asked for, refused if it's not on the checklist. */
const itemIn = (checklist: Checklist, id: ChecklistItemId, name: string): StoredChecklistItem => {
  const item = checklist.find((each) => each.id === id)
  if (!item)
    throw new Refusal(ProblemType.NOT_FOUND, `That item isn't on ${name}'s checklist: it may have been removed.`)
  return item
}

const added = (
  checklist: Checklist,
  texts: readonly string[],
  after: ChecklistItemId | undefined,
  newId: () => string,
  name: string
): Checklist => {
  if (checklist.length + texts.length > MAX_CHECKLIST_ITEMS)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `A checklist holds at most ${MAX_CHECKLIST_ITEMS} items: ${name} has ${checklist.length}. Make some of them tasks of their own instead.`
    )
  const at = after === undefined ? checklist.length : checklist.indexOf(itemIn(checklist, after, name)) + 1
  return [...checklist.slice(0, at), ...newItems(texts, newId), ...checklist.slice(at)]
}

const withItem = (
  checklist: Checklist,
  id: ChecklistItemId,
  name: string,
  change: (item: StoredChecklistItem) => StoredChecklistItem
): Checklist => {
  const item = itemIn(checklist, id, name)
  return checklist.map((each) => (each === item ? change(each) : each))
}

/** A checklist with an item moved after another, or to the top. */
const moved = (
  checklist: Checklist,
  id: ChecklistItemId,
  after: ChecklistItemId | undefined,
  name: string
): Checklist => {
  const item = itemIn(checklist, id, name)
  if (after === id) return checklist
  const rest = checklist.filter((each) => each !== item)
  const at = after === undefined ? 0 : rest.indexOf(itemIn(rest, after, name)) + 1
  return [...rest.slice(0, at), item, ...rest.slice(at)]
}

type ChecklistChange = z.infer<typeof ChecklistRequestSchema>

/** Making an item a task of its own: the task's id is chosen before it's applied. */
type MadeTask = Extract<ChecklistChange, { type: ChecklistChangeType.MAKE_TASK }> & {
  taskId: NonNullable<Extract<ChecklistChange, { type: ChecklistChangeType.MAKE_TASK }>["taskId"]>
}

export type ResolvedChecklistChange = Exclude<ChecklistChange, { type: ChecklistChangeType.MAKE_TASK }> | MadeTask

/** The item linked to the task made of it; the item stays. */
const madeTask = (checklist: Checklist, { item: id, taskId }: MadeTask, name: string): Checklist => {
  const item = itemIn(checklist, id, name)
  if (item.taskId) throw new Refusal(ProblemType.INVALID_REQUEST, `“${item.text}” is a task of its own already.`)
  return checklist.map((each) => (each === item ? { ...each, taskId } : each))
}

/** A checklist with an item added, ticked, reworded, removed, moved or made a task, as asked. */
export const changedChecklist = (
  checklist: Checklist,
  request: ResolvedChecklistChange,
  name: string,
  newId: () => string
): Checklist => {
  switch (request.type) {
    case ChecklistChangeType.ADD:
      return added(checklist, request.texts, request.after, newId, name)
    case ChecklistChangeType.TICK:
      return withItem(checklist, request.item, name, (item) => {
        if (item.taskId)
          throw new Refusal(
            ProblemType.INVALID_REQUEST,
            `“${item.text}” is a task of its own now: it's ticked when that task is done.`
          )
        return { ...item, done: request.done }
      })
    case ChecklistChangeType.RENAME:
      return withItem(checklist, request.item, name, (item) => ({ ...item, text: request.text }))
    case ChecklistChangeType.REMOVE:
      itemIn(checklist, request.item, name)
      return checklist.filter(({ id }) => id !== request.item)
    case ChecklistChangeType.MOVE:
      return moved(checklist, request.item, request.after, name)
    case ChecklistChangeType.MAKE_TASK:
      return madeTask(checklist, request, name)
  }
}
