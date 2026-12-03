import type { ReactNode } from "react"
import styles from "./Field.module.css"

/** A field of an event's form, under its label. */
export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className={styles.field}>
    <span className={styles.label}>{label}</span>
    {children}
  </label>
)
