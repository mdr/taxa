import { sameTag } from "@taxa/shared/tasks/tags"
import { withTagToggled } from "./filter-chips.ts"
import type { TagCount } from "./list-filter.ts"
import type { ListFilter } from "./list-view.ts"
import { UNTAGGED_FILTER_TEXT } from "./list-view-text.ts"
import { listControlsTestIds } from "./ListControlsTestIds.ts"
import styles from "./ListControls.module.css"

/** A domain's tags with how many tasks have each, to narrow the list to them in one click. */
export const TagBar = ({
  filter,
  onChange,
  tags,
  untagged
}: {
  filter: ListFilter
  onChange: (filter: ListFilter) => void
  tags: readonly TagCount[]
  untagged: number
}) => {
  if (tags.length === 0) return undefined
  return (
    <div className={styles.tagBar} role="group" aria-label="Filter by tag" data-testid={listControlsTestIds.tagBar}>
      <span className={styles.tagBarLabel} aria-hidden>
        Tags
      </span>
      {tags.map(({ name, count }) => (
        <button
          key={name}
          type="button"
          className={styles.tagButton}
          aria-pressed={filter.tags.some((tag) => sameTag(tag, name))}
          onClick={() => onChange({ ...filter, tags: withTagToggled(filter.tags, name) })}
          data-testid={listControlsTestIds.tag}
          data-value={name}
          data-track="ListControls.tag"
        >
          {name} <span className={styles.count}>{count}</span>
        </button>
      ))}
      {untagged > 0 && (
        <button
          type="button"
          className={styles.tagButton}
          aria-pressed={filter.untagged}
          onClick={() => onChange({ ...filter, untagged: !filter.untagged })}
          data-testid={listControlsTestIds.tag}
          data-value={UNTAGGED_FILTER_TEXT}
          data-track="ListControls.tag"
        >
          {UNTAGGED_FILTER_TEXT} <span className={styles.count}>{untagged}</span>
        </button>
      )}
    </div>
  )
}
