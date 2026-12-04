import { describe, expect, it } from "vite-plus/test"
import { holds } from "./changes.ts"
import { MergeRule } from "./kind.ts"

describe("holds", () => {
  const rule = { rule: MergeRule.VALUE, label: "time" }

  it("is true for an object whose keys come in another order, as the log hands them back", () => {
    const when = { kind: "TIME", date: "2026-01-08", start: "14:00" }
    expect(holds(rule, when, { start: "14:00", kind: "TIME", date: "2026-01-08" })).toBe(true)
  })

  it("is false once a value in it differs", () => {
    expect(holds(rule, { from: "2026-01-08", to: "2026-01-09" }, { to: "2026-01-10", from: "2026-01-08" })).toBe(false)
  })
})
