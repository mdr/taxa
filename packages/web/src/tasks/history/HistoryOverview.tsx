import { formatDay, formatNearDay } from "@taxa/shared/dates/date-format"
import { isIsoDate, type IsoDate } from "@taxa/shared/dates/plain-date"
import { dueOf, historyOf } from "@taxa/shared/tasks/history/history"
import type { Repeat } from "@taxa/shared/tasks/repeat"
import type { Task } from "@taxa/shared/tasks/task"
import { useState } from "react"
import { useSearch } from "wouter"
import { browserTimeZone } from "../../dates/browser-time-zone.ts"
import { useToday } from "../../dates/use-today.ts"
import { capitalised } from "../../ui/capitalised.ts"
import { useOccurrences } from "../task-queries.ts"
import { GapBars } from "./charts/GapBars.tsx"
import { HistoryMark, MarkSize } from "./charts/HistoryMark.tsx"
import { OccurrenceMarks } from "./charts/OccurrenceMarks.tsx"
import { WeekdayShares } from "./charts/WeekdayShares.tsx"
import { YearGrid } from "./charts/YearGrid.tsx"
import { DayActions } from "./DayActions.tsx"
import { DayMark, gapsOf, HistoryView, historyView, markedWeeks, markOf, targetDays } from "./history-layout.ts"
import { entryDetail, historyFigures, MARK_TEXT, weeksFrom } from "./history-text.ts"
import { WeekList } from "./WeekList.tsx"
import styles from "./HistoryOverview.module.css"
import { historyOverviewTestIds } from "./HistoryOverviewTestIds.ts"

/** A year, and the week it's in. */
const YEAR_WEEKS = 53

/** All of a repeating task's history: its figures, every time it came round, and what became of the one chosen. */
export const HistoryOverview = ({ task, repeat }: { task: Task; repeat: Repeat | undefined }) => {
  const today = useToday()
  const entries = historyOf(task, useOccurrences(task).data ?? [], today)
  const due = dueOf(task, today)
  const view = repeat ? historyView(repeat) : HistoryView.OCCURRENCES
  const byWeek = weeksFrom(entries, repeat, today)
  const asked = new URLSearchParams(useSearch()).get("day") ?? undefined
  const [choice, choose] = useState<IsoDate | undefined>(asked !== undefined && isIsoDate(asked) ? asked : undefined)
  const chosen = choice ?? entries.at(-1)?.date ?? due
  const chosenEntry = entries.find(({ date }) => date === chosen)
  const chosenMark = chosenEntry ? markOf(chosenEntry.outcome) : byWeek && chosen !== due ? DayMark.OPEN : DayMark.DUE
  // A day it came round, or the one it's at, once it's come: not one to come. Some times a week, any day since it began.
  const settable =
    repeat !== undefined &&
    chosen !== undefined &&
    chosen <= today &&
    (chosenEntry !== undefined || chosen === task.scheduled || (byWeek !== undefined && chosen >= repeat.starts))
  const choosing = { chosen, choose }
  return (
    <div className={styles.overview}>
      <dl className={styles.figures} data-testid={historyOverviewTestIds.figures}>
        {historyFigures(entries, repeat, today).map(({ label, value, detail }) => (
          <div key={label} className={styles.tile}>
            <dt>{label}</dt>
            <dd className={styles.value}>{value}</dd>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
      <section className={styles.card} aria-label="Every time it came round">
        {view === HistoryView.WEEKS && (
          <YearGrid
            weeks={markedWeeks(entries, YEAR_WEEKS, { today, due, anyDay: byWeek !== undefined })}
            today={today}
            chosen={chosen}
            choose={choose}
          />
        )}
        {view === HistoryView.OCCURRENCES && (
          <OccurrenceMarks entries={entries} due={due} today={today} choosing={choosing} />
        )}
        {view === HistoryView.GAPS && repeat && (
          <GapBars gaps={gapsOf(entries)} target={targetDays(repeat)} today={today} choosing={choosing} />
        )}
        <ul className={styles.key} aria-label="Key">
          {view === HistoryView.GAPS ? (
            <li>
              <span className={styles.over} aria-hidden /> Longer than it asks for
            </li>
          ) : (
            [DayMark.DONE, DayMark.SKIPPED, DayMark.MISSED, DayMark.DUE].map((mark) => (
              <li key={mark}>
                <HistoryMark mark={mark} size={MarkSize.SMALL} /> {capitalised(MARK_TEXT[mark])}
              </li>
            ))
          )}
        </ul>
      </section>
      <div className={styles.columns}>
        {chosen !== undefined && (
          <section className={styles.card} aria-labelledby="chosen-heading" data-testid={historyOverviewTestIds.chosen}>
            <h2 id="chosen-heading" className={styles.heading}>
              {formatDay(chosen, today)}
            </h2>
            <p className={styles.outcome}>
              <HistoryMark mark={chosenMark} size={MarkSize.SMALL} /> {capitalised(MARK_TEXT[chosenMark])}
            </p>
            <p className={styles.detail}>
              {chosenEntry
                ? entryDetail(chosenEntry, today, browserTimeZone())
                : chosenMark === DayMark.OPEN
                  ? "Nothing's recorded for it"
                  : `It's due ${formatNearDay(chosen, today)}`}
            </p>
            {settable && <DayActions task={task} date={chosen} mark={chosenMark} />}
          </section>
        )}
        {byWeek && (
          <section className={styles.card} aria-labelledby="weeks-heading">
            <h2 id="weeks-heading" className={styles.heading}>
              Weeks
            </h2>
            <WeekList weeks={byWeek.weeks} today={today} />
          </section>
        )}
        {view === HistoryView.WEEKS && !byWeek && (
          <section className={styles.card} aria-labelledby="weekdays-heading">
            <h2 id="weekdays-heading" className={styles.heading}>
              By day of the week
            </h2>
            <WeekdayShares entries={entries} />
            <p className={styles.detail}>The share done on each day; skipped days aren't counted.</p>
          </section>
        )}
      </div>
    </div>
  )
}
