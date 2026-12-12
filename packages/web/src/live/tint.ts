/** Marks an element changed elsewhere, for a moment: global.css gives it a tint that fades. */
const REMOTE_ATTRIBUTE = "data-remote"
/** The tint's animation, in global.css. */
const TINT = "remote-tint"

export const tint = (element: Element): void => {
  element.removeAttribute(REMOTE_ATTRIBUTE)
  // Taken out, laid out and put back, the tint starts again, as for a second change soon after the first.
  element.getBoundingClientRect()
  element.setAttribute(REMOTE_ATTRIBUTE, "")
  // Its own tint's end, not one of what's inside it, as a tick's glow.
  const ended = (event: Event): void => {
    if (event.target !== element || (event as AnimationEvent).animationName !== TINT) return
    element.removeAttribute(REMOTE_ATTRIBUTE)
    element.removeEventListener("animationend", ended)
  }
  element.addEventListener("animationend", ended)
}

/** Whether to move things at all, or only tint them. */
export const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches
