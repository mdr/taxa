import { addDays, type IsoDate } from "@taxa/shared/dates/plain-date"
import { Firmness, WhenKind, type Event } from "@taxa/shared/events/event"
import { FIRMNESS_TEXT, timeOfDayText } from "@taxa/shared/events/event-text"
import { CalendarDays } from "lucide-react"
import { Link } from "wouter"
import styles from "./TodayEvents.module.css"
import { todayEventsTestIds } from "./TodayEventsTestIds.ts"
import { useEvents } from "./event-queries.ts"
import { eventPath } from "./page/event-path.ts"
import { DAYS_AHEAD, daysAhead, eventDetail, todaysEvents } from "./today-events.ts"
import { useToday } from "../dates/use-today.ts"
import { useTasks } from "../tasks/task-queries.ts"

const EventRow = ({ event, today }: { event: Event; today: IsoDate }) => {
  const detail = eventDetail(event, today)
  const loose = event.firmness === Firmness.LOOSE
  return (
    <li
      className={styles.event}
      data-firmness={event.firmness}
      data-kind={event.when.kind}
      data-testid={todayEventsTestIds.event}
    >
      <span className={styles.when} data-testid={todayEventsTestIds.when}>
        {event.when.kind === WhenKind.DAYS && <CalendarDays size={14} aria-hidden />}
        {timeOfDayText(event.when)}
      </span>
      <span className={styles.what}>
        <span className={styles.title} data-testid={todayEventsTestIds.title}>
          <Link href={eventPath(event.id)} className={styles.link} data-testid={todayEventsTestIds.link}>
            {event.title}
          </Link>
          {loose && " "}
          {loose && <span className={styles.loose}>{FIRMNESS_TEXT[Firmness.LOOSE]}</span>}
        </span>
        {detail !== "" && (
          <span className={styles.detail} data-testid={todayEventsTestIds.detail}>
            {detail}
          </span>
        )}
      </span>
    </li>
  )
}

/** At the top of Today: the next few days in brief, then what's happening today. */
export const TodayEvents = () => {
  const today = useToday()
  const events = useEvents(today, addDays(today, DAYS_AHEAD)).data ?? []
  const due = useTasks({ due: "true" }).data ?? []
  const happening = todaysEvents(events, today)
  const ahead = daysAhead(events, due, today)
  return (
    <>
      {ahead.length > 0 && (
        <section className={styles.ahead} aria-label="Coming up" data-testid={todayEventsTestIds.ahead}>
          <span className={styles.aheadLabel}>Ahead</span>
          {ahead.map(({ date, weekday, items }) => (
            <span key={date} className={styles.aheadDay} data-testid={todayEventsTestIds.aheadDay}>
              <b>{weekday}</b>{" "}
              {items.map(({ text, due: isDue, eventId }, index) => (
                <span key={eventId ?? text} className={isDue ? styles.due : styles.aheadItem}>
                  {index > 0 && " · "}
                  {eventId === undefined ? (
                    text
                  ) : (
                    <Link href={eventPath(eventId)} className={styles.link} data-testid={todayEventsTestIds.link}>
                      {text}
                    </Link>
                  )}
                </span>
              ))}
            </span>
          ))}
        </section>
      )}
      {happening.length > 0 && (
        <section className={styles.happening} aria-labelledby="happening-heading">
          <h2 id="happening-heading" className={styles.heading}>
            Happening today
          </h2>
          <ul className={styles.events} data-testid={todayEventsTestIds.happening}>
            {happening.map((event) => (
              <EventRow key={event.id} event={event} today={today} />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
