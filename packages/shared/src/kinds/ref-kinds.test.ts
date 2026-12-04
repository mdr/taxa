import { describe, expect, it } from "vite-plus/test"
import { KindName } from "./kind.ts"
import { kindsNamedBy } from "./ref-kinds.ts"

describe("kindsNamedBy", () => {
  it.each([
    ["H-142", [KindName.TASK]],
    ["142", [KindName.TASK]],
    ["H-E7", [KindName.EVENT]],
    ["H-142/3", [KindName.COMMENT]],
    ["0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", [KindName.TASK, KindName.EVENT, KindName.COMMENT]],
    ["nonsense", []]
  ])("says %j could be %j", (text, kinds) => {
    expect(kindsNamedBy(text)).toEqual(kinds)
  })
})
