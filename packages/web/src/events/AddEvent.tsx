import { Firmness, WhenKind } from "@taxa/shared/events/event"
import { CalendarPlus, X } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react"
import styles from "./AddEvent.module.css"
import { addEventTestIds } from "./AddEventTestIds.ts"
import { drafted, newDraft, type EventDraft } from "./event-draft.ts"
import { useAddEvent } from "./event-queries.ts"
import { problemMessage } from "../api/problem-message.ts"
import { useToday } from "../dates/use-today.ts"
import { DomainBadge } from "../domains/DomainBadge.tsx"
import { useDomains } from "../domains/domain-queries.ts"
import { appAnalytics } from "../telemetry/app-telemetry.ts"
import { ANALYTICS_CODES } from "../telemetry/codes.ts"
import { trackUi, UiEvent } from "../telemetry/ui-tracking.ts"

const KINDS = [
  { kind: WhenKind.TIME, text: "At a time" },
  { kind: WhenKind.DAYS, text: "Whole days" }
]

const FIRMNESSES = [
  { firmness: Firmness.FIRM, text: "Firm", hint: "You're committed: a talk, a booking" },
  { firmness: Firmness.LOOSE, text: "Might happen", hint: "Good to know: a delivery window" }
]

/** One of a few choices, as a row of pills. */
const Choices = <T,>({
  label,
  choices,
  chosen,
  choose,
  testId
}: {
  label: string
  choices: { value: T; content: ReactNode }[]
  chosen: T
  choose: (value: T) => void
  testId: string
}) => (
  <div className={styles.choices} role="radiogroup" aria-label={label}>
    {choices.map(({ value, content }) => (
      <button
        key={String(value)}
        type="button"
        role="radio"
        aria-checked={chosen === value}
        className={styles.choice}
        onClick={() => choose(value)}
        data-testid={testId}
        data-track={testId}
      >
        {content}
      </button>
    ))}
  </div>
)

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className={styles.field}>
    <span className={styles.label}>{label}</span>
    {children}
  </label>
)

/** Writing a new event: what, when, how firm, and where. */
const AddEventDialog = ({ close }: { close: () => void }) => {
  const today = useToday()
  const domains = useDomains().data ?? []
  const [draft, setDraft] = useState<EventDraft>(() => newDraft(today, undefined))
  const add = useAddEvent()
  const dialog = useRef<HTMLDialogElement>(null)
  // Not closed on unmount: closing fires onClose, which in development's double effects shuts it at once.
  useEffect(() => {
    dialog.current?.showModal()
    trackUi(appAnalytics, UiEvent.OPENED, "AddEvent.dialog")
  }, [])
  const change = (changes: Partial<EventDraft>) => setDraft((was) => ({ ...was, ...changes }))
  // With one domain, there's nothing to choose: it goes there.
  const domain = domains.length > 1 ? (draft.domain ?? domains[0]!.id) : undefined
  const result = drafted({ ...draft, domain })
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!("request" in result)) return
    add.mutate(result.request, {
      onSuccess: (added) => {
        appAnalytics.track(ANALYTICS_CODES.event.added, `added the event ${added.id}`, {
          eventId: added.id,
          domainId: added.domainId
        })
        dialog.current?.close()
      }
    })
  }
  const problem = "problem" in result ? result.problem : add.isError ? problemMessage(add.error) : undefined
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      onClose={close}
      aria-labelledby="add-event-heading"
      data-testid={addEventTestIds.dialog}
      data-track="AddEvent.dialog"
    >
      <div className={styles.header}>
        <h2 id="add-event-heading" className={styles.heading}>
          New event
        </h2>
        <button
          type="button"
          className={styles.close}
          onClick={() => dialog.current?.close()}
          aria-label="Close"
          data-track="AddEvent.close"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <form className={styles.form} onSubmit={submit}>
        <Field label="What">
          <input
            className={styles.input}
            value={draft.title}
            onChange={(event) => change({ title: event.target.value })}
            placeholder="Botany talk, a parcel, a trip"
            autoFocus
            data-testid={addEventTestIds.title}
            data-track={addEventTestIds.title}
          />
        </Field>
        <Choices
          label="When"
          choices={KINDS.map(({ kind, text }) => ({ value: kind, content: text }))}
          chosen={draft.kind}
          choose={(kind) => change({ kind })}
          testId={addEventTestIds.kind}
        />
        <div className={styles.row}>
          <Field label={draft.kind === WhenKind.TIME ? "Day" : "From"}>
            <input
              type="date"
              className={styles.input}
              value={draft.date}
              onChange={(event) => change({ date: event.target.value })}
              data-testid={addEventTestIds.date}
              data-track={addEventTestIds.date}
            />
          </Field>
          {draft.kind === WhenKind.TIME ? (
            <>
              <Field label="Starts">
                <input
                  type="time"
                  className={styles.input}
                  value={draft.start}
                  onChange={(event) => change({ start: event.target.value })}
                  data-testid={addEventTestIds.start}
                  data-track={addEventTestIds.start}
                />
              </Field>
              <Field label="Ends (optional)">
                <input
                  type="time"
                  className={styles.input}
                  value={draft.end}
                  onChange={(event) => change({ end: event.target.value })}
                  data-testid={addEventTestIds.end}
                  data-track={addEventTestIds.end}
                />
              </Field>
            </>
          ) : (
            <Field label="Until (optional)">
              <input
                type="date"
                className={styles.input}
                value={draft.until}
                min={draft.date}
                onChange={(event) => change({ until: event.target.value })}
                data-testid={addEventTestIds.until}
                data-track={addEventTestIds.until}
              />
            </Field>
          )}
        </div>
        <Choices
          label="How firm"
          choices={FIRMNESSES.map(({ firmness, text, hint }) => ({
            value: firmness,
            content: (
              <>
                <span className={styles.choiceText}>{text}</span>
                <span className={styles.hint}>{hint}</span>
              </>
            )
          }))}
          chosen={draft.firmness}
          choose={(firmness) => change({ firmness })}
          testId={addEventTestIds.firmness}
        />
        {domain !== undefined && (
          <Choices
            label="Domain"
            choices={domains.map(({ id, prefix, name }) => ({
              value: id,
              content: (
                <>
                  <DomainBadge prefix={prefix} />
                  {name}
                </>
              )
            }))}
            chosen={domain}
            choose={(id) => change({ domain: id })}
            testId={addEventTestIds.domain}
          />
        )}
        <Field label="Where (optional)">
          <input
            className={styles.input}
            value={draft.place}
            onChange={(event) => change({ place: event.target.value })}
            data-testid={addEventTestIds.place}
            data-track={addEventTestIds.place}
          />
        </Field>
        <Field label="Notes (optional)">
          <textarea
            className={styles.input}
            rows={2}
            value={draft.notes}
            onChange={(event) => change({ notes: event.target.value })}
            data-testid={addEventTestIds.notes}
            data-track={addEventTestIds.notes}
          />
        </Field>
        {problem !== undefined && (
          <p className={styles.problem} role="alert" data-testid={addEventTestIds.problem}>
            {problem}
          </p>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cancel}
            onClick={() => dialog.current?.close()}
            data-testid={addEventTestIds.cancel}
            data-track={addEventTestIds.cancel}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={styles.add}
            disabled={add.isPending || !("request" in result)}
            data-testid={addEventTestIds.add}
            data-track={addEventTestIds.add}
          >
            Add event
          </button>
        </div>
      </form>
    </dialog>
  )
}

/** On Today: a button to add an event, and its dialog while it's open. */
export const AddEvent = ({ className }: { className: string }) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        data-testid={addEventTestIds.open}
        data-track={addEventTestIds.open}
      >
        <CalendarPlus size={14} aria-hidden />
        Add event
      </button>
      {open && <AddEventDialog close={() => setOpen(false)} />}
    </>
  )
}
