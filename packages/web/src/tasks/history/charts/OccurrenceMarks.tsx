import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { daysLate, type HistoryEntry } from "@taxa/shared/tasks/history/history"
import { DayMark, markOf } from "../history-layout.ts"
import { lateText, markLabel, shortDate } from "../history-text.ts"
import { HistoryMark, MarkSize } from "./HistoryMark.tsx"
import styles from "./OccurrenceMarks.module.css"
import { occurrenceMarksTestIds } from "./OccurrenceMarksTestIds.ts"

interface OccurrenceMarksProps {
  entries: readonly HistoryEntry[]
  /** The day it's due, if that's today or before. */
  due: IsoDate | undefined
  today: IsoDate
  /** To choose one, as on the history page. */
  choosing?: { chosen: IsoDate | undefined; choose: (date: IsoDate) => void }
}

interface Shown {
  date: IsoDate
  mark: DayMark
  late: number
}

/** A mark for each time it came round, oldest first, with its date and how late it was done, then the one that's due. */
export const OccurrenceMarks = ({ entries, due, today, choosing }: OccurrenceMarksProps) => {
  const shown: Shown[] = [
    ...entries.map((entry) => ({ date: entry.date, mark: markOf(entry.outcome), late: daysLate(entry) })),
    ...(due === undefined ? [] : [{ date: due, mark: DayMark.DUE, late: 0 }])
  ]
  return (
    <ol className={styles.marks} data-testid={occurrenceMarksTestIds.marks}>
      {shown.map(({ date, mark, late }) => {
        const label = `${markLabel(date, mark, today)}${late > 0 ? `, ${lateText(late)} late` : ""}`
        const content = (
          <>
            <HistoryMark mark={mark} size={MarkSize.MEDIUM} />
            <span className={styles.date}>{shortDate(date)}</span>
            {late > 0 && <span className={styles.late}>{lateText(late)}</span>}
          </>
        )
        return (
          <li key={date}>
            {choosing ? (
              <button
                type="button"
                className={styles.time}
                aria-label={label}
                aria-pressed={date === choosing.chosen}
                onClick={() => choosing.choose(date)}
                data-track="OccurrenceMarks.time"
              >
                {content}
              </button>
            ) : (
              <span className={styles.time} role="img" aria-label={label} title={label}>
                {content}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
