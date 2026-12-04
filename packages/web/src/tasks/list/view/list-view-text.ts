import { TaskStatus } from "@taxa/shared/tasks/task"
import { When } from "@taxa/shared/tasks/when"
import { DueFilter, GroupKey, SortKey } from "./list-view.ts"

/** What the statuses are called in the filter. */
export const STATUS_FILTER_TEXT: Record<TaskStatus, string> = {
  [TaskStatus.OPEN]: "Open",
  [TaskStatus.IN_PROGRESS]: "In progress",
  [TaskStatus.WAITING]: "Waiting",
  [TaskStatus.DONE]: "Done",
  [TaskStatus.CANCELLED]: "Cancelled"
}

export const WHEN_FILTER_TEXT: Record<When, string> = {
  [When.TODAY]: "Today",
  [When.ON_A_DAY]: "On a day",
  [When.SOON]: "Soon",
  [When.ANY_TIME]: "Any time",
  [When.SOMEDAY]: "Someday"
}

export const DUE_FILTER_TEXT: Record<DueFilter, string> = {
  [DueFilter.OVERDUE]: "Overdue",
  [DueFilter.THIS_WEEK]: "Due this week",
  [DueFilter.ANY]: "Has a deadline"
}

export const SORT_TEXT: Record<SortKey, string> = {
  [SortKey.DEFAULT]: "Taxa's order",
  [SortKey.DUE]: "Due date",
  [SortKey.TITLE]: "Title",
  [SortKey.REF]: "Ref",
  [SortKey.UPDATED]: "Recently changed"
}

export const GROUP_TEXT: Record<GroupKey, string> = {
  [GroupKey.NONE]: "None",
  [GroupKey.DUE]: "Due date",
  [GroupKey.STATUS]: "Status",
  [GroupKey.WHEN]: "When",
  [GroupKey.TAG]: "Tag"
}

export const CHECKLIST_FILTER_TEXT = "Has a checklist"
export const REPEATING_FILTER_TEXT = "Repeating"
export const UNTAGGED_FILTER_TEXT = "No tag"
