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
    expect(mergeText("", "Theirs", "Ours")).toEqual({ text: "Ours", overlapped: true })
    expect(mergeText("", "", "Ours")).toEqual({ text: "Ours", overlapped: false })
  })
})
