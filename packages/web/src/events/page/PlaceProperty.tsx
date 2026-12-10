import { placeLink, PlaceLinkKind } from "@taxa/shared/events/place-link"
import { ExternalLink, MapPin } from "lucide-react"
import { useState } from "react"
import styles from "./PlaceProperty.module.css"
import { placePropertyTestIds } from "./PlacePropertyTestIds.ts"
import { PropertyForm } from "./PropertyForm.tsx"
import { Field } from "../form/Field.tsx"
import { Popover, PopoverLook } from "../../ui/Popover.tsx"

/** The place being typed: saved as it is, or cleared if it's left empty. */
const PlaceEditor = ({ place, save }: { place: string | undefined; save: (place: string | undefined) => void }) => {
  const [typed, setTyped] = useState(place ?? "")
  return (
    <PropertyForm
      track="PlaceProperty"
      save={() => save(typed.trim() || undefined)}
      clear={place === undefined ? undefined : () => save(undefined)}
    >
      <Field label="Where">
        <input
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="An address, a room, a link to join"
          data-testid={placePropertyTestIds.typed}
          data-track="PlaceProperty.typed"
        />
      </Field>
    </PropertyForm>
  )
}

/** Out from the place: to Google Maps, or to the web address it has in it, such as a link to join. */
const PlaceLinkOut = ({ place }: { place: string }) => {
  const link = placeLink(place)
  if (!link) return undefined
  const map = link.kind === PlaceLinkKind.MAP
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      className={styles.link}
      aria-label={map ? "Map (Google Maps)" : undefined}
      title={map ? "Open in Google Maps" : link.href}
      data-testid={placePropertyTestIds.link}
      data-track="PlaceProperty.link"
    >
      <ExternalLink size={13} aria-hidden />
      {map ? "Map" : "Open link"}
    </a>
  )
}

/** Where an event is, to set, change or clear; and beside it, a way out to the map or the link. */
export const PlaceProperty = ({
  place,
  onChange
}: {
  place: string | undefined
  onChange: (place: string | undefined) => void
}) => (
  <>
    <Popover
      label="Where"
      look={place === undefined ? PopoverLook.EMPTY_CHIP : PopoverLook.CHIP}
      testId={placePropertyTestIds.place}
      track="PlaceProperty.place"
      value={place ?? ""}
      shortcut={{ key: "l", description: "Say where it is" }}
      trigger={
        <>
          <MapPin size={15} aria-hidden />
          <span className={styles.place}>{place ?? "Where"}</span>
        </>
      }
    >
      {(close) => (
        <PlaceEditor
          place={place}
          save={(next) => {
            close()
            if (next !== place) onChange(next)
          }}
        />
      )}
    </Popover>
    {place !== undefined && <PlaceLinkOut place={place} />}
  </>
)
