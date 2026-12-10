export enum PlaceLinkKind {
  /** A web address in the place, such as a link to join a call. */
  WEB = "WEB",
  /** A Google Maps search for the place. */
  MAP = "MAP"
}

export interface PlaceLink {
  kind: PlaceLinkKind
  href: string
}

const MAPS_SEARCH = "https://www.google.com/maps/search/?api=1&query="

/** The longest Maps URL Google takes. */
const LONGEST_MAPS_URL = 2048

/** A word that's a web address, with its scheme said: `https://zoom.us/j/1`, not `zoom.us`. */
const webAddressIn = (place: string): string | undefined => {
  for (const word of place.split(/\s+/)) {
    if (!/^https?:\/\//i.test(word)) continue
    const address = word.replace(/[.,;)]+$/, "")
    try {
      new URL(address)
      return address
    } catch {
      // Not one after all: look on.
    }
  }
  return undefined
}

/**
 * Where an event's place links to: the web address it has in it, if any,
 * otherwise a Google Maps search for it, whatever it says. Nothing for one
 * too long for Maps to take.
 */
export const placeLink = (place: string): PlaceLink | undefined => {
  const web = webAddressIn(place)
  if (web !== undefined) return { kind: PlaceLinkKind.WEB, href: web }
  const href = MAPS_SEARCH + encodeURIComponent(place.trim())
  return href.length > LONGEST_MAPS_URL ? undefined : { kind: PlaceLinkKind.MAP, href }
}
