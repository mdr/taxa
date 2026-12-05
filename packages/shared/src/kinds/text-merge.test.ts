import { describe, expect, it } from "vite-plus/test"
import { mergeText } from "./text-merge.ts"

const notes = (...blocks: string[]): string => blocks.join("\n\n")

describe("mergeText", () => {
  const base = notes("# Boiler", "Washer size 15mm", "- Ring the plumber", "Budget £300")

  it("keeps both when they changed different blocks", () => {
    const theirs = notes("# Boiler", "Washer size 15mm", "- Ring the plumber on Monday", "Budget £300")
    const ours = notes("# Boiler", "Washer size 22mm", "- Ring the plumber", "Budget £300")
    expect(mergeText(base, theirs, ours)).toEqual({
      text: notes("# Boiler", "Washer size 22mm", "- Ring the plumber on Monday", "Budget £300"),
      overlapped: false
    })
  })

  it("keeps blocks one added and the other removed elsewhere", () => {
    const theirs = notes("# Boiler", "Washer size 15mm", "- Ring the plumber", "- Order the part", "Budget £300")
    const ours = notes("# Boiler", "- Ring the plumber", "Budget £300")
    expect(mergeText(base, theirs, ours)).toEqual({
      text: notes("# Boiler", "- Ring the plumber", "- Order the part", "Budget £300"),
      overlapped: false
    })
  })

  it("keeps the later arrival's version where both changed the same block, and says so", () => {
    const theirs = notes("# Boiler", "Washer size 18mm", "- Ring the plumber", "Budget £300")
    const ours = notes("# Boiler", "Washer size 22mm", "- Ring the plumber", "Budget £400")
    expect(mergeText(base, theirs, ours)).toEqual({
      text: notes("# Boiler", "Washer size 22mm", "- Ring the plumber", "Budget £400"),
      overlapped: true
    })
  })

  it("takes whichever side changed when only one did, and agrees when both made the same change", () => {
    const changed = notes("# Boiler", "Washer size 22mm", "- Ring the plumber", "Budget £300")
    expect(mergeText(base, base, changed)).toEqual({ text: changed, overlapped: false })
    expect(mergeText(base, changed, base)).toEqual({ text: changed, overlapped: false })
    expect(mergeText(base, changed, changed)).toEqual({ text: changed, overlapped: false })
  })

  it("merges into notes that were empty", () => {
    expect(mergeText("", "Theirs", "Ours")).toEqual({ text: notes("Theirs", "Ours"), overlapped: false })
    expect(mergeText("", "", "Ours")).toEqual({ text: "Ours", overlapped: false })
  })

  it("keeps both when both added at the same place, theirs first", () => {
    expect(mergeText("A", notes("A", "B"), notes("A", "C"))).toEqual({ text: notes("A", "B", "C"), overlapped: false })
    expect(mergeText("A", notes("A", "B"), notes("A", "B"))).toEqual({ text: notes("A", "B"), overlapped: false })
  })

  it("keeps their edit to a block ours added something just before", () => {
    expect(mergeText(notes("A", "B"), notes("A", "B2"), notes("A", "X", "B"))).toEqual({
      text: notes("A", "X", "B2"),
      overlapped: false
    })
  })

  it("leaves extra blank lines where neither changed them, as in a code block", () => {
    const fence = "```\nx\n\n\ny\n```"
    expect(mergeText(notes("Intro", fence), notes("Intro changed", fence), notes("Intro", fence, "End"))).toEqual({
      text: notes("Intro changed", fence, "End"),
      overlapped: false
    })
  })

  it("keeps their change to one paragraph where both changed a stretch, and ours to another", () => {
    expect(mergeText(notes("A", "B"), notes("A1", "B1"), notes("A", "B2"))).toEqual({
      text: notes("A1", "B2"),
      overlapped: true
    })
    expect(mergeText(notes("A", "B", "C"), notes("A1", "B", "C1"), notes("A", "B2", "C"))).toEqual({
      text: notes("A1", "B2", "C1"),
      overlapped: false
    })
  })
})
