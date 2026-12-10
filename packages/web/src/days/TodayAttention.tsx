import { When } from "@taxa/shared/tasks/when"
import { AttentionBox } from "./AttentionBox.tsx"
import { todayAttentionTestIds } from "./TodayAttentionTestIds.ts"
import { needingAttention } from "./attention.ts"
import { comingUp } from "../deadlines/deadlines.ts"
import { useToday } from "../dates/use-today.ts"
import { useTasks } from "../tasks/task-queries.ts"
import { PLAN_TODAY_PATH } from "../tasks/when/when-paths.ts"

/** Every When, Someday too: a task back from hiding may be for any. */
const EVERY_WHEN = Object.values(When).join(",")

/** Below Today: what isn't planned for it but might want to be, to bring in with a click, or answer. */
export const TodayAttention = () => {
  const today = useToday()
  // As Deadlines coming up has them, to leave those to it.
  const inDeadlines = new Set(comingUp(useTasks({ due: "true" }).data ?? [], today).map(({ id }) => id))
  const { asking, urgent } = needingAttention(useTasks({ when: EVERY_WHEN }).data ?? [], today, inDeadlines)
  return (
    <AttentionBox
      heading="Might want attention"
      items={urgent}
      asking={asking}
      most={3}
      more={{ href: PLAN_TODAY_PATH, text: `Review all ${urgent.length}` }}
      testIds={todayAttentionTestIds}
      track="TodayAttention.add"
    />
  )
}
