import type { DayMark } from "../history-layout.ts"
import styles from "./HistoryMark.module.css"

export enum MarkSize {
  SMALL = "SMALL",
  MEDIUM = "MEDIUM"
}

/** What became of a day or a time it came round, by its look alone: whatever holds it says it in words. */
export const HistoryMark = ({ mark, size }: { mark: DayMark; size: MarkSize }) => (
  <span className={styles.mark} data-mark={mark} data-size={size} aria-hidden />
)
