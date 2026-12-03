import type { ReactNode } from "react"
import styles from "./PropertyForm.module.css"
import { propertyFormTestIds } from "./PropertyFormTestIds.ts"

interface PropertyFormProps {
  /** What it changes, for analytics: `WhenProperty`. */
  track: string
  /** Why it can't be saved as it is, if there's something to say. */
  problem?: string | undefined
  /** Saves it, or nothing while it can't be. */
  save: (() => void) | undefined
  /** Empties it, for a property that can be. */
  clear?: (() => void) | undefined
  children: ReactNode
}

/** A property of an event that takes filling in, in its popover: its fields, then Save. */
export const PropertyForm = ({ track, problem, save, clear, children }: PropertyFormProps) => (
  <form
    className={styles.form}
    onSubmit={(event) => {
      event.preventDefault()
      save?.()
    }}
  >
    {children}
    {problem !== undefined && (
      <p className={styles.problem} role="alert" data-testid={propertyFormTestIds.problem}>
        {problem}
      </p>
    )}
    <div className={styles.actions}>
      {clear && (
        <button
          type="button"
          className={styles.clear}
          onClick={clear}
          data-testid={propertyFormTestIds.clear}
          data-track={`${track}.clear`}
        >
          Clear
        </button>
      )}
      <button
        type="submit"
        className={styles.save}
        disabled={save === undefined}
        data-testid={propertyFormTestIds.save}
        data-track={`${track}.save`}
      >
        Save
      </button>
    </div>
  </form>
)
