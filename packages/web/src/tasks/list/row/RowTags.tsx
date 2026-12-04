import { Link } from "wouter"
import { tagPath } from "../../../tags/tag-paths.ts"
import styles from "./TaskRow.module.css"

/** A task's tags as quiet text, each linking to its list. */
export const RowTags = ({
  names,
  className,
  testId
}: {
  names: readonly string[]
  className: string | undefined
  testId: string
}) =>
  names.length > 0 && (
    <span className={className} data-testid={testId}>
      {names.map((name) => (
        <Link key={name} href={tagPath(name)} className={styles.tag}>
          #{name}
        </Link>
      ))}
    </span>
  )
