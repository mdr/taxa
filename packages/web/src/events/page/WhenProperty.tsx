import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { EventWhen } from "@taxa/shared/events/event"
import { whenText } from "@taxa/shared/events/event-text"
import { CalendarDays } from "lucide-react"
import { useState } from "react"
import { PropertyForm } from "./PropertyForm.tsx"
import { whenPropertyTestIds } from "./WhenPropertyTestIds.ts"
import { whenDraftOf, whenDrafted } from "../event-draft.ts"
import { WhenFields } from "../form/WhenFields.tsx"
import { Popover, PopoverLook } from "../../ui/Popover.tsx"

/** The when being changed: saved once it makes sense, saying why while it doesn't. */
const WhenEditor = ({ when, save }: { when: EventWhen; save: (when: EventWhen) => void }) => {
  const [draft, setDraft] = useState(() => whenDraftOf(when))
  const result = whenDrafted(draft)
  return (
    <PropertyForm
      track="WhenProperty"
      problem={"problem" in result ? result.problem : undefined}
      save={"problem" in result ? undefined : () => save(result)}
    >
      <WhenFields draft={draft} change={(changes) => setDraft((was) => ({ ...was, ...changes }))} />
    </PropertyForm>
  )
}

/** When an event is, to move it: to another day or time, or to whole days. */
export const WhenProperty = ({
  when,
  today,
  onChange
}: {
  when: EventWhen
  today: IsoDate
  onChange: (when: EventWhen) => void
}) => (
  <Popover
    label="When"
    look={PopoverLook.CHIP}
    testId={whenPropertyTestIds.when}
    track="WhenProperty.when"
    value={whenText(when, today)}
    shortcut={{ key: "w", description: "Change when it is" }}
    trigger={
      <>
        <CalendarDays size={15} aria-hidden />
        {whenText(when, today)}
      </>
    }
  >
    {(close) => (
      <WhenEditor
        when={when}
        save={(next) => {
          close()
          onChange(next)
        }}
      />
    )}
  </Popover>
)
