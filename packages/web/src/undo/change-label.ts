import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import { ChecklistChangeType, type ChecklistRequest } from "@taxa/shared/tasks/checklist"
import { STATUS_TEXT } from "@taxa/shared/tasks/task-text"
import type { UpdateTaskRequest } from "@taxa/shared/tasks/task-requests"
import { TaskChangeType, type TaskChange } from "../tasks/changes/task-changes-service.ts"
import { shortDate } from "../tasks/history/history-text.ts"

const statusLabel = (status: TaskStatus, ref: string): string => {
  switch (status) {
    case TaskStatus.OPEN:
      return `Reopened ${ref}`
    case TaskStatus.IN_PROGRESS:
      return `Started ${ref}`
    case TaskStatus.WAITING:
    case TaskStatus.DONE:
      return `Marked ${ref} ${STATUS_TEXT[status]}`
    case TaskStatus.CANCELLED:
      return `Cancelled ${ref}`
  }
}

const checklistLabel = (request: ChecklistRequest, task: Task): string => {
  if (request.type === ChecklistChangeType.ADD)
    return request.texts.length === 1 ? `Added “${request.texts[0]}”` : `Added ${request.texts.length} items`
  const text = task.checklist.find(({ id }) => id === request.item)?.text
  const item = text === undefined ? `an item on ${task.ref}` : `“${text}”`
  switch (request.type) {
    case ChecklistChangeType.TICK:
      return `${request.done ? "Ticked" : "Unticked"} ${item}`
    case ChecklistChangeType.RENAME:
      return `Changed ${item}`
    case ChecklistChangeType.REMOVE:
      return `Removed an item from ${task.ref}`
    case ChecklistChangeType.MAKE_TASK:
      return `Made ${item} a task`
    case ChecklistChangeType.MOVE:
      return `Moved ${item}`
  }
}

const updateLabel = ({ set = {}, addTags = [], removeTags = [] }: UpdateTaskRequest, task: Task): string => {
  if (set.title !== undefined) return `Renamed ${task.ref}`
  if (set.inbox === false) return `Filed ${task.ref}`
  if (set.inbox === true) return `Put ${task.ref} back in the Inbox`
  if (set.domain !== undefined) return `Moved ${task.ref}`
  if (addTags.length > 0 || removeTags.length > 0) return `Changed the tags on ${task.ref}`
  return `Changed ${task.ref}`
}

/** What a change did, in a few words, for the notice that it's been undone: `Marked H-3 done`. */
export const changeLabel = (change: TaskChange, task: Task): string => {
  switch (change.type) {
    case TaskChangeType.STATUS:
      // Done, a repeating task is done this time, and stays open.
      return task.repeat && change.request.status === TaskStatus.DONE
        ? `Did ${task.ref}`
        : statusLabel(change.request.status, task.ref)
    case TaskChangeType.OCCURRENCE:
      return change.request.outcome === OccurrenceOutcome.DONE ? `Did ${task.ref}` : `Skipped ${task.ref}`
    case TaskChangeType.SET_OCCURRENCE:
      return `Marked ${task.ref} ${change.request.outcome === OccurrenceOutcome.DONE ? "done" : "skipped"} for ${shortDate(change.date)}`
    case TaskChangeType.DELETE:
      return `Deleted ${task.ref}`
    case TaskChangeType.RESTORE:
      return `Restored ${task.ref}`
    case TaskChangeType.CHECKLIST:
      return checklistLabel(change.request, task)
    case TaskChangeType.UPDATE:
      return updateLabel(change.request, task)
  }
}

/** For a task added: `Added H-3`. */
export const addedLabel = (task: Task): string => `Added ${task.ref}`

/** For a change undone from its task's history, whatever it was: `Changed H-3`. */
export const changedLabel = (task: Task): string => `Changed ${task.ref}`
