import { ArrowDownUp } from "lucide-react"
import { Popover, PopoverLook } from "../../../ui/Popover.tsx"
import { GroupKey, SortKey, type ListView } from "./list-view.ts"
import { GROUP_TEXT, SORT_TEXT } from "./list-view-text.ts"
import { listControlsTestIds } from "./ListControlsTestIds.ts"
import styles from "./ListControls.module.css"

const GROUPS: readonly GroupKey[] = [GroupKey.NONE, GroupKey.STATUS, GroupKey.WHEN, GroupKey.TAG]
const SORTS: readonly SortKey[] = [SortKey.DEFAULT, SortKey.DUE, SortKey.TITLE, SortKey.REF, SortKey.UPDATED]

/** A choice of one, as a radio button in a pill. */
const Radio = ({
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
      type="radio"
      name={group}
      checked={checked}
      onChange={onChange}
      data-testid={listControlsTestIds.viewOption}
      data-group={group}
      data-value={label}
      data-track={`ListControls.view.${group}`}
    />
    {value}
  </label>
)

/** The View button, and the menu of how to arrange the list. */
export const ViewMenu = ({
  view,
  onChange,
  deadlines
}: {
  view: ListView
  onChange: (view: ListView) => void
  /** Deadlines can group by when they're due, as it does by default. */
  deadlines: boolean
}) => (
  <Popover
    label="View"
    look={PopoverLook.CHIP}
    triggerClassName={styles.button}
    testId={listControlsTestIds.view}
    track="ListControls.view"
    trigger={
      <>
        <ArrowDownUp size={15} aria-hidden />
        View
      </>
    }
  >
    {() => (
      <div className={styles.menu}>
        <fieldset className={styles.section}>
          <legend className={styles.legend}>Group by</legend>
          <div className={styles.choices}>
            {(deadlines ? [GroupKey.DUE, ...GROUPS] : GROUPS).map((group) => (
              <Radio
                key={group}
                group="group"
                value={GROUP_TEXT[group]}
                label={GROUP_TEXT[group]}
                checked={view.group === group}
                onChange={() => onChange({ ...view, group })}
              />
            ))}
          </div>
        </fieldset>
        <fieldset className={styles.section}>
          <legend className={styles.legend}>Sort by</legend>
          <div className={styles.choices}>
            {SORTS.map((sort) => (
              <Radio
                key={sort}
                group="sort"
                value={SORT_TEXT[sort]}
                label={SORT_TEXT[sort]}
                checked={view.sort === sort}
                onChange={() => onChange({ ...view, sort })}
              />
            ))}
          </div>
        </fieldset>
      </div>
    )}
  </Popover>
)
