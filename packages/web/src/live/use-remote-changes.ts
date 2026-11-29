import { useLayoutEffect, useRef } from "react"
import { ownChanges } from "../tasks/changes/own-changes.ts"
import {
  NO_CHANGES,
  remoteChanges,
  shownOf,
  type Ownership,
  type RemoteChanges,
  type Shown,
  type Tracked
} from "./remote-changes.ts"

/**
 * What's changed in what's shown since it was last shown, made elsewhere:
 * the same NO_CHANGES whenever nothing has, so effects run only when
 * something did. Shown anew, as when the scope changes (another list, another
 * search), nothing has changed: it's just there.
 */
export const useRemoteChanges = (
  scope: string,
  items: readonly Tracked[] | undefined,
  own: Ownership = ownChanges
): RemoteChanges => {
  const seen = useRef<{ scope: string; shown: Shown } | undefined>(undefined)
  const before = seen.current?.scope === scope ? seen.current.shown : undefined
  const changes = items ? remoteChanges(before, items, own) : NO_CHANGES
  useLayoutEffect(() => {
    if (items) seen.current = { scope, shown: shownOf(items) }
  })
  return changes
}
