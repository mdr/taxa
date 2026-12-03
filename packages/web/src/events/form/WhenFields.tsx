import { WhenKind } from "@taxa/shared/events/event"
import { Choices } from "./Choices.tsx"
import { Field } from "./Field.tsx"
import styles from "./WhenFields.module.css"
import { whenFieldsTestIds } from "./WhenFieldsTestIds.ts"
import type { WhenDraft } from "../event-draft.ts"

const KINDS = [
  { kind: WhenKind.TIME, text: "At a time" },
  { kind: WhenKind.DAYS, text: "Whole days" }
]

/** When an event is, to fill in: at a time, with an end if it has one, or on whole days. */
export const WhenFields = ({ draft, change }: { draft: WhenDraft; change: (changes: Partial<WhenDraft>) => void }) => (
  <div className={styles.when}>
    <Choices
      label="When"
      choices={KINDS.map(({ kind, text }) => ({ value: kind, content: text }))}
      chosen={draft.kind}
      choose={(kind) => change({ kind })}
      testId={whenFieldsTestIds.kind}
    />
    <div className={styles.row}>
      <Field label={draft.kind === WhenKind.TIME ? "Day" : "From"}>
        <input
          type="date"
          value={draft.date}
          onChange={(event) => change({ date: event.target.value })}
          data-testid={whenFieldsTestIds.date}
          data-track={whenFieldsTestIds.date}
        />
      </Field>
      {draft.kind === WhenKind.TIME ? (
        <>
          <Field label="Starts">
            <input
              type="time"
              value={draft.start}
              onChange={(event) => change({ start: event.target.value })}
              data-testid={whenFieldsTestIds.start}
              data-track={whenFieldsTestIds.start}
            />
          </Field>
          <Field label="Ends (optional)">
            <input
              type="time"
              value={draft.end}
              onChange={(event) => change({ end: event.target.value })}
              data-testid={whenFieldsTestIds.end}
              data-track={whenFieldsTestIds.end}
            />
          </Field>
        </>
      ) : (
        <Field label="Until (optional)">
          <input
            type="date"
            value={draft.until}
            min={draft.date}
            onChange={(event) => change({ until: event.target.value })}
            data-testid={whenFieldsTestIds.until}
            data-track={whenFieldsTestIds.until}
          />
        </Field>
      )}
    </div>
  </div>
)
