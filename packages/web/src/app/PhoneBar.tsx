import { Menu } from "lucide-react"
import styles from "./PhoneBar.module.css"
import { phoneBarTestIds } from "./PhoneBarTestIds.ts"
import { TaxaLogo } from "./TaxaLogo.tsx"

/** On a phone, across the top: the lists, folded away behind a button, which slide in over the page. */
export const PhoneBar = ({ listsOpen, onOpenLists }: { listsOpen: boolean; onOpenLists: () => void }) => (
  <header className={styles.bar}>
    <button
      type="button"
      className={styles.lists}
      aria-label="Lists"
      aria-expanded={listsOpen}
      aria-controls="lists"
      onClick={onOpenLists}
      data-testid={phoneBarTestIds.lists}
      data-track={phoneBarTestIds.lists}
    >
      <Menu size={20} aria-hidden />
    </button>
    <span className={styles.brand}>
      <TaxaLogo size={20} />
      Taxa
    </span>
  </header>
)

/** Behind the lists while they're open on a phone: a tap on the page closes them. */
export const ListsScrim = ({ onClose }: { onClose: () => void }) => (
  <button
    type="button"
    className={styles.scrim}
    aria-label="Close lists"
    onClick={onClose}
    data-testid={phoneBarTestIds.closeLists}
    data-track={phoneBarTestIds.closeLists}
  />
)
