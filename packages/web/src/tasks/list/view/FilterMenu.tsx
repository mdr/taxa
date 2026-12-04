import { TaskStatus } from "@taxa/shared/tasks/task"
import type { When } from "@taxa/shared/tasks/when"
import { sameTag } from "@taxa/shared/tasks/tags"
import { SlidersHorizontal } from "lucide-react"
import type { ReactNode } from "react"
import { Popover, PopoverLook } from "../../../ui/Popover.tsx"
import { toggled, withTagToggled } from "./filter-chips.ts"
import type { TagCount } from "./list-filter.ts"
import { DueFilter, isFiltering, NO_FILTER, type ListFilter } from "./list-view.ts"
import {
  CHECKLIST_FILTER_TEXT,
  DUE_FILTER_TEXT,
  REPEATING_FILTER_TEXT,
  STATUS_FILTER_TEXT,
  UNTAGGED_FILTER_TEXT,
  WHEN_FILTER_TEXT
} from "./list-view-text.ts"
import { listControlsTestIds } from "./ListControlsTestIds.ts"
import styles from "./ListControls.module.css"

const STATUSES: readonly TaskStatus[] = [
  TaskStatus.OPEN,
  TaskStatus.IN_PROGRESS,
  TaskStatus.WAITING,
  TaskStatus.DONE,
  TaskStatus.CANCELLED
]

const DUES: readonly DueFilter[] = [DueFilter.OVERDUE, DueFilter.THIS_WEEK, DueFilter.ANY]

/** A choice, as a checkbox in a pill. */
const Choice = ({
  group,
  value,
  label,
  checked,
  onChange
}: {
  group: string
  value: string
  label: string
  checked: boolean
  onChange: () => void
}) => (
  <label className={styles.choice} data-checked={checked}>
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      data-testid={listControlsTestIds.filterOption}
      data-group={group}
      data-value={value}
      data-track={`ListControls.filter.${group}`}
    />
    {label}
  </label>
)

const Section = ({ name, children }: { name: string; children: ReactNode }) => (
  <fieldset className={styles.section}>
    <legend className={styles.legend}>{name}</legend>
    <div className={styles.choices}>{children}</div>
  </fieldset>
)

/** The Filter button, and the menu of what to narrow the list by. */
export const FilterMenu = ({
  filter,
  onChange,
  whens,
  tags,
  untagged
}: {
  filter: ListFilter
  onChange: (filter: ListFilter) => void
  /** The Whens the list can have tasks for: none, when it's made of one. */
  whens: readonly When[]
  tags: readonly TagCount[]
  untagged: number
}) => {
  const active = [
    filter.statuses.length,
    filter.whens.length,
    filter.tags.length + (filter.untagged ? 1 : 0),
    filter.due ? 1 : 0,
    filter.hasChecklist ? 1 : 0,
    filter.repeating ? 1 : 0
  ].reduce((sum, count) => sum + count, 0)
  return (
    <Popover
      label="Filter"
      look={PopoverLook.CHIP}
      triggerClassName={styles.button}
      testId={listControlsTestIds.filter}
      track="ListControls.filter"
      trigger={
        <>
          <SlidersHorizontal size={15} aria-hidden />
          Filter
          {active > 0 && <span className={styles.badge}>{active}</span>}
        </>
      }
    >
      {() => (
        <div className={styles.menu}>
          <Section name="Status">
            {STATUSES.map((status) => (
              <Choice
                key={status}
                group="status"
                value={STATUS_FILTER_TEXT[status]}
                label={STATUS_FILTER_TEXT[status]}
                checked={filter.statuses.includes(status)}
                onChange={() => onChange({ ...filter, statuses: toggled(filter.statuses, status) })}
              />
            ))}
          </Section>
          {whens.length > 0 && (
            <Section name="When">
              {whens.map((when) => (
                <Choice
                  key={when}
                  group="when"
                  value={WHEN_FILTER_TEXT[when]}
                  label={WHEN_FILTER_TEXT[when]}
                  checked={filter.whens.includes(when)}
                  onChange={() => onChange({ ...filter, whens: toggled(filter.whens, when) })}
                />
              ))}
            </Section>
          )}
          <Section name="Deadline">
            {DUES.map((due) => (
              <Choice
                key={due}
                group="due"
                value={DUE_FILTER_TEXT[due]}
                label={DUE_FILTER_TEXT[due]}
                checked={filter.due === due}
                onChange={() => onChange({ ...filter, due: filter.due === due ? undefined : due })}
              />
            ))}
          </Section>
          {(tags.length > 0 || untagged > 0) && (
            <Section name="Tags">
              {tags.map(({ name }) => (
                <Choice
                  key={name}
                  group="tag"
                  value={name}
                  label={name}
                  checked={filter.tags.some((tag) => sameTag(tag, name))}
                  onChange={() => onChange({ ...filter, tags: withTagToggled(filter.tags, name) })}
                />
              ))}
              {untagged > 0 && (
                <Choice
                  group="tag"
                  value={UNTAGGED_FILTER_TEXT}
                  label={UNTAGGED_FILTER_TEXT}
                  checked={filter.untagged}
                  onChange={() => onChange({ ...filter, untagged: !filter.untagged })}
                />
              )}
            </Section>
          )}
          <Section name="More">
            <Choice
              group="more"
              value={CHECKLIST_FILTER_TEXT}
              label={CHECKLIST_FILTER_TEXT}
              checked={filter.hasChecklist}
              onChange={() => onChange({ ...filter, hasChecklist: !filter.hasChecklist })}
            />
            <Choice
              group="more"
              value={REPEATING_FILTER_TEXT}
              label={REPEATING_FILTER_TEXT}
              checked={filter.repeating}
              onChange={() => onChange({ ...filter, repeating: !filter.repeating })}
            />
          </Section>
          {isFiltering(filter) && (
            <button
              type="button"
              className={styles.clear}
              onClick={() => onChange(NO_FILTER)}
              data-testid={listControlsTestIds.clearFilters}
              data-track="ListControls.clearFilters"
            >
              Clear filters
            </button>
          )}
        </div>
      )}
    </Popover>
  )
}
