import { describe, expect, it } from "vite-plus/test"
import {
  indexAfter,
  inListOrder,
  ordered,
  positionBetween,
  positionsAt,
  spacedPositions,
  type Position
} from "./positions.ts"

const sorted = (keys: readonly Position[]): Position[] => [...keys].sort((a, b) => (a < b ? -1 : 1))

describe("positions", () => {
  it("fall between any two, and before the first and after the last", () => {
    const keys: Position[] = [positionBetween(undefined, undefined)]
    for (let each = 0; each < 200; each++) {
      keys.push(positionBetween(keys.at(-1), undefined))
      keys.unshift(positionBetween(undefined, keys[0]))
      const middle = Math.floor(keys.length / 2)
      keys.splice(middle, 0, positionBetween(keys[middle - 1], keys[middle]))
    }
    expect(new Set(keys).size).toBe(keys.length)
    expect(sorted(keys)).toEqual(keys)
    expect(keys.every((key) => !key.endsWith("0"))).toBe(true)
  })

  it("stay short when items are added at the end", () => {
    let last: Position | undefined
    for (let each = 0; each < 200; each++) last = positionBetween(last, undefined)
    expect(last!.length).toBeLessThanOrEqual(5)
  })

  it("are spaced evenly for a whole list, in order, as the migrations give them", () => {
    const spaced = spacedPositions(500)
    expect(spaced.slice(0, 3)).toEqual(["11", "12", "13"])
    expect(spaced[61]).toBe("21")
    expect(sorted(spaced)).toEqual(spaced)
  })

  it("are refused the wrong way round", () => {
    expect(() => positionBetween("5", "3")).toThrow()
  })
})

describe("a list", () => {
  const items = [
    { id: "b", position: "12" },
    { id: "a", position: "12" },
    { id: "c", position: "11" }
  ]

  it("is in order of position, and of id at the same position", () => {
    expect(inListOrder(items).map(({ id }) => id)).toEqual(["c", "a", "b"])
  })

  it("puts an item first with no anchor, after its anchor, and last when the anchor's gone", () => {
    const list = inListOrder(items)
    expect(indexAfter(list, undefined)).toBe(0)
    expect(indexAfter(list, "a")).toBe(2)
    expect(indexAfter(list, "gone")).toBe(3)
  })

  it("makes positions for new items in place, one after another", () => {
    const list = [
      { id: "a", position: "11" },
      { id: "b", position: "12" }
    ]
    const made = positionsAt(list, 1, 3)
    expect(sorted(["11", ...made, "12"])).toEqual(["11", ...made, "12"])
  })

  it("is respaced once a position grows too long", () => {
    let list = [
      { id: "a", position: "11" },
      { id: "z", position: "12" }
    ]
    for (let each = 0; each < 200; each++)
      list = ordered([...list, { id: `n${each}`, position: positionsAt(list, 1, 1)[0]! }])
    expect(list.every(({ position }) => position.length <= 24)).toBe(true)
    expect(list.at(0)!.id).toBe("a")
    expect(list.at(-1)!.id).toBe("z")
    expect(list[1]!.id).toBe("n199")
  })
})
