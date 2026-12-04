import { describe, expect, it } from "vite-plus/test"
import { ProblemType } from "../../api/problem.ts"
import { checklistItemId, type ChecklistItemId } from "../../ids.ts"
import { Refusal } from "../../kinds/operation.ts"
import { ChecklistChangeType, type StoredChecklistItem } from "../checklist.ts"
import { changedChecklist, newItems, type ResolvedChecklistChange } from "./task-checklist.ts"

let made = 0
const newId = (): string => `0190a1b2-0000-7000-8000-${String(++made).padStart(12, "0")}`

const MINE = checklistItemId("0190a1b2-0000-7000-8000-0000000000aa")
const GONE = checklistItemId("0190a1b2-0000-7000-8000-0000000000bb")

const changed = (
  checklist: readonly StoredChecklistItem[],
  request: ResolvedChecklistChange
): StoredChecklistItem[] => [...changedChecklist(checklist, request, "H-1", newId)]

const texts = (checklist: readonly StoredChecklistItem[]): string[] => checklist.map(({ text }) => text)

const idOf = (checklist: readonly StoredChecklistItem[], text: string): ChecklistItemId =>
  checklist.find((item) => item.text === text)!.id

const GIVING = newItems(["Oxfam", "Shelter", "RSPB"], newId)

describe("a checklist", () => {
  it("adds items with the ids they're given, once however often it's asked", () => {
    const request: ResolvedChecklistChange = {
      type: ChecklistChangeType.ADD,
      texts: ["Crisis"],
      ids: [MINE],
      after: idOf(GIVING, "Oxfam")
    }
    const once = changed(GIVING, request)
    expect(texts(once)).toEqual(["Oxfam", "Crisis", "Shelter", "RSPB"])
    expect(idOf(once, "Crisis")).toBe(MINE)
    expect(changed(once, request)).toEqual(once)
    expect(() => changed(GIVING, { ...request, ids: [] })).toThrow(Refusal)
  })

  it("adds at the end when the item to add after has gone", () => {
    const added = changed(GIVING, { type: ChecklistChangeType.ADD, texts: ["Crisis"], after: GONE })
    expect(texts(added)).toEqual(["Oxfam", "Shelter", "RSPB", "Crisis"])
  })

  it("moves an item by changing only its position", () => {
    const moved = changed(GIVING, {
      type: ChecklistChangeType.MOVE,
      item: idOf(GIVING, "Oxfam"),
      after: idOf(GIVING, "Shelter")
    })
    expect(texts(moved)).toEqual(["Shelter", "Oxfam", "RSPB"])
    const others = (list: readonly StoredChecklistItem[]): StoredChecklistItem[] =>
      list.filter(({ text }) => text !== "Oxfam")
    expect(others(moved)).toEqual(others(GIVING))
  })

  it("moves an item last when the item to move it after has gone, and first with none", () => {
    const oxfam = idOf(GIVING, "Oxfam")
    expect(texts(changed(GIVING, { type: ChecklistChangeType.MOVE, item: oxfam, after: GONE }))).toEqual([
      "Shelter",
      "RSPB",
      "Oxfam"
    ])
    const rspb = idOf(GIVING, "RSPB")
    expect(texts(changed(GIVING, { type: ChecklistChangeType.MOVE, item: rspb }))).toEqual(["RSPB", "Oxfam", "Shelter"])
  })

  it("keeps both of two moves of different items made from the same list", () => {
    const first = changed(GIVING, { type: ChecklistChangeType.MOVE, item: idOf(GIVING, "RSPB") })
    const both = changed(first, {
      type: ChecklistChangeType.MOVE,
      item: idOf(GIVING, "Oxfam"),
      after: idOf(GIVING, "Shelter")
    })
    expect(texts(both)).toEqual(["RSPB", "Shelter", "Oxfam"])
  })

  it("changes nothing moving an item to where it is", () => {
    const shelter = idOf(GIVING, "Shelter")
    expect(changed(GIVING, { type: ChecklistChangeType.MOVE, item: shelter, after: idOf(GIVING, "Oxfam") })).toEqual(
      GIVING
    )
  })

  it("still refuses to change an item that isn't on it", () => {
    expect(() => changed(GIVING, { type: ChecklistChangeType.TICK, item: GONE, done: true })).toThrow(
      expect.objectContaining({ type: ProblemType.NOT_FOUND })
    )
  })
})
