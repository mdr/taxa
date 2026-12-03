import type { Domain } from "@taxa/shared/domains/domain"
import { ClearableEventField, Firmness, type Event } from "@taxa/shared/events/event"
import { FIRMNESS_TEXT } from "@taxa/shared/events/event-text"
import { actorText } from "@taxa/shared/identity/actor-text"
import styles from "./EventProperties.module.css"
import { eventPropertiesTestIds } from "./EventPropertiesTestIds.ts"
import { EventChangeType, type EventChange } from "./event-page-service.ts"
import { PlaceProperty } from "./PlaceProperty.tsx"
import { WhenProperty } from "./WhenProperty.tsx"
import { useToday } from "../../dates/use-today.ts"
import { DomainBadge } from "../../domains/DomainBadge.tsx"
import { isWebAddress } from "../../notes/link-address.ts"
import { ChoiceProperty } from "../../tasks/detail/properties/ChoiceProperty.tsx"
import { capitalised } from "../../ui/capitalised.ts"

/** What each firmness means, beside it. */
const FIRMNESS_HINT: Record<Firmness, string> = {
  [Firmness.FIRM]: "you're committed",
  [Firmness.LOOSE]: "good to know, not a commitment"
}

/** What the button beside a firmness makes it instead. */
const OTHER_FIRMNESS: Record<Firmness, { firmness: Firmness; text: string }> = {
  [Firmness.FIRM]: { firmness: Firmness.LOOSE, text: "Might happen" },
  [Firmness.LOOSE]: { firmness: Firmness.FIRM, text: "Make firm" }
}

interface EventPropertiesProps {
  event: Event
  domains: readonly Domain[]
  change: (change: EventChange) => void
}

/** When and where an event is, whose it is and how firm, each changed in place; and where it came from. */
export const EventProperties = ({ event, domains, change }: EventPropertiesProps) => {
  const today = useToday()
  const domain = domains.find(({ id }) => id === event.domainId)
  const other = OTHER_FIRMNESS[event.firmness]
  return (
    <div className={styles.properties}>
      <WhenProperty
        when={event.when}
        today={today}
        onChange={(when) => change({ type: EventChangeType.UPDATE, request: { set: { when } } })}
      />
      <PlaceProperty
        place={event.place}
        onChange={(place) =>
          change({
            type: EventChangeType.UPDATE,
            request: place === undefined ? { clear: [ClearableEventField.PLACE] } : { set: { place } }
          })
        }
      />
      {domains.length > 1 && domain && (
        <ChoiceProperty
          label="Domain"
          testId={eventPropertiesTestIds.domain}
          value={domain.id}
          trigger={
            <>
              <DomainBadge prefix={domain.prefix} />
              {domain.name}
            </>
          }
          options={domains.map(({ id, name, prefix }) => ({
            value: id,
            label: name,
            icon: <DomainBadge prefix={prefix} />
          }))}
          onChoose={(id) => change({ type: EventChangeType.UPDATE, request: { set: { domain: id } } })}
        />
      )}
      <p className={styles.firmness}>
        <span className={styles.state} data-firmness={event.firmness} data-testid={eventPropertiesTestIds.firmness}>
          {capitalised(FIRMNESS_TEXT[event.firmness])}
        </span>
        {FIRMNESS_HINT[event.firmness]}
        <button
          type="button"
          className={styles.toggle}
          onClick={() => change({ type: EventChangeType.UPDATE, request: { set: { firmness: other.firmness } } })}
          data-testid={eventPropertiesTestIds.toggleFirmness}
          data-track="EventProperties.toggleFirmness"
        >
          {other.text}
        </button>
      </p>
      <dl className={styles.facts}>
        {event.source !== undefined && (
          <div className={styles.fact}>
            <dt>From</dt>
            <dd data-testid={eventPropertiesTestIds.source}>
              {isWebAddress(event.source) ? (
                <a href={event.source} target="_blank" rel="noreferrer">
                  {event.source}
                </a>
              ) : (
                event.source
              )}
            </dd>
          </div>
        )}
        <div className={styles.fact}>
          <dt>Added by</dt>
          <dd data-testid={eventPropertiesTestIds.addedBy}>{actorText(event.addedBy)}</dd>
        </div>
      </dl>
    </div>
  )
}
