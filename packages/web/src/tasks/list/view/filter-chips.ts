import type { TaskStatus } from "@taxa/shared/tasks/task"
import type { When } from "@taxa/shared/tasks/when"
import { sameTag } from "@taxa/shared/tasks/tags"
import type { ListFilter } from "./list-view.ts"
import {
  CHECKLIST_FILTER_TEXT,
  DUE_FILTER_TEXT,
  REPEATING_FILTER_TEXT,
  STATUS_FILTER_TEXT,
  UNTAGGED_FILTER_TEXT,
  WHEN_FILTER_TEXT
} from "./list-view-text.ts"

/** One thing a filter does, which can be taken off alone. */
export interface FilterChip {
  label: string
  /** The filter without it. */
  without: ListFilter
}

const without = <Item>(items: readonly Item[], leave: (item: Item) => boolean): Item[] =>
  items.filter((item) => !leave(item))

/** The filter's parts, one chip each, in the order its menu has them. */
export const filterChips = (filter: ListFilter): FilterChip[] => [
  ...filter.statuses.map((status: TaskStatus) => ({
    label: STATUS_FILTER_TEXT[status],
    without: { ...filter, statuses: without(filter.statuses, (each) => each === status) }
  })),
  ...filter.whens.map((when: When) => ({
    label: WHEN_FILTER_TEXT[when],
    without: { ...filter, whens: without(filter.whens, (each) => each === when) }
  })),
  ...(filter.due ? [{ label: DUE_FILTER_TEXT[filter.due], without: { ...filter, due: undefined } }] : []),
  ...filter.tags.map((tag) => ({
    label: `#${tag}`,
    without: { ...filter, tags: without(filter.tags, (each) => sameTag(each, tag)) }
  })),
  ...(filter.untagged ? [{ label: UNTAGGED_FILTER_TEXT, without: { ...filter, untagged: false } }] : []),
  ...(filter.hasChecklist ? [{ label: CHECKLIST_FILTER_TEXT, without: { ...filter, hasChecklist: false } }] : []),
  ...(filter.repeating ? [{ label: REPEATING_FILTER_TEXT, without: { ...filter, repeating: false } }] : [])
]

/** The tag chosen or not: the tags with it added or taken off, whatever its case. */
export const withTagToggled = (tags: readonly string[], tag: string): string[] =>
  tags.some((each) => sameTag(each, tag)) ? tags.filter((each) => !sameTag(each, tag)) : [...tags, tag]

/** A choice in a list of them, added or taken off. */
export const toggled = <Item>(items: readonly Item[], item: Item): Item[] =>
  items.includes(item) ? items.filter((each) => each !== item) : [...items, item]
