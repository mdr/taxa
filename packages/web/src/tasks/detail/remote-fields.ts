import { useLayoutEffect, useRef } from "react"
import type { Task } from "@taxa/shared/tasks/task"
import { ownChanges } from "../changes/own-changes.ts"
import { tint } from "../../live/tint.ts"
import { taskPropertiesTestIds } from "./TaskPropertiesTestIds.ts"
import { titleFieldTestIds } from "./TitleFieldTestIds.ts"
import { waitingPanelTestIds } from "./WaitingPanelTestIds.ts"
import { notesEditorTestIds } from "../../notes/NotesEditorTestIds.ts"
import { checklistTestIds } from "../checklist/ChecklistTestIds.ts"
import { tagsPropertyTestIds } from "../../tags/TagsPropertyTestIds.ts"

/** Where the page shows each of a task's fields, by the ids its parts already carry. */
const SHOWN_AT: Partial<Record<keyof Task, readonly string[]>> = {
  title: [titleFieldTestIds.title],
  status: [taskPropertiesTestIds.status],
  cancelledReason: [taskPropertiesTestIds.cancelledReason],
  priority: [taskPropertiesTestIds.priority],
  domainId: [taskPropertiesTestIds.domain],
  inbox: [taskPropertiesTestIds.domain],
  tags: [tagsPropertyTestIds.tags],
  due: [taskPropertiesTestIds.due],
  scheduled: [taskPropertiesTestIds.scheduled, taskPropertiesTestIds.when],
  scheduledTime: [taskPropertiesTestIds.scheduled],
  start: [taskPropertiesTestIds.start],
  horizon: [taskPropertiesTestIds.when],
  repeat: [taskPropertiesTestIds.repeat],
  estimateMinutes: [taskPropertiesTestIds.estimate],
  notes: [notesEditorTestIds.editor],
  checklist: [checklistTestIds.checklist],
  waitingOn: [waitingPanelTestIds.on],
  followUp: [waitingPanelTestIds.followUp],
  inProgressBy: [taskPropertiesTestIds.inProgressBy]
}

/** The fields one version of a task has that another hasn't. */
const changedFields = (before: Task, after: Task): (keyof Task)[] =>
  (Object.keys(SHOWN_AT) as (keyof Task)[]).filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field])
  )

/** On a task's page, tints each field changed elsewhere for a moment, where it's shown. */
export const useRemoteFieldTints = (page: () => HTMLElement | undefined, task: Task | undefined): void => {
  const shown = useRef<Task | undefined>(undefined)
  useLayoutEffect(() => {
    const before = shown.current
    shown.current = task
    if (!task || !before || before.id !== task.id || task.version <= before.version) return
    if (ownChanges.made(task.id, task.version)) return
    const places = new Set(changedFields(before, task).flatMap((field) => SHOWN_AT[field] ?? []))
    for (const place of places)
      for (const element of page()?.querySelectorAll(`[data-testid="${place}"]`) ?? []) tint(element)
  }, [page, task])
}
