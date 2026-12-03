import { MapPin } from "lucide-react"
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

/** Where an event is, to set, change or clear. */
export const PlaceProperty = ({
  place,
  onChange
}: {
  place: string | undefined
  onChange: (place: string | undefined) => void
}) => (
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
)
