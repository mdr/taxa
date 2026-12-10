import { formatDay } from "@taxa/shared/dates/date-format"
import { parseDateInput } from "@taxa/shared/dates/date-input"
import { isIsoTime, type IsoDate, type IsoTime } from "@taxa/shared/dates/plain-date"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useState } from "react"
import styles from "./DatePicker.module.css"
import { datePickerTestIds } from "./DatePickerTestIds.ts"
import { dateShortcuts, type DateShortcut } from "./date-shortcuts.ts"
import { firstOfMonth, monthGrid, monthName } from "./month-grid.ts"

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]

interface TimeSetting {
  value: IsoTime | undefined
  onChange: (time: IsoTime | undefined) => void
}

interface DatePickerProps {
  value: IsoDate | undefined
  today: IsoDate
  onChoose: (date: IsoDate | undefined) => void
  /** For a date that can have a time too. */
  time?: TimeSetting
  /** What the date is, for analytics, which name each of its controls after it: `TaskRow.due`. */
  track: string
  /** The quick choices, in place of today, tomorrow, the weekend and next week. */
  shortcuts?: DateShortcut[]
  /** Whether it can be left with no date; by default it can. */
  clearable?: boolean
  /** The first day that can be chosen, if days before it can't. */
  earliest?: IsoDate
  /** A line at the top saying what choosing a date does. */
  hint?: string
}

export const DatePicker = ({
  value,
  today,
  onChoose,
  time,
  track,
  shortcuts = dateShortcuts(today),
  clearable = true,
  earliest,
  hint
}: DatePickerProps) => {
  const [typed, setTyped] = useState("")
  const [timeTyped, setTimeTyped] = useState(time?.value ?? "")
  const [month, setMonth] = useState(firstOfMonth(value ?? today))
  const typedDate = typed.trim() === "" ? undefined : parseDateInput(typed, today)
  const tooEarly = (date: IsoDate): boolean => earliest !== undefined && date < earliest
  const parsed = typedDate && !tooEarly(typedDate) ? typedDate : undefined
  const { weeks } = monthGrid(month)
  const saveTime = () => {
    const trimmed = timeTyped.trim()
    if (trimmed === (time?.value ?? "")) return
    if (trimmed === "") time?.onChange(undefined)
    else if (isIsoTime(trimmed)) time?.onChange(trimmed)
  }
  return (
    <div className={styles.picker}>
      {hint && (
        <p className={styles.hint} data-testid={datePickerTestIds.hint}>
          {hint}
        </p>
      )}
      <input
        className={styles.typed}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !parsed) return
          // Handled: the Enter would otherwise go on to click the picker's button, which has the focus back, and reopen it.
          event.preventDefault()
          onChoose(parsed)
        }}
        placeholder="Type a date: fri, +3d, 2026-03-01"
        aria-label="Date"
        aria-invalid={typed.trim() !== "" && !parsed}
        data-testid={datePickerTestIds.typed}
        data-track={`${track}.typed`}
      />
      {typed.trim() !== "" && (
        <p className={styles.understood} aria-live="polite">
          {parsed
            ? `${formatDay(parsed, today)} — press Enter`
            : typedDate
              ? `${formatDay(typedDate, today)} is too soon`
              : "Not a date I know"}
        </p>
      )}
      <div className={styles.shortcuts}>
        {shortcuts.map(({ label, date }) => (
          <button
            key={label}
            type="button"
            className={styles.shortcut}
            onClick={() => onChoose(date)}
            data-testid={datePickerTestIds.shortcut}
            data-track={`${track}.shortcut`}
          >
            <span>{label}</span>
            <span className={styles.detail}>{formatDay(date, today)}</span>
          </button>
        ))}
      </div>
      <div className={styles.calendar}>
        <div className={styles.monthBar}>
          <span className={styles.month}>{monthName(month)}</span>
          <button
            type="button"
            className={styles.nav}
            onClick={() => setMonth(firstOfMonth(month, -1))}
            aria-label="Previous month"
            data-testid={datePickerTestIds.previousMonth}
            data-track={`${track}.previousMonth`}
          >
            <ChevronLeft size={16} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.nav}
            onClick={() => setMonth(firstOfMonth(month, 1))}
            aria-label="Next month"
            data-testid={datePickerTestIds.nextMonth}
            data-track={`${track}.nextMonth`}
          >
            <ChevronRight size={16} aria-hidden />
          </button>
        </div>
        <table className={styles.grid}>
          <thead>
            <tr>
              {WEEKDAYS.map((day) => (
                <th key={day} scope="col" className={styles.weekday}>
                  {day}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day) => (
                  <td key={day}>
                    <button
                      type="button"
                      className={styles.day}
                      data-outside={day.slice(0, 7) !== month.slice(0, 7)}
                      data-today={day === today}
                      aria-pressed={day === value}
                      aria-label={formatDay(day, today)}
                      disabled={tooEarly(day)}
                      onClick={() => onChoose(day)}
                      data-testid={datePickerTestIds.day}
                      data-track={`${track}.day`}
                      data-date={day}
                    >
                      {Number(day.slice(8))}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {time && (
        <label className={styles.time}>
          At
          <input
            value={timeTyped}
            onChange={(event) => setTimeTyped(event.target.value)}
            onBlur={saveTime}
            onKeyDown={(event) => {
              if (event.key === "Enter") saveTime()
            }}
            placeholder="HH:MM"
            aria-invalid={timeTyped.trim() !== "" && !isIsoTime(timeTyped.trim())}
            data-testid={datePickerTestIds.time}
            data-track={`${track}.time`}
          />
        </label>
      )}
      {value && clearable && (
        <button
          type="button"
          className={styles.clear}
          onClick={() => onChoose(undefined)}
          data-testid={datePickerTestIds.clear}
          data-track={`${track}.clear`}
        >
          Clear
        </button>
      )}
    </div>
  )
}
