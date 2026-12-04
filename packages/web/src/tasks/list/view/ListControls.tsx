import { filterableWhens, ListType, type TaskList } from "../task-list.ts"
import type { TagCount } from "./list-filter.ts"
import type { ListView } from "./list-view.ts"
import { FilterChips } from "./FilterChips.tsx"
import { FilterMenu } from "./FilterMenu.tsx"
import { listControlsTestIds } from "./ListControlsTestIds.ts"
import { TagBar } from "./TagBar.tsx"
import { ViewMenu } from "./ViewMenu.tsx"
import styles from "./ListControls.module.css"

interface ControlsProps {
  list: TaskList
  view: ListView
  onChange: (view: ListView) => void
  /** The tags on the list's tasks, and how many have none. */
  tags: { tags: TagCount[]; untagged: number }
}

/** The Filter and View buttons, for the list's header. */
export const ListMenus = ({ list, view, onChange, tags }: ControlsProps) => (
  <>
    <FilterMenu
      filter={view.filter}
      onChange={(filter) => onChange({ ...view, filter })}
      whens={filterableWhens(list)}
      tags={tags.tags}
      untagged={tags.untagged}
    />
    <ViewMenu view={view} onChange={onChange} deadlines={list.type === ListType.DEADLINES} />
  </>
)

/** Under the header: a domain's tag bar, and chips for what the list is filtered by. */
export const ListBar = ({ list, view, onChange, tags }: ControlsProps) => (
  <>
    {list.type === ListType.DOMAIN && (
      <TagBar
        filter={view.filter}
        onChange={(filter) => onChange({ ...view, filter })}
        tags={tags.tags}
        untagged={tags.untagged}
      />
    )}
    <FilterChips filter={view.filter} onChange={(filter) => onChange({ ...view, filter })} />
  </>
)

/** What a list says when its filter leaves nothing. */
export const FilteredOut = ({ onClear }: { onClear: () => void }) => (
  <p className={styles.filteredOut} data-testid={listControlsTestIds.filteredOut}>
    Nothing here matches the filter.
    <button type="button" onClick={onClear} data-track="ListControls.clearFilters">
      Clear filters
    </button>
  </p>
)
