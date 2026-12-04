import { X } from "lucide-react"
import { filterChips } from "./filter-chips.ts"
import { NO_FILTER, type ListFilter } from "./list-view.ts"
import { listControlsTestIds } from "./ListControlsTestIds.ts"
import styles from "./ListControls.module.css"

/** What the list is filtered by, each taken off on its own, or all together. */
export const FilterChips = ({ filter, onChange }: { filter: ListFilter; onChange: (filter: ListFilter) => void }) => {
  const chips = filterChips(filter)
  if (chips.length === 0) return undefined
  return (
    <div className={styles.chips} role="group" aria-label="Active filters" data-testid={listControlsTestIds.chips}>
      {chips.map(({ label, without }) => (
        <span key={label} className={styles.chip} data-testid={listControlsTestIds.chip} data-value={label}>
          {label}
          <button
            type="button"
            className={styles.chipRemove}
            aria-label={`Remove filter: ${label}`}
            onClick={() => onChange(without)}
            data-testid={listControlsTestIds.chipRemove}
            data-track="ListControls.chipRemove"
          >
            <X size={12} aria-hidden />
          </button>
        </span>
      ))}
      <button
        type="button"
        className={styles.clearAll}
        onClick={() => onChange(NO_FILTER)}
        data-testid={listControlsTestIds.clearAll}
        data-track="ListControls.clearAll"
      >
        Clear all
      </button>
    </div>
  )
}
