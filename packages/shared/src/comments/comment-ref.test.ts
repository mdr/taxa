import { describe, expect, it } from "vite-plus/test"
import { formatTaskRef } from "../tasks/task-ref.ts"
import { domainPrefix } from "../domains/domain.ts"
import { formatCommentRef, parseCommentLookup } from "./comment-ref.ts"

describe("comment refs", () => {
  it("are formatted task-ref/number", () => {
    expect(formatCommentRef(formatTaskRef(domainPrefix("H"), 142), 3)).toBe("H-142/3")
  })

  it.each(["H-142/3", "h-142/3", "142/3"])("read %j as comment 3 of task 142", (text) => {
    expect(parseCommentLookup(text)).toEqual({ type: "NUMBERED", task: { type: "NUMBER", number: 142 }, number: 3 })
  })

  it("read a UUID as an id", () => {
    expect(parseCommentLookup("0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B")).toEqual({
      type: "ID",
      id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
    })
  })

  it.each(["", "H-142", "H-142/", "H-142/0", "/3", "H-E7/3", "H-142/3/4"])("reject %j", (text) => {
    expect(parseCommentLookup(text)).toBeUndefined()
  })
})
