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
  targetDays,
  type RecentTally
} from "./history-layout.ts"
import { shareText, weekFigures, weeksFrom } from "./history-text.ts"
import { WeekOutcome, type WeekProgress, type WeekTally } from "@taxa/shared/tasks/history/weeks"
import styles from "./HistorySection.module.css"
import { historySectionTestIds } from "./HistorySectionTestIds.ts"

/** How many weeks the task page shows, for a task drawn by the week. */
const RECENT_WEEKS = 6

interface Drawn {
  view: HistoryView
  entries: HistoryEntry[]
  repeat: Repeat
  /** Some times a week, its weeks. */
  weeks: WeekTally[] | undefined
}

const WEEK_OUTCOME_TEXT: Record<WeekOutcome, string> = {
  [WeekOutcome.MET]: "met",
  [WeekOutcome.MISSED]: "missed",
  [WeekOutcome.PART]: "part week",
  [WeekOutcome.GOING]: ""
}

/** `3/3 met`, by each week's Monday. */
const talliesOf = (weeks: readonly WeekTally[]): Map<IsoDate, string> =>
  new Map(
    weeks.map(({ starts, done, target, outcome }) => [
      starts,
      `${done}/${target} ${WEEK_OUTCOME_TEXT[outcome]}`.trimEnd()
    ])
  )

/** A repeating task's recent history on its page, drawn to suit how it repeats, with a way to all of it. */
export const HistorySection = ({ task, repeat }: { task: Task; repeat: Repeat }) => {
  const today = useToday()
  const entries = historyOf(task, useOccurrences(task).data ?? [], today)
  const due = dueOf(task, today)
  const view = historyView(repeat)
  const recent = recentTally(view, entries, today)
  const byWeek = weeksFrom(entries, repeat, today)
  const drawn: Drawn = { view, entries, repeat, weeks: byWeek?.weeks }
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
            {byWeek ? (
              <WeekFigures weeks={byWeek.weeks} week={byWeek.week} />
            ) : (
              <RecentFigures recent={recent} entries={entries} repeat={repeat} today={today} />
            )}
          </dl>
          {next && <p className={styles.next}>{next}</p>}
        </div>
      </div>
    </section>
  )
}

/** Some times a week: this week, and the weeks met. */
const WeekFigures = ({ weeks, week }: { weeks: readonly WeekTally[]; week: WeekProgress }) => {
  const [thisWeek, running, met] = weekFigures(weeks, week)
  return (
    <>
      <div>
        <dt>{thisWeek!.label}</dt>
        <dd className={styles.figure}>{thisWeek!.value}</dd>
        <dd>{thisWeek!.detail}</dd>
      </div>
      <div>
        <dt>{met!.label}</dt>
        <dd className={styles.figure}>{met!.value}</dd>
        <dd>{running!.value} running</dd>
      </div>
    </>
  )
}

/** Lately, and its streak. */
const RecentFigures = ({
  recent,
  entries,
  repeat,
  today
}: {
  recent: RecentTally
  entries: HistoryEntry[]
  repeat: Repeat
  today: IsoDate
}) => {
  const longest = longestStreak(entries)
  return (
    <>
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
    </>
  )
}

const Chart = ({
  drawn: { view, entries, repeat, weeks },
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
          weeks={markedWeeks(entries, RECENT_WEEKS, { today, due, anyDay: weeks !== undefined })}
          today={today}
          dayHref={(date) => `${historyPath}?day=${date}`}
          tallies={weeks && talliesOf(weeks)}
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
