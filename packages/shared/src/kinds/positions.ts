import { z } from "zod"
import { flavoured, type Flavour } from "../units.ts"

/**
 * Where an item sits in a `LIST`: a key that sorts as text, so moving one
 * item changes only its own key. Digits of base 62, in ASCII order, never
 * ending in the lowest, so there's always room before any key.
 */
export type Position = Flavour<string, "Position">

export const PositionSchema = flavoured<Position>(z.string().regex(/^[0-9A-Za-z]*[1-9A-Za-z]$/))

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
const BASE = DIGITS.length

/** Keys longer than this are respaced: inserting at one place again and again makes them grow. */
const LONGEST = 24

const digitOf = (key: string, at: number): number => (at < key.length ? DIGITS.indexOf(key[at]!) : 0)

/** A key between two: `low` (empty for the start) and `high` (undefined for the end). */
const between = (low: string, high: string | undefined): string => {
  if (high !== undefined) {
    let shared = 0
    while (shared < high.length && digitOf(low, shared) === digitOf(high, shared)) shared++
    if (shared > 0) return high.slice(0, shared) + between(low.slice(shared), high.slice(shared))
  }
  const from = digitOf(low, 0)
  const to = high === undefined ? BASE : digitOf(high, 0)
  // At the end, a step on; at the start, a step back; otherwise halfway: so adding to either end keeps keys short.
  if (to - from > 1) return DIGITS[high === undefined ? from + 1 : low === "" ? to - 1 : Math.floor((from + to) / 2)]!
  if (high !== undefined && high.length > 1) return high.slice(0, 1)
  return DIGITS[from]! + between(low.slice(1), undefined)
}

/** A position after `before` and before `after`; either may be missing, for the start or the end of the list. */
export const positionBetween = (before: Position | undefined, after: Position | undefined): Position => {
  if (before !== undefined && after !== undefined && before >= after)
    throw new Error(`no position between ${before} and ${after}`)
  return between(before ?? "", after)
}

/** Evenly spaced positions for a list of so many items, first to last; the migrations give stored lists the same. */
export const spacedPositions = (count: number): Position[] =>
  Array.from(
    { length: count },
    (_, index) => DIGITS[1 + Math.floor(index / (BASE - 1))]! + DIGITS[1 + (index % (BASE - 1))]!
  )

/** An item of a `LIST`: its id, made by whoever adds it, and its place. */
export interface Positioned {
  id: string
  position: Position
}

/** A list in order: by position, and two at the same position (inserted at one place at once) by id. */
export const inListOrder = <Item extends Positioned>(items: readonly Item[]): Item[] =>
  [...items].sort((a, b) => (a.position === b.position ? (a.id < b.id ? -1 : 1) : a.position < b.position ? -1 : 1))

/**
 * Where an item goes after `anchor`, among `items` (in order, without the
 * item itself): first if there's no anchor, and last if the anchor has gone,
 * as it may have by the time a change made elsewhere arrives.
 */
export const indexAfter = (items: readonly Positioned[], anchor: string | undefined): number => {
  if (anchor === undefined) return 0
  const at = items.findIndex(({ id }) => id === anchor)
  return at < 0 ? items.length : at + 1
}

/** Where an item goes before `anchor`, among `items` (in order, without the item itself): last if the anchor has gone. */
export const indexBefore = (items: readonly Positioned[], anchor: string): number => {
  const at = items.findIndex(({ id }) => id === anchor)
  return at < 0 ? items.length : at
}

/** Positions for so many new items at an index among `items` (in order), one after another. */
export const positionsAt = (items: readonly Positioned[], index: number, count: number): Position[] => {
  const after = items[index]?.position
  const made: Position[] = []
  let before = items[index - 1]?.position
  for (let each = 0; each < count; each++) {
    before = positionBetween(before, after)
    made.push(before)
  }
  return made
}

/** A list in order, its positions spaced out afresh if any has grown too long. */
export const ordered = <Item extends Positioned>(items: readonly Item[]): Item[] => {
  const sorted = inListOrder(items)
  if (sorted.every(({ position }) => position.length <= LONGEST)) return sorted
  const spaced = spacedPositions(sorted.length)
  return sorted.map((item, index) => ({ ...item, position: spaced[index]! }))
}
