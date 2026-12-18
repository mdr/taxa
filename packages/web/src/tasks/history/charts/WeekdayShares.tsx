import { percentDone, shareDone, tallyByWeekday, type HistoryEntry } from "@taxa/shared/tasks/history/history"
import styles from "./WeekdayShares.module.css"
import { weekdaySharesTestIds } from "./WeekdaySharesTestIds.ts"

const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

/** The share done on each day of the week, so the days that slip show. */
export const WeekdayShares = ({ entries }: { entries: readonly HistoryEntry[] }) => (
  <ol className={styles.shares} data-testid={weekdaySharesTestIds.shares}>
    {tallyByWeekday(entries).map((tally, i) => (
      <li key={i} className={styles.share}>
        <span className={styles.day}>{WEEKDAY_NAMES[i]}</span>
        <span className={styles.track} aria-hidden>
          <span className={styles.bar} style={{ width: `${(shareDone(tally) ?? 0) * 100}%` }} />
        </span>
        <span className={styles.percent}>{percentDone(tally)}</span>
      </li>
    ))}
  </ol>
)
