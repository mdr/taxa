import { formatDay, formatNearDay } from "@taxa/shared/dates/date-format"
import { currentStreak, dueOf, historyOf, longestStreak, type HistoryEntry } from "@taxa/shared/tasks/history/history"
import { streakText } from "@taxa/shared/tasks/history/history-text"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Repeat } from "@taxa/shared/tasks/repeat"
import type { Task } from "@taxa/shared/tasks/task"
import { Link } from "wouter"
import { useToday } from "../../dates/use-today.ts"
import { useOccurrences } from "../task-queries.ts"
import { GapBars } from "./charts/GapBars.tsx"
import { OccurrenceMarks } from "./charts/OccurrenceMarks.tsx"
import { WeekRows } from "./charts/WeekRows.tsx"
import {
  doneText,
  gapsOf,
  HistoryView,
  historyView,
  markedWeeks,
  RECENT_TIMES,
  recentTally,
  targetDays
} from "./history-layout.ts"
import { shareText } from "./history-text.ts"
import styles from "./HistorySection.module.css"
import { historySectionTestIds } from "./HistorySectionTestIds.ts"

/** How many weeks the task page shows, for a task drawn by the week. */
const RECENT_WEEKS = 6

interface Drawn {
  view: HistoryView
  entries: HistoryEntry[]
  repeat: Repeat
}

/** A repeating task's recent history on its page, drawn to suit how it repeats, with a way to all of it. */
export const HistorySection = ({ task, repeat }: { task: Task; repeat: Repeat }) => {
  const today = useToday()
  const entries = historyOf(task, useOccurrences(task).data ?? [], today)
  const due = dueOf(task, today)
  const view = historyView(repeat)
  const recent = recentTally(view, entries, today)
  const longest = longestStreak(entries)
  const drawn: Drawn = { view, entries, repeat }
  const next =
    due === undefined
      ? task.scheduled && `Next ${formatNearDay(task.scheduled, today)}`
      : `Due ${formatNearDay(due, today)}`
  return (
    <section className={styles.section} aria-labelledby="history-heading" data-testid={historySectionTestIds.section}>
      <div className={styles.heading}>
        <h2 id="history-heading" className={styles.title}>
          History
        </h2>
        {entries.length > 0 && (
          <Link
            href={`/tasks/${task.ref}/history`}
            className={styles.showAll}
            data-testid={historySectionTestIds.showAll}
          >
            Show all history
          </Link>
        )}
      </div>
      <div className={styles.body}>
        <div className={styles.chart}>
          <Chart drawn={drawn} due={due} today={today} historyPath={`/tasks/${task.ref}/history`} />
        </div>
        <div className={styles.side}>
          <dl className={styles.figures}>
            <div>
              <dt>{recent.label}</dt>
              <dd className={styles.figure}>{doneText(recent.tally)}</dd>
              {recent.tally.done + recent.tally.missed > 0 && <dd>{shareText(recent.tally)}</dd>}
            </div>
            <div>
              <dt>Streak</dt>
              <dd className={styles.figure}>{streakText(currentStreak(entries), repeat)}</dd>
              {longest && (
                <dd title={`${formatDay(longest.from, today)} to ${formatDay(longest.to, today)}`}>
                  Longest {streakText(longest.done, repeat)}
                </dd>
              )}
            </div>
          </dl>
          {next && <p className={styles.next}>{next}</p>}
        </div>
      </div>
    </section>
  )
}

const Chart = ({
  drawn: { view, entries, repeat },
  due,
  today,
  historyPath
}: {
  drawn: Drawn
  due: IsoDate | undefined
  today: IsoDate
  historyPath: string
}) => {
  switch (view) {
    case HistoryView.WEEKS:
      return (
        <WeekRows
          weeks={markedWeeks(entries, RECENT_WEEKS, { today, due })}
          today={today}
          dayHref={(date) => `${historyPath}?day=${date}`}
        />
      )
    case HistoryView.OCCURRENCES:
      return <OccurrenceMarks entries={entries.slice(-RECENT_TIMES)} due={due} today={today} />
    case HistoryView.GAPS: {
      const gaps = gapsOf(entries).slice(-RECENT_TIMES)
      if (gaps.length === 0)
        return <p className={styles.empty}>Once it's been done twice, the days between show here.</p>
      return <GapBars gaps={gaps} target={targetDays(repeat)} today={today} />
    }
  }
}
