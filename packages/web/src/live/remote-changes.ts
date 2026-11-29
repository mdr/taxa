/** Something shown that has versions: a task, a comment, a change in a timeline. */
export interface Tracked {
  id: string
  version: number
  /** What its versions are of, when not itself: a timeline's change, of its task. */
  of?: string
}

/** Which of what's shown were made elsewhere, as an agent, another person or another tab made them. */
export interface Ownership {
  made: (id: string, version: number) => boolean
  madeSince: (id: string, version: number) => boolean
}

/** What changed in what's shown, made elsewhere, by id. */
export interface RemoteChanges {
  added: ReadonlySet<string>
  changed: ReadonlySet<string>
  removed: ReadonlySet<string>
}

export const NO_CHANGES: RemoteChanges = { added: new Set(), changed: new Set(), removed: new Set() }

/** What was shown, by id, to compare what's shown next with. */
export type Shown = ReadonlyMap<string, Tracked>

export const shownOf = (items: readonly Tracked[]): Shown => new Map(items.map((item) => [item.id, item]))

/**
 * What changed between what was shown and what is, that this page didn't
 * make itself. Nothing, if nothing was shown before: what's first shown is
 * just there.
 */
export const remoteChanges = (before: Shown | undefined, after: readonly Tracked[], own: Ownership): RemoteChanges => {
  if (!before) return NO_CHANGES
  const added = new Set<string>()
  const changed = new Set<string>()
  for (const item of after) {
    const was = before.get(item.id)
    const elsewhere = !own.made(item.of ?? item.id, item.version)
    if (!was) {
      if (elsewhere) added.add(item.id)
    } else if (item.version > was.version && elsewhere) changed.add(item.id)
  }
  const now = new Set(after.map(({ id }) => id))
  const removed = new Set(
    [...before.values()]
      .filter(({ id, of, version }) => !now.has(id) && !own.madeSince(of ?? id, version))
      .map(({ id }) => id)
  )
  return added.size + changed.size + removed.size === 0 ? NO_CHANGES : { added, changed, removed }
}
