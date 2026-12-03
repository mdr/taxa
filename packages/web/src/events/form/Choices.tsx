import type { ReactNode } from "react"
import styles from "./Choices.module.css"

/** One of a few choices, as a row of pills. */
export const Choices = <T,>({
  label,
  choices,
  chosen,
  choose,
  testId
}: {
  label: string
  choices: { value: T; content: ReactNode }[]
  chosen: T
  choose: (value: T) => void
  testId: string
}) => (
  <div className={styles.choices} role="radiogroup" aria-label={label}>
    {choices.map(({ value, content }) => (
      <button
        key={String(value)}
        type="button"
        role="radio"
        aria-checked={chosen === value}
        className={styles.choice}
        onClick={() => choose(value)}
        data-testid={testId}
        data-track={testId}
      >
        {content}
      </button>
    ))}
  </div>
)
