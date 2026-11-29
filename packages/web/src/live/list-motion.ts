import { useLayoutEffect, useRef } from "react"
import { NO_CHANGES, type RemoteChanges } from "./remote-changes.ts"
import { reducedMotion, tint } from "./tint.ts"

/** Each item of a list that moves, by its id: `data-motion-id`. */
const ITEM = "[data-motion-id]"
const MOVE_MS = 250
const LEAVE_MS = 180

/**
 * Where an item is in its list, from the list's top: the list is positioned,
 * so it's the item's offset parent. Offsets leave out transforms, so an item
 * still gliding is placed where it's going, not where it is on screen; and
 * scrolling the page doesn't change them.
 */
interface Place {
  top: number
  left: number
  width: number
}

const placeOf = (item: HTMLElement): Place => ({ top: item.offsetTop, left: item.offsetLeft, width: item.offsetWidth })

const itemsIn = (list: Element): Map<string, HTMLElement> =>
  new Map(
    [...list.querySelectorAll<HTMLElement>(ITEM)].flatMap((item) =>
      item.dataset["motionId"] === undefined ? [] : [[item.dataset["motionId"], item] as const]
    )
  )

/** What's left of an item gone, fading where it was as the rest close over it; seen by no one but the eye. */
const fadeAway = (list: HTMLElement, item: HTMLElement, place: Place): void => {
  const ghost = item.cloneNode(true) as HTMLElement
  for (const marked of [ghost, ...ghost.querySelectorAll("[data-testid], [id]")]) {
    marked.removeAttribute("data-testid")
    marked.removeAttribute("id")
  }
  ghost.removeAttribute("data-motion-id")
  ghost.setAttribute("aria-hidden", "true")
  ghost.inert = true
  Object.assign(ghost.style, {
    position: "absolute",
    top: `${place.top}px`,
    left: `${place.left}px`,
    width: `${place.width}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: "0"
  })
  list.append(ghost)
  ghost
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE_MS, easing: "ease-out" })
    .finished.finally(() => ghost.remove())
    .catch(() => ghost.remove())
}

const move = (
  list: HTMLElement,
  items: ReadonlyMap<string, HTMLElement>,
  before: ReadonlyMap<string, Place>,
  gone: ReadonlyMap<string, HTMLElement>,
  changes: RemoteChanges
): void => {
  for (const [id, item] of items) {
    if (changes.added.has(id)) {
      item.animate(
        [
          { opacity: 0, transform: "translateY(-0.4rem)" },
          { opacity: 1, transform: "none" }
        ],
        {
          duration: MOVE_MS,
          easing: "ease-out"
        }
      )
      continue
    }
    const was = before.get(id)
    const by = was && was.top - placeOf(item).top
    // From where it was to where it is: it glides, rather than jumping.
    if (by !== undefined && Math.abs(by) > 1)
      item.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], {
        duration: MOVE_MS,
        easing: "ease-out"
      })
  }
  for (const id of changes.removed) {
    const item = gone.get(id)
    const place = before.get(id)
    if (item && place) fadeAway(list, item, place)
  }
}

/**
 * Points out what changed elsewhere in a list: what's new or changed is
 * tinted for a moment, what's new fades in, what's gone fades out, and the
 * rest glide to their new places. Only the tint, with less motion asked for.
 * The list's items say which they are by `data-motion-id`, and it's
 * positioned, for what's gone to fade where it was.
 */
export const useListMotion = (list: () => HTMLElement | undefined, changes: RemoteChanges): void => {
  const places = useRef<ReadonlyMap<string, Place>>(new Map())
  const shown = useRef<ReadonlyMap<string, HTMLElement>>(new Map())
  useLayoutEffect(() => {
    const element = list()
    if (!element) return
    const items = itemsIn(element)
    if (changes !== NO_CHANGES) {
      for (const id of [...changes.added, ...changes.changed]) {
        const item = items.get(id)
        if (item) tint(item)
      }
      if (!reducedMotion()) move(element, items, places.current, shown.current, changes)
    }
    places.current = new Map([...items].map(([id, item]) => [id, placeOf(item)]))
    shown.current = items
  })
}
