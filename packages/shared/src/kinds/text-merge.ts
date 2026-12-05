/** Text merged three ways, and whether both sides changed the same part, so the later's version of it was kept. */
export interface MergedText {
  text: string
  overlapped: boolean
}

/**
 * Markdown's blocks, split at each blank line: paragraphs, list items set
 * apart, headings. Joined again with one, they give back the text exactly,
 * extra blank lines (in a code block, say) included.
 */
const blocksOf = (text: string): string[] => (text === "" ? [] : text.split("\n\n"))

/** Index pairs of the longest run of blocks two lists share, in order. */
const commonPairs = (a: readonly string[], b: readonly string[]): [number, number][] => {
  const lengths = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lengths[i]![j] = a[i] === b[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!)
  const pairs: [number, number][] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.push([i, j])
      i++
      j++
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++
    else j++
  }
  return pairs
}

interface Span {
  start: number
  end: number
}

/** A stretch of the base one side replaced: blocks `start` to `end` (not included), now `blocks`. */
interface Hunk {
  start: number
  end: number
  blocks: readonly string[]
  ours: boolean
}

/** Where a side differs from the base, stretch by stretch. */
const hunksOf = (base: readonly string[], side: readonly string[], ours: boolean): Hunk[] => {
  const hunks: Hunk[] = []
  let last: [number, number] = [-1, -1]
  for (const pair of [...commonPairs(base, side), [base.length, side.length] as [number, number]]) {
    if (pair[0] > last[0] + 1 || pair[1] > last[1] + 1)
      hunks.push({ start: last[0] + 1, end: pair[0], blocks: side.slice(last[1] + 1, pair[1]), ours })
    last = pair
  }
  return hunks
}

const inserts = ({ start, end }: Span): boolean => start === end

/**
 * Whether a hunk touches the same stretch of the base as the span so far:
 * two insertions at one point do; an insertion and a replaced stretch only
 * if it falls inside it, not at either edge.
 */
const overlap = (a: Hunk, span: Span): boolean => {
  if (inserts(a) && inserts(span)) return a.start === span.start
  if (inserts(a)) return span.start < a.start && a.start < span.end
  if (inserts(span)) return a.start < span.start && span.start < a.end
  return a.start < span.end && span.start < a.end
}

const same = (a: Hunk, b: Hunk): boolean =>
  a.start === b.start && a.end === b.end && a.blocks.join("\n\n") === b.blocks.join("\n\n")

/** The hunks from `index` that overlap one another, as one stretch of the base. */
const groupFrom = (hunks: readonly Hunk[], index: number): { group: Hunk[]; span: Span } => {
  const group = [hunks[index]!]
  const span = { start: hunks[index]!.start, end: hunks[index]!.end }
  for (let next = index + 1; next < hunks.length && overlap(hunks[next]!, span); next++) {
    group.push(hunks[next]!)
    span.end = Math.max(span.end, hunks[next]!.end)
  }
  return { group, span }
}

/** One side's version of a stretch of the base: its hunks applied, the base between them. */
const sideOver = (base: readonly string[], hunks: readonly Hunk[], span: Span): string[] => {
  const blocks: string[] = []
  let from = span.start
  for (const hunk of hunks) {
    blocks.push(...base.slice(from, hunk.start), ...hunk.blocks)
    from = hunk.end
  }
  return [...blocks, ...base.slice(from, span.end)]
}

/**
 * A stretch both changed, merged paragraph by paragraph where neither side
 * added or removed any: each takes whichever side changed it, and ours where
 * both did. Undefined if the paragraphs don't line up.
 */
const byParagraph = (
  base: readonly string[],
  group: readonly Hunk[],
  span: Span
): (MergedText & { blocks: string[] }) | undefined => {
  const original = base.slice(span.start, span.end)
  const theirs = sideOver(
    base,
    group.filter(({ ours }) => !ours),
    span
  )
  const ours = sideOver(
    base,
    group.filter(({ ours: mine }) => mine),
    span
  )
  if (theirs.length !== original.length || ours.length !== original.length) return undefined
  let overlapped = false
  const blocks = original.map((was, index) => {
    const [their, our] = [theirs[index]!, ours[index]!]
    if (our === was) return their
    if (their !== was && their !== our) overlapped = true
    return our
  })
  return { blocks, text: "", overlapped }
}

/** A stretch both changed differently: ours over the whole of it, the base where ours left it. */
const oursOver = (base: readonly string[], group: readonly Hunk[], span: Span): string[] => {
  const blocks: string[] = []
  let from = span.start
  for (const hunk of group.filter(({ ours }) => ours)) {
    blocks.push(...base.slice(from, hunk.start), ...hunk.blocks)
    from = hunk.end
  }
  return [...blocks, ...base.slice(from, span.end)]
}

/** A stretch merged: one side's change, or both sides' if they agree; else ours, and it overlapped. */
const resolved = (base: readonly string[], group: readonly Hunk[], span: Span): MergedText & { blocks: string[] } => {
  // Both added something at the same place: both kept, theirs first, once if the same.
  if (group.every(inserts)) {
    const blocks = [...new Set(group.map(({ blocks: added }) => added.join("\n\n")))]
    return { blocks, text: "", overlapped: false }
  }
  if (new Set(group.map(({ ours }) => ours)).size === 1)
    return { blocks: group.flatMap(({ blocks }) => blocks), text: "", overlapped: false }
  if (group.length === 2 && same(group[0]!, group[1]!))
    return { blocks: [...group[0]!.blocks], text: "", overlapped: false }
  return byParagraph(base, group, span) ?? { blocks: oursOver(base, group, span), text: "", overlapped: true }
}

/**
 * Merges what's there now (`theirs`) and what's arriving (`ours`), both
 * changed from `base`, by block: changes to different blocks are both kept;
 * where both changed the same stretch differently, ours is kept there. Never
 * writes conflict markers.
 */
export const mergeText = (base: string, theirs: string, ours: string): MergedText => {
  if (ours === base || ours === theirs) return { text: theirs, overlapped: false }
  if (theirs === base) return { text: ours, overlapped: false }
  const b = blocksOf(base)
  const hunks = [...hunksOf(b, blocksOf(theirs), false), ...hunksOf(b, blocksOf(ours), true)].sort(
    (x, y) => x.start - y.start || x.end - y.end
  )
  const merged: string[] = []
  let overlapped = false
  let at = 0
  for (let index = 0; index < hunks.length;) {
    const { group, span } = groupFrom(hunks, index)
    const stretch = resolved(b, group, span)
    merged.push(...b.slice(at, span.start), ...stretch.blocks)
    overlapped ||= stretch.overlapped
    at = span.end
    index += group.length
  }
  merged.push(...b.slice(at))
  return { text: merged.join("\n\n"), overlapped }
}
