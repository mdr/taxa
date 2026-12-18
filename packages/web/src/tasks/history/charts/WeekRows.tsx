import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { DayMark, type MarkedWeek } from "../history-layout.ts"
import { markLabel, shortDate } from "../history-text.ts"
import { HistoryMark, MarkSize } from "./HistoryMark.tsx"
import styles from "./WeekRows.module.css"
import { weekRowsTestIds } from "./WeekRowsTestIds.ts"

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"]

/** Days with nothing to say, which a screen reader passes over. */
const SILENT = new Set([DayMark.BEFORE, DayMark.TO_COME])

/** A few weeks, a row each, Monday first, so a pattern shows: Sundays slipping. */
export const WeekRows = ({ weeks, today }: { weeks: MarkedWeek[]; today: IsoDate }) => (
  <div className={styles.grid} data-testid={weekRowsTestIds.grid}>
    <div className={styles.row} aria-hidden>
      <span />
      {WEEKDAY_LETTERS.map((letter, i) => (
        <span key={i} className={styles.letter}>
          {letter}
        </span>
      ))}
    </div>
    <ol className={styles.weeks}>
      {weeks.map(({ monday, days }) => (
        <li key={monday} className={styles.row}>
          <span className={styles.label}>{shortDate(monday)}</span>
          {days.map(({ date, mark }) =>
            SILENT.has(mark) ? (
              <span key={date} className={styles.day} aria-hidden>
                <HistoryMark mark={mark} size={MarkSize.MEDIUM} />
              </span>
            ) : (
              <span
                key={date}
                className={styles.day}
                role="img"
                aria-label={markLabel(date, mark, today)}
                title={markLabel(date, mark, today)}
              >
                <HistoryMark mark={mark} size={MarkSize.MEDIUM} />
              </span>
            )
          )}
        </li>
      ))}
    </ol>
  </div>
)
