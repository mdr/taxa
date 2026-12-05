import type { UserId } from "@taxa/shared/ids"

/**
 * That something has changed, and who can see it. Kept small and plain JSON,
 * so it can pass between servers as text, as Postgres's NOTIFY carries it.
 */
export interface Change {
  /** Everyone who can see what changed, who should hear of it. */
  audience: UserId[]
  /** The change log's head after it. */
  head: number
}

type ChangeListener = (change: Change) => void

/**
 * How the server tells of changes and hears of them: each change made through
 * the API is announced, and each browser following changes listens. With one
 * server, it's this process passing them round; servers sharing a database
 * would use one over Postgres's LISTEN/NOTIFY instead, hearing each other's
 * too, and nothing else would change.
 */
export interface ChangeFeed {
  /** Tells every listener, on every server, once the change is made. */
  announce: (change: Change) => Promise<void>
  /** Hears every change announced from now on; what it returns stops it. */
  listen: (listener: ChangeListener) => () => void
}

/** Changes told only to listeners in this process: all there are, while there's one server. */
export const inProcessChangeFeed = (): ChangeFeed => {
  const listeners = new Set<ChangeListener>()
  return {
    announce: (change) => {
      for (const listener of [...listeners]) listener(change)
      return Promise.resolve()
    },
    listen: (listener) => {
      // Its own entry, so listening twice with one function is two listeners.
      const entry: ChangeListener = (change) => listener(change)
      listeners.add(entry)
      return () => {
        listeners.delete(entry)
      }
    }
  }
}
