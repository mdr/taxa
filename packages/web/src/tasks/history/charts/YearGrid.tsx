import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { useEffect, useRef, type KeyboardEvent } from "react"
import { DayMark, monthStarts, stepChoice, type MarkedWeek } from "../history-layout.ts"
import { markLabel, shortMonth } from "../history-text.ts"
import { HistoryMark, MarkSize } from "./HistoryMark.tsx"
import styles from "./YearGrid.module.css"
import { yearGridTestIds } from "./YearGridTestIds.ts"

const CHOOSABLE = new Set([DayMark.DONE, DayMark.SKIPPED, DayMark.MISSED, DayMark.DUE, DayMark.OPEN])

/** Arrow keys move a day down a column, or a week across. */
const STEPS: Partial<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }

const WEEKDAY_LABELS = ["Mon", "", "Wed", "", "Fri", "", "Sun"]

interface YearGridProps {
  weeks: MarkedWeek[]
  today: IsoDate
  chosen: IsoDate | undefined
  choose: (date: IsoDate) => void
}

/** Many weeks, a column each, Monday at the top, the latest at the right; a day that came round can be chosen. */
export const YearGrid = ({ weeks, today, chosen, choose }: YearGridProps) => {
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = scroller.current
    if (element) element.scrollLeft = element.scrollWidth
  }, [])
  const days = weeks.flatMap((week) => week.days)
  const choosable = new Set(days.filter(({ mark }) => CHOOSABLE.has(mark)).map(({ date }) => date))
  const focusable = chosen !== undefined && choosable.has(chosen) ? chosen : [...choosable].at(-1)
  const range = { first: days[0]?.date ?? today, last: days.at(-1)?.date ?? today }
  const move = (event: KeyboardEvent): void => {
    const step = STEPS[event.key]
    if (step === undefined || focusable === undefined) return
    event.preventDefault()
    const next = stepChoice(choosable, focusable, step, range)
    choose(next)
    scroller.current?.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus()
  }
  return (
    <div className={styles.frame}>
      <div className={styles.weekdays} aria-hidden>
        {WEEKDAY_LABELS.map((label, i) => (
          <span key={i}>{label}</span>
        ))}
      </div>
      <div ref={scroller} className={styles.scroller}>
        <div className={styles.months} aria-hidden>
          {monthStarts(weeks).map(({ week, first }) => (
            <span key={first} style={{ gridColumnStart: week + 1 }}>
              {shortMonth(first)}
            </span>
          ))}
        </div>
        {/* Arrow keys move the choice, as in a date picker, so the days are one stop for Tab. */}
        <div className={styles.days} role="group" aria-label="Days" data-testid={yearGridTestIds.grid}>
          {days.map(({ date, mark }) =>
            CHOOSABLE.has(mark) ? (
              <button
                key={date}
                type="button"
                className={styles.day}
                data-date={date}
                aria-label={markLabel(date, mark, today)}
                title={markLabel(date, mark, today)}
                aria-pressed={date === chosen}
                tabIndex={date === focusable ? 0 : -1}
                onClick={() => choose(date)}
                onKeyDown={move}
                data-track="YearGrid.day"
              >
                <HistoryMark mark={mark} size={MarkSize.SMALL} />
              </button>
            ) : (
              <span key={date} className={styles.day} aria-hidden>
                <HistoryMark mark={mark} size={MarkSize.SMALL} />
              </span>
            )
          )}
        </div>
      </div>
    </div>
  )
}
