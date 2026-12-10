import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Task } from "@taxa/shared/tasks/task"
import { Ellipsis } from "lucide-react"
import { useState } from "react"
import { backAnswers, hideAgain } from "./back-from-hiding.ts"
import { DatePicker } from "../dates/DatePicker.tsx"
import { useTaskChanges } from "../tasks/changes/task-changes-service.ts"
import { hidePicker } from "../tasks/hiding.ts"
import { OptionList } from "../ui/OptionList.tsx"
import { Popover, PopoverLook } from "../ui/Popover.tsx"

const HIDE_AGAIN = "HIDE_AGAIN"

/** The menu's panel: the answers, or, for Hide again…, the date to hide it until. Opened afresh each time, at the answers. */
const Answers = ({ task, today, close }: { task: Task; today: IsoDate; close: () => void }) => {
  const { change } = useTaskChanges()
  const [hiding, setHiding] = useState(false)
  const answers = backAnswers(task, today)
  if (hiding)
    return (
      <DatePicker
        value={undefined}
        today={today}
        track="TodayAttention.hideAgain"
        clearable={false}
        {...hidePicker(today)}
        onChoose={(date) => {
          close()
          if (date) void change(task, hideAgain(date))
        }}
      />
    )
  const drop = answers.at(-1)!
  return (
    <OptionList
      options={[
        ...answers.slice(0, -1).map(({ value, label }) => ({ value, label })),
        { value: HIDE_AGAIN, label: "Hide again…" },
        { value: drop.value, label: drop.label, danger: true }
      ]}
      track="TodayAttention.backFromHiding"
      onChoose={(value) => {
        if (value === HIDE_AGAIN) {
          setHiding(true)
          return
        }
        close()
        const answer = answers.find((each) => each.value === value)
        if (answer) void change(task, answer.change)
      }}
    />
  )
}

/** For a task back from hiding, the answers besides + Today: lined up for soon, kept as it is, hidden again, or dropped. */
export const BackFromHidingMenu = ({ task, today, testId }: { task: Task; today: IsoDate; testId: string }) => (
  <Popover
    label={`More for ${task.title}`}
    look={PopoverLook.ICON}
    testId={testId}
    track="TodayAttention.backFromHiding"
    alignEnd
    trigger={<Ellipsis size={16} aria-hidden />}
  >
    {(close) => <Answers task={task} today={today} close={close} />}
  </Popover>
)
