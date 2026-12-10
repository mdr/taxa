import { ExternalLink } from "lucide-react"
import styles from "./LinkBar.module.css"
import { linkBarTestIds } from "./LinkBarTestIds.ts"
import { isWebAddress } from "./link-address.ts"
import { EDIT_KEYS, OPEN_KEYS } from "./link-keys.ts"
import type { Ref } from "react"

const keepFocus = (event: { preventDefault: () => void }): void => event.preventDefault()

interface LinkBarProps {
  href: string
  onEdit: () => void
  onRemove: () => void
  /** For whoever shows it to place it, under the link. */
  ref?: Ref<HTMLDivElement>
}

/** Under a link while the cursor is on it: where it goes, and changing or removing it. */
export const LinkBar = ({ href, onEdit, onRemove, ref }: LinkBarProps) => (
  <div ref={ref} className={styles.bar} role="group" aria-label="Link" data-testid={linkBarTestIds.bar}>
    <a
      className={styles.open}
      href={href}
      target={isWebAddress(href) ? "_blank" : undefined}
      rel="noopener noreferrer"
      onMouseDown={keepFocus}
      title={`Open (${OPEN_KEYS})`}
      data-testid={linkBarTestIds.open}
    >
      <ExternalLink size={13} aria-hidden />
      {href}
    </a>
    {/* Clicked without taking focus from the notes, whose cursor says which link. */}
    <button
      type="button"
      className={styles.action}
      onMouseDown={keepFocus}
      onClick={onEdit}
      title={`Edit link (${EDIT_KEYS})`}
      data-testid={linkBarTestIds.edit}
      data-track="LinkBar.edit"
    >
      Edit
    </button>
    <button
      type="button"
      className={styles.action}
      onMouseDown={keepFocus}
      onClick={onRemove}
      data-testid={linkBarTestIds.remove}
      data-track="LinkBar.remove"
    >
      Remove
    </button>
  </div>
)
