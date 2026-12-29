import { formatDay } from "@taxa/shared/dates/date-format"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { WeekOutcome, type WeekTally } from "@taxa/shared/tasks/history/weeks"
import styles from "./WeekList.module.css"
import { weekListTestIds } from "./WeekListTestIds.ts"

/** The most weeks listed: a quarter's worth. */
const MOST_WEEKS = 13

const OUTCOME_TEXT: Record<WeekOutcome, string> = {
  [WeekOutcome.MET]: "Met",
  [WeekOutcome.MISSED]: "Missed",
  [WeekOutcome.PART]: "Began part way through: not counted",
  [WeekOutcome.GOING]: "This week"
}

/** Some times a week, its latest weeks: how many times each was done, of how many it asked for then. */
export const WeekList = ({ weeks, today }: { weeks: readonly WeekTally[]; today: IsoDate }) => (
  <ol className={styles.weeks}>
    {weeks.slice(0, MOST_WEEKS).map(({ starts, done, target, outcome }) => (
      <li key={starts} className={styles.week} data-testid={weekListTestIds.week} data-outcome={outcome}>
        <span>Week of {formatDay(starts, today)}</span>
        <span className={styles.count}>
          {done} of {target}
        </span>
        <span className={styles.outcome}>{OUTCOME_TEXT[outcome]}</span>
      </li>
    ))}
  </ol>
)
