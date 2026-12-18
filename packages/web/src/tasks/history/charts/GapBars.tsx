import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { formatDay } from "@taxa/shared/dates/date-format"
import { useEffect, useRef } from "react"
import type { Gap } from "../history-layout.ts"
import { shortDate } from "../history-text.ts"
import styles from "./GapBars.module.css"
import { gapBarsTestIds } from "./GapBarsTestIds.ts"

/** The height of the tallest bar, in rem. */
const TALLEST = 7.5

interface GapBarsProps {
  gaps: readonly Gap[]
  /** The days it asks for between times. */
  target: number
  today: IsoDate
  choosing?: { chosen: IsoDate | undefined; choose: (date: IsoDate) => void }
}

const doneOn = ({ entry }: Gap): IsoDate => entry.occurrence?.on ?? entry.date

/** The days between each time it was done and the time before, oldest first, against the days it asks for. */
export const GapBars = ({ gaps, target, today, choosing }: GapBarsProps) => {
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = scroller.current
    if (element) element.scrollLeft = element.scrollWidth
  }, [])
  const scale = Math.max(target * 2, ...gaps.map(({ days }) => days))
  const rem = (days: number): string => `${(days / scale) * TALLEST}rem`
  return (
    <div ref={scroller} className={styles.scroller}>
      <div className={styles.chart}>
        <div className={styles.target} style={{ bottom: `calc(1.25rem + ${rem(target)})` }} aria-hidden>
          <span>{target} d</span>
        </div>
        <ol className={styles.bars} data-testid={gapBarsTestIds.bars}>
          {gaps.map((gap) => {
            const { entry, days } = gap
            const label = `${formatDay(doneOn(gap), today)}: done ${days === 1 ? "a day" : `${days} days`} after the time before`
            const content = (
              <>
                <span className={styles.days}>{days}</span>
                <span className={styles.bar} data-over={days > target} style={{ height: rem(days) }} />
                <span className={styles.date}>{shortDate(doneOn(gap))}</span>
              </>
            )
            return (
              <li key={entry.date}>
                {choosing ? (
                  <button
                    type="button"
                    className={styles.column}
                    aria-label={label}
                    aria-pressed={entry.date === choosing.chosen}
                    onClick={() => choosing.choose(entry.date)}
                    data-track="GapBars.time"
                  >
                    {content}
                  </button>
                ) : (
                  <span className={styles.column} role="img" aria-label={label} title={label}>
                    {content}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
