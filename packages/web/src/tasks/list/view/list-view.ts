import { TaskStatus } from "@taxa/shared/tasks/task"
import { When } from "@taxa/shared/tasks/when"

/** How a list's tasks are narrowed by their due date. */
export enum DueFilter {
  OVERDUE = "OVERDUE",
  THIS_WEEK = "THIS_WEEK",
  ANY = "ANY"
}

/** What a list's tasks are ordered by. */
export enum SortKey {
  /** In progress first, then most urgent, then soonest due, then oldest: the order lists come in. */
  DEFAULT = "DEFAULT",
  DUE = "DUE",
  TITLE = "TITLE",
  /** Ref, so the order they were added in. */
  REF = "REF",
  UPDATED = "UPDATED"
}

/** What a list's tasks are gathered under. */
export enum GroupKey {
  NONE = "NONE",
  /** Under when they're due: how Deadlines groups them. */
  DUE = "DUE",
  STATUS = "STATUS",
  WHEN = "WHEN",
  TAG = "TAG"
}

/** Narrows a list: a task must pass every part, and one of each part's choices where it has several. */
export interface ListFilter {
  /** Done and cancelled among them bring in the finished tasks. */
  statuses: readonly TaskStatus[]
  whens: readonly When[]
  tags: readonly string[]
  /** Tasks without any tag. */
  untagged: boolean
  due: DueFilter | undefined
  hasChecklist: boolean
  repeating: boolean
}

export interface ListView {
  filter: ListFilter
  sort: SortKey
  group: GroupKey
}

export const NO_FILTER: ListFilter = {
  statuses: [],
  whens: [],
  tags: [],
  untagged: false,
  due: undefined,
  hasChecklist: false,
  repeating: false
}

/** How a list is grouped unless asked otherwise: Deadlines by due date, the rest not at all. */
const defaultGroup = (isDeadlines: boolean): GroupKey => (isDeadlines ? GroupKey.DUE : GroupKey.NONE)

const STATUS_TOKENS: Record<TaskStatus, string> = {
  [TaskStatus.OPEN]: "open",
  [TaskStatus.IN_PROGRESS]: "in-progress",
  [TaskStatus.WAITING]: "waiting",
  [TaskStatus.DONE]: "done",
  [TaskStatus.CANCELLED]: "cancelled"
}

const WHEN_TOKENS: Record<When, string> = {
  [When.TODAY]: "today",
  [When.ON_A_DAY]: "on-a-day",
  [When.SOON]: "soon",
  [When.ANY_TIME]: "any-time",
  [When.SOMEDAY]: "someday"
}

const DUE_TOKENS: Record<DueFilter, string> = {
  [DueFilter.OVERDUE]: "overdue",
  [DueFilter.THIS_WEEK]: "week",
  [DueFilter.ANY]: "any"
}

const SORT_TOKENS: Record<SortKey, string> = {
  [SortKey.DEFAULT]: "default",
  [SortKey.DUE]: "due",
  [SortKey.TITLE]: "title",
  [SortKey.REF]: "ref",
  [SortKey.UPDATED]: "updated"
}

const GROUP_TOKENS: Record<GroupKey, string> = {
  [GroupKey.NONE]: "none",
  [GroupKey.DUE]: "due",
  [GroupKey.STATUS]: "status",
  [GroupKey.WHEN]: "when",
  [GroupKey.TAG]: "tag"
}

/** The key whose token is this, if any. */
const keyOf = <Key extends string>(tokens: Record<Key, string>, token: string | undefined): Key | undefined =>
  (Object.keys(tokens) as Key[]).find((key) => tokens[key] === token)

const keysOf = <Key extends string>(tokens: Record<Key, string>, text: string | undefined): Key[] =>
  (text ?? "")
    .split(",")
    .map((token) => keyOf(tokens, token))
    .filter((key): key is Key => key !== undefined)

/** Separates tags in an address, which a tag can't contain. */
const TAG_SEPARATOR = ","

/** A list's filter, sort and group as the address says, with what it leaves out as the list has it. */
export const parseListView = (search: string, isDeadlines: boolean): ListView => {
  const params = new URLSearchParams(search)
  return {
    filter: {
      statuses: keysOf(STATUS_TOKENS, params.get("status") ?? undefined),
      whens: keysOf(WHEN_TOKENS, params.get("when") ?? undefined),
      tags: (params.get("tag") ?? "").split(TAG_SEPARATOR).filter((tag) => tag !== ""),
      untagged: params.get("untagged") === "1",
      due: keyOf(DUE_TOKENS, params.get("due") ?? undefined),
      hasChecklist: params.get("checklist") === "1",
      repeating: params.get("repeating") === "1"
    },
    sort: keyOf(SORT_TOKENS, params.get("sort") ?? undefined) ?? SortKey.DEFAULT,
    group: keyOf(GROUP_TOKENS, params.get("group") ?? undefined) ?? defaultGroup(isDeadlines)
  }
}

/** The address's search for a view, leaving out whatever is as a list has it. */
export const listViewSearch = (view: ListView, isDeadlines: boolean): string => {
  const params = new URLSearchParams()
  const { filter } = view
  const tokens = <Key extends string>(table: Record<Key, string>, keys: readonly Key[]): string =>
    keys.map((key) => table[key]).join(",")
  if (filter.statuses.length > 0) params.set("status", tokens(STATUS_TOKENS, filter.statuses))
  if (filter.whens.length > 0) params.set("when", tokens(WHEN_TOKENS, filter.whens))
  if (filter.tags.length > 0) params.set("tag", filter.tags.join(TAG_SEPARATOR))
  if (filter.untagged) params.set("untagged", "1")
  if (filter.due) params.set("due", DUE_TOKENS[filter.due])
  if (filter.hasChecklist) params.set("checklist", "1")
  if (filter.repeating) params.set("repeating", "1")
  if (view.sort !== SortKey.DEFAULT) params.set("sort", SORT_TOKENS[view.sort])
  if (view.group !== defaultGroup(isDeadlines)) params.set("group", GROUP_TOKENS[view.group])
  return params.toString()
}

/** Whether a filter narrows anything. */
export const isFiltering = (filter: ListFilter): boolean =>
  filter.statuses.length > 0 ||
  filter.whens.length > 0 ||
  filter.tags.length > 0 ||
  filter.untagged ||
  filter.due !== undefined ||
  filter.hasChecklist ||
  filter.repeating
