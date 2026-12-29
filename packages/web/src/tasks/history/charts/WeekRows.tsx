import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { Link } from "wouter"
import { DayMark, type MarkedWeek } from "../history-layout.ts"
import { markLabel, shortDate } from "../history-text.ts"
import { HistoryMark, MarkSize } from "./HistoryMark.tsx"
import styles from "./WeekRows.module.css"
import { weekRowsTestIds } from "./WeekRowsTestIds.ts"

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"]

/** Days with nothing to say, which a screen reader passes over. */
const SILENT = new Set([DayMark.BEFORE, DayMark.TO_COME])

/** Days with nothing to do: not due, so not worth opening. */
const CLOSED = new Set([DayMark.NOT_DUE])

/**
 * A few weeks, a row each, Monday first, so a pattern shows: Sundays
 * slipping. Each day it came round links to it, by `dayHref`.
 */
export const WeekRows = ({
  weeks,
  today,
  dayHref,
  tallies
}: {
  weeks: MarkedWeek[]
  today: IsoDate
  dayHref: (date: IsoDate) => string
  /** Some times a week, how each week went, by its Monday: `3/3`. */
  tallies?: ReadonlyMap<IsoDate, string> | undefined
}) => (
  <div className={styles.grid} data-testid={weekRowsTestIds.grid} data-tallied={tallies !== undefined}>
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
            ) : CLOSED.has(mark) ? (
              <span
                key={date}
                className={styles.day}
                role="img"
                aria-label={markLabel(date, mark, today)}
                title={markLabel(date, mark, today)}
              >
                <HistoryMark mark={mark} size={MarkSize.MEDIUM} />
              </span>
            ) : (
              <Link key={date} href={dayHref(date)} className={styles.day} title={markLabel(date, mark, today)}>
                <span role="img" aria-label={markLabel(date, mark, today)}>
                  <HistoryMark mark={mark} size={MarkSize.MEDIUM} />
                </span>
              </Link>
            )
          )}
          {tallies && (
            <span className={styles.tally} data-testid={weekRowsTestIds.tally}>
              {tallies.get(monday) ?? ""}
            </span>
          )}
        </li>
      ))}
    </ol>
  </div>
)
