import { useQueryClient } from "@tanstack/react-query"
import type { EventId } from "@taxa/shared/ids"
import { CalendarDays, ChevronRight, RotateCcw, Sun } from "lucide-react"
import { useState } from "react"
import { Link, useLocation } from "wouter"
import styles from "./EventPage.module.css"
import { eventPageTestIds } from "./EventPageTestIds.ts"
import { EventMenu } from "./EventMenu.tsx"
import { EventProperties } from "./EventProperties.tsx"
import { EventTimeline } from "./EventTimeline.tsx"
import { queryEventCache } from "./event-cache.ts"
import { EventChangeType, EventPageService, type EventChange } from "./event-page-service.ts"
import { useEvent, useEventIdByRef } from "../event-queries.ts"
import { problemMessage } from "../../api/problem-message.ts"
import { taxaApi } from "../../api/taxa-api.ts"
import { useDomains } from "../../domains/domain-queries.ts"
import { NotesEditor } from "../../notes/NotesEditor.tsx"
import { useServiceState } from "../../services/service-hooks.ts"
import {
  FocusTarget,
  ShortcutGroup,
  ShortcutScope,
  useShortcutActions,
  useShortcuts
} from "../../shortcuts/shortcut-service.ts"
import { TitleField } from "../../tasks/detail/TitleField.tsx"
import { TODAY_PATH } from "../../tasks/when/when-paths.ts"
import { appAnalytics, appLogger } from "../../telemetry/app-telemetry.ts"

/** An event's page reached by its ref (`H-E7`, `E7`), as a task's is: found, then shown as by its id. */
export const EventByRefPage = ({ eventRef }: { eventRef: string }) => {
  const found = useEventIdByRef(eventRef)
  if (found.isPending) return undefined
  if (found.isError) {
    return (
      <p className={styles.problem} role="alert" data-testid={eventPageTestIds.error}>
        {problemMessage(found.error)}
      </p>
    )
  }
  return <EventPage id={found.data} />
}

/** Everything about one event, changed in place, with who has changed it and how. */
export const EventPage = ({ id }: { id: EventId }) => {
  const query = useEvent(id)
  const domains = useDomains()
  const queryClient = useQueryClient()
  const [service] = useState(() => new EventPageService(taxaApi, queryEventCache(queryClient), appAnalytics, appLogger))
  const problem = useServiceState(service, (state) => state.problem)
  const [, navigate] = useLocation()
  const { requestFocus } = useShortcutActions()
  useShortcuts(ShortcutScope.PAGE, [
    { keys: ["Escape"], description: "Back to Today", group: ShortcutGroup.GO, run: () => navigate(TODAY_PATH) },
    { keys: ["r"], description: "Rename", group: ShortcutGroup.GENERAL, run: () => requestFocus(FocusTarget.TITLE) },
    {
      keys: ["n"],
      description: "Write notes",
      group: ShortcutGroup.GENERAL,
      run: () => requestFocus(FocusTarget.NOTES)
    }
  ])
  if (query.isPending) return undefined
  if (query.isError) {
    return (
      <p className={styles.problem} role="alert" data-testid={eventPageTestIds.error}>
        {problemMessage(query.error)}
      </p>
    )
  }
  const event = query.data
  const change = (eventChange: EventChange): void => void service.change(event, eventChange)
  return (
    <article className={styles.page} aria-labelledby="event-heading" data-testid={eventPageTestIds.page}>
      <div className={styles.bar}>
        <nav className={styles.crumbs} aria-label="Breadcrumb">
          <Link href={TODAY_PATH} className={styles.crumb}>
            <Sun size={14} aria-hidden /> Today
          </Link>
          <ChevronRight size={14} className={styles.separator} aria-hidden />
          <span className={styles.here}>
            <CalendarDays size={14} aria-hidden /> Event
          </span>
          <ChevronRight size={14} className={styles.separator} aria-hidden />
          <span className={styles.ref} data-testid={eventPageTestIds.ref}>
            {event.ref}
          </span>
        </nav>
        <EventMenu event={event} change={change} />
      </div>
      <h1 id="event-heading" className={styles.visuallyHidden}>
        {event.title}
      </h1>
      {event.deletedAt && (
        <p className={styles.deleted} data-testid={eventPageTestIds.deleted}>
          This event is deleted.
          <button
            type="button"
            onClick={() => change({ type: EventChangeType.RESTORE })}
            data-testid={eventPageTestIds.restore}
            data-track="EventPage.restore"
          >
            <RotateCcw size={14} aria-hidden /> Restore
          </button>
        </p>
      )}
      <TitleField
        key={event.title}
        title={event.title}
        rename={(title) => change({ type: EventChangeType.UPDATE, request: { set: { title } } })}
      />
      <EventProperties event={event} domains={domains.data ?? []} change={change} />
      {problem !== undefined && (
        <p className={styles.problem} role="alert" data-testid={eventPageTestIds.problem}>
          {problem}
        </p>
      )}
      <NotesEditor
        key={event.id}
        notes={event.notes}
        save={(notes) => change({ type: EventChangeType.UPDATE, request: { set: { notes } } })}
      />
      <EventTimeline event={event} domains={domains.data ?? []} change={change} />
    </article>
  )
}
