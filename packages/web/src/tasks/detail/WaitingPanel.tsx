import { formatDay } from "@taxa/shared/dates/date-format"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { CalendarClock } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import styles from "./WaitingPanel.module.css"
import { waitingPanelTestIds } from "./WaitingPanelTestIds.ts"
import { DatePicker } from "../../dates/DatePicker.tsx"
import { followUpShortcuts } from "../../dates/date-shortcuts.ts"
import { Popover, PopoverLook } from "../../ui/Popover.tsx"
import { StatusIcon } from "../StatusIcon.tsx"
import { TaskChangeType, type TaskChange } from "../changes/task-changes-service.ts"

interface WaitingPanelProps {
  task: Task
  today: IsoDate
  change: (change: TaskChange) => void
  /** Put the keyboard in what it's waiting on: it's just been made to wait. */
  focus: boolean
}

/** A waiting task's what and when, to say or change: what it's waiting on, and when to look at it again. */
export const WaitingPanel = ({ task, today, change, focus }: WaitingPanelProps) => {
  const [on, setOn] = useState(task.waitingOn ?? "")
  const [editing, setEditing] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // Just made to wait, the next thing to say is on what: once the status menu has given the keyboard back.
  useEffect(() => {
    if (!focus) return undefined
    const timer = setTimeout(() => input.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [focus])
  const shown = editing ? on : (task.waitingOn ?? "")
  const wait = (waitingOn: string | undefined, followUp: IsoDate | undefined): void =>
    change({ type: TaskChangeType.STATUS, request: { status: TaskStatus.WAITING, waitingOn, followUp } })
  const saveOn = (): void => {
    setEditing(false)
    const trimmed = on.trim()
    if (trimmed !== (task.waitingOn ?? "")) wait(trimmed, task.followUp)
  }
  return (
    <section className={styles.panel} aria-label="Waiting" data-testid={waitingPanelTestIds.panel}>
      <span className={styles.heading}>
        <StatusIcon status={TaskStatus.WAITING} /> Waiting on
      </span>
      <input
        className={styles.on}
        ref={input}
        value={shown}
        onFocus={() => {
          setOn(task.waitingOn ?? "")
          setEditing(true)
        }}
        onChange={(event) => setOn(event.target.value)}
        onBlur={saveOn}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur()
          if (event.key === "Escape") {
            setOn(task.waitingOn ?? "")
            event.currentTarget.blur()
          }
        }}
        placeholder="What or who, if you like: Dave's quote, moving house"
        aria-label="What it's waiting on"
        maxLength={500}
        data-testid={waitingPanelTestIds.on}
        data-track="WaitingPanel.on"
      />
      <Popover
        label="Follow up"
        look={PopoverLook.CHIP}
        testId={waitingPanelTestIds.followUp}
        track={waitingPanelTestIds.followUp}
        value={task.followUp ?? ""}
        trigger={
          <span className={styles.followUp}>
            <CalendarClock size={15} aria-hidden />
            <span className={styles.followUpLabel}>Follow up</span>
            {task.followUp ? formatDay(task.followUp, today) : "in a week"}
          </span>
        }
      >
        {(close) => (
          <DatePicker
            track={waitingPanelTestIds.followUp}
            value={task.followUp}
            today={today}
            shortcuts={followUpShortcuts(today)}
            clearable={false}
            onChoose={(date) => {
              close()
              if (date && date !== task.followUp) wait(task.waitingOn, date)
            }}
          />
        )}
      </Popover>
      <button
        type="button"
        className={styles.stop}
        onClick={() => change({ type: TaskChangeType.STATUS, request: { status: TaskStatus.OPEN } })}
        data-testid={waitingPanelTestIds.stop}
        data-track="WaitingPanel.stop"
      >
        Stop waiting
      </button>
    </section>
  )
}
