import { activityParts } from "@taxa/shared/activity/activity-text"
import { realClock } from "@taxa/shared/clock"
import type { Domain } from "@taxa/shared/domains/domain"
import type { Event } from "@taxa/shared/events/event"
import { Bot } from "lucide-react"
import styles from "./EventTimeline.module.css"
import { eventTimelineTestIds } from "./EventTimelineTestIds.ts"
import { EventChangeType, type EventChange } from "./event-page-service.ts"
import { undoableVersions } from "./timeline-undo.ts"
import { useEventActivity } from "../event-queries.ts"
import { browserTimeZone } from "../../dates/browser-time-zone.ts"
import { relativeTime } from "../../dates/relative-time.ts"
import { useToday } from "../../dates/use-today.ts"

interface EventTimelineProps {
  event: Event
  domains: readonly Domain[]
  change: (change: EventChange) => void
}

/**
 * Every change to the event, oldest first, with who made it. An edit can be
 * undone from here, whoever made it, and an undo undone to redo it; if what
 * it changed has changed since, the page says so.
 */
export const EventTimeline = ({ event, domains, change }: EventTimelineProps) => {
  const activity = useEventActivity(event.id).data ?? []
  const today = useToday()
  const undoable = undoableVersions(activity, event.deletedAt !== undefined)
  const domainName = (id: string): string | undefined => domains.find((domain) => domain.id === id)?.name
  return (
    <section className={styles.timeline} aria-labelledby="event-timeline-heading">
      <h2 id="event-timeline-heading" className={styles.heading}>
        Timeline
      </h2>
      <ol className={styles.entries}>
        {activity.map((entry) => {
          const { actor, action } = activityParts(entry, { today, domainName })
          return (
            <li key={entry.sequence} className={styles.entry} data-testid={eventTimelineTestIds.entry}>
              <span className={styles.avatar} aria-hidden>
                {entry.actor.agent ? <Bot size={12} /> : actor.charAt(0)}
              </span>
              <span className={styles.text} data-testid={eventTimelineTestIds.text}>
                <span className={styles.actor}>{actor}</span> {action}
              </span>
              {undoable.has(entry.version) && (
                <button
                  type="button"
                  className={styles.undo}
                  onClick={() => change({ type: EventChangeType.UNDO, version: entry.version })}
                  aria-label={`Undo: ${actor} ${action}`}
                  data-testid={eventTimelineTestIds.undo}
                  data-track="EventTimeline.undo"
                >
                  Undo
                </button>
              )}
              <time className={styles.when} dateTime={entry.at} title={new Date(entry.at).toLocaleString()}>
                {relativeTime(Date.parse(entry.at), realClock.now(), browserTimeZone())}
              </time>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
